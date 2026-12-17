import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' }
    });
}

function failure(message: string, status: number, detail?: unknown, extra?: Record<string, unknown>): Response {
    return jsonResponse({ success: false, message, detail, ...extra }, status);
}

function success(data: Record<string, unknown>, message?: string): Response {
    return jsonResponse({ success: true, message, ...data }, 200);
}

// Supabase free plan sends only a few auth emails per hour; say so plainly per row
function describeInviteError(message: string): string {
    if (/rate limit/i.test(message)) {
        return 'Email rate limit reached. Supabase allows only a few invitation emails per hour on the free plan. Try this row again later.';
    }
    if (/already been registered|already registered|already exists/i.test(message)) {
        return 'This email is already registered to another account.';
    }
    return message;
}

// Stop starting new invites before the edge function wall-clock limit is reached
const BULK_TIME_BUDGET_MS = 100_000;

interface UserInvitePayload {
    email: string;
    first_name: string;
    last_name: string;
    role_code: string;
    department_id?: string;
}

interface RequestBody {
    action: 'invite_single_user' | 'bulk_provision_users' | 'resend_invite' | 'reset_password' | 'update_user';
    email?: string;
    first_name?: string;
    last_name?: string;
    role_code?: string;
    role_codes?: string[];
    department_id?: string;
    user_id?: string;
    users?: UserInvitePayload[];
    redirect_to?: string;
}

Deno.serve(async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (request.method !== 'POST') {
        return failure('Unsupported request method.', 405);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
        return failure('Server configuration error: missing Supabase environment keys.', 500);
    }

    const authHeader = request.headers.get('Authorization');
    if (!authHeader) {
        return failure('Missing Authorization header.', 401);
    }

    // Client bound to caller's JWT to verify Admin authority
    const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? serviceRoleKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false }
    });

    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData?.user) {
        return failure('Unauthorized: invalid session.', 401);
    }

    // Assert that the caller has Admin role in database
    const { error: roleGuardError } = await userClient.rpc('fn_assert_role', {
        p_role_code: 'Admin'
    });

    if (roleGuardError) {
        return failure('Forbidden: caller does not have administrative privileges.', 403, roleGuardError.message);
    }

    // Service-role admin client (bypasses RLS exclusively on server)
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
            autoRefreshToken: false,
            persistSession: false
        }
    });

    // Role codes that fn_provision_single_user accepts (exact, case-sensitive match)
    // Null when the roles could not be read
    async function loadValidRoleCodes(): Promise<Set<string> | null> {
        const { data: roleRows, error: roleError } = await adminClient
            .from('roles')
            .select('code')
            .is('deleted_at', null);
        if (roleError) {
            return null;
        }
        return new Set((roleRows ?? []).map((row: { code: string }) => row.code));
    }

    interface ExistingAccount {
        code: 'EMAIL_DEACTIVATED' | 'EMAIL_REGISTERED';
        message: string;
        user_id: string;
    }

    // An email already on an account (active, invited or deactivated) cannot be invited again;
    // a deactivated account is reactivated instead, so its records stay linked
    async function findExistingAccount(email: string): Promise<ExistingAccount | null> {
        const { data: rows } = await adminClient
            .from('users')
            .select('id, first_name, last_name, status')
            .ilike('email', email.trim().replace(/[\\%_]/g, '\\$&'))
            .is('deleted_at', null)
            .limit(1);
        const row = (rows ?? [])[0] as { id: string; first_name: string | null; last_name: string | null; status: string | null } | undefined;
        if (!row) {
            return null;
        }
        const name = `${row.first_name ?? ''} ${row.last_name ?? ''}`.trim() || 'an existing user';
        if (row.status === 'Inactive') {
            return {
                code: 'EMAIL_DEACTIVATED',
                message: `This email belongs to a deactivated account (${name}). Reactivate it from User Management (filter: Inactive) instead of creating a new account.`,
                user_id: row.id
            };
        }
        return {
            code: 'EMAIL_REGISTERED',
            message: `This email is already registered to ${name}.`,
            user_id: row.id
        };
    }

    let body: RequestBody;
    try {
        body = await request.json();
    }
    catch {
        return failure('Invalid JSON payload.', 400);
    }

    const { action } = body;
    const defaultRedirect = body.redirect_to || `${request.headers.get('origin') || ''}/set-password`;

    // 1. Single User Invitation Flow
    if (action === 'invite_single_user') {
        const { email, first_name, last_name, role_code } = body;
        if (!email || !first_name || !last_name || !role_code) {
            return failure('Missing required user fields (email, first_name, last_name, role_code).', 400);
        }

        // Check the role before any invitation email goes out
        const validRoleCodes = await loadValidRoleCodes();
        if (!validRoleCodes) {
            return failure('Could not load the role list. Try again.', 500);
        }
        if (!validRoleCodes.has(role_code)) {
            return failure(`Invalid role code: ${role_code}`, 400);
        }

        const existingAccount = await findExistingAccount(email);
        if (existingAccount) {
            return failure(existingAccount.message, 409, undefined, {
                code: existingAccount.code,
                user_id: existingAccount.user_id
            });
        }

        const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(email, {
            data: { first_name, last_name },
            redirectTo: defaultRedirect
        });

        if (inviteError) {
            return failure(describeInviteError(inviteError.message), 400);
        }

        const authId = inviteData.user.id;

        const { data: provisionData, error: provisionError } = await userClient.rpc('fn_provision_single_user', {
            p_auth_id: authId,
            p_email: email,
            p_first_name: first_name,
            p_last_name: last_name,
            p_role_code: role_code,
            p_department_id: body.department_id || null
        });

        const provisionResult = provisionData as { success?: boolean; message?: string } | null;
        if (provisionError || provisionResult?.success === false) {
            // Roll back created auth user on database failure
            await adminClient.auth.admin.deleteUser(authId);
            return failure(provisionError?.message ?? provisionResult?.message ?? 'User could not be provisioned.', 400);
        }

        return success({ data: provisionData }, 'User invited successfully.');
    }

    // 2. Resend Invite / Reset Password Flow
    if (action === 'resend_invite' || action === 'reset_password') {
        const { email } = body;
        if (!email) {
            return failure('Email is required.', 400);
        }

        const normalizedEmail = email.trim().toLowerCase();

        // A deactivated account must be reactivated on purpose, not by a new invite
        if (action === 'resend_invite') {
            const { data: targetUser, error: targetError } = await adminClient
                .from('users')
                .select('status')
                .ilike('email', normalizedEmail)
                .is('deleted_at', null)
                .maybeSingle();

            // Without the status, an invited user would get a reset email instead of a new invite
            if (targetError) {
                return failure('Could not look up this user. Try again.', 500, targetError.message);
            }

            if (targetUser?.status === 'Inactive') {
                return failure('Reactivate this user first.', 400);
            }

            // A user who never accepted the invite gets a fresh invite email, which also ends the
            // old link. An account that is already set up falls through to a setup (reset) link.
            if (targetUser?.status === 'Invited') {
                const { error: reinviteError } = await adminClient.auth.admin.inviteUserByEmail(normalizedEmail, {
                    redirectTo: defaultRedirect
                });

                if (!reinviteError) {
                    return success({}, 'A new invitation link was sent. Only the newest link works.');
                }

                if (!/already been registered|already registered|already exists/i.test(reinviteError.message)) {
                    return failure(describeInviteError(reinviteError.message), 400);
                }
            }
        }

        const { error: resetError } = await adminClient.auth.resetPasswordForEmail(normalizedEmail, {
            redirectTo: defaultRedirect
        });

        if (resetError) {
            return failure(describeInviteError(resetError.message), 400);
        }

        const successMessage = action === 'resend_invite'
            ? 'Invitation setup link sent successfully.'
            : 'Password reset link sent successfully.';

        return success({}, successMessage);
    }

    // 3. Bulk User Provisioning Flow
    if (action === 'bulk_provision_users') {
        const users = body.users;
        if (!Array.isArray(users) || users.length === 0) {
            return failure('Users array is required.', 400);
        }

        const provisionedUsers: {
            auth_id: string;
            email: string;
            first_name: string;
            last_name: string;
            role_code: string;
        }[] = [];
        const errors: string[] = [];

        const startedAt = Date.now();
        let stopReason: string | null = null;
        // Rows are checked before any invitation email goes out, so a bad row never emails anyone
        const validRoleCodes = await loadValidRoleCodes();
        if (!validRoleCodes) {
            return failure('Could not load the role list. Try again.', 500);
        }

        for (const user of users) {
            if (!user?.email || !user.first_name || !user.last_name || !user.role_code) {
                errors.push(`${user?.email || '(no email)'}: Missing required user fields (email, first_name, last_name, role_code).`);
                continue;
            }
            if (!validRoleCodes.has(user.role_code)) {
                errors.push(`${user.email}: Invalid role code: ${user.role_code}`);
                continue;
            }
            // Once the email limit is hit or time runs short, the rest would fail too
            if (stopReason) {
                errors.push(`${user.email}: Not sent. ${stopReason}`);
                continue;
            }
            if (Date.now() - startedAt > BULK_TIME_BUDGET_MS) {
                stopReason = 'The import ran out of time. Import the remaining rows again.';
                errors.push(`${user.email}: Not sent. ${stopReason}`);
                continue;
            }

            const existingAccount = await findExistingAccount(user.email);
            if (existingAccount) {
                errors.push(`${user.email}: ${existingAccount.message}`);
                continue;
            }

            try {
                const { data: inviteData, error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(
                    user.email,
                    {
                        data: {
                            first_name: user.first_name,
                            last_name: user.last_name
                        },
                        redirectTo: defaultRedirect
                    }
                );

                if (inviteError) {
                    errors.push(`${user.email}: ${describeInviteError(inviteError.message)}`);
                    if (/rate limit/i.test(inviteError.message)) {
                        stopReason = 'Email rate limit reached. Try these rows again later.';
                    }
                    continue;
                }

                provisionedUsers.push({
                    auth_id: inviteData.user.id,
                    email: user.email,
                    first_name: user.first_name,
                    last_name: user.last_name,
                    role_code: user.role_code
                });
            }
            catch (err: unknown) {
                const msg = err instanceof Error ? err.message : 'Unknown error during invitation';
                errors.push(`${user.email}: ${describeInviteError(msg)}`);
            }
        }

        if (provisionedUsers.length === 0) {
            return success({ provisioned_count: 0, errors }, 'No accounts were provisioned.');
        }

        const { data: bulkData, error: bulkError } = await userClient.rpc('fn_bulk_provision_users', {
            p_users: provisionedUsers
        });

        const bulkResult = bulkData as {
            success?: boolean;
            message?: string;
            failed_auth_ids?: string[];
        } | null;
        // {success:false} without per-row results means the whole call failed and nothing was saved
        const bulkFailedOutright = bulkResult?.success === false && !Array.isArray(bulkResult.failed_auth_ids);

        if (bulkError || bulkFailedOutright) {
            // Roll back all invited auth users
            for (const user of provisionedUsers) {
                await adminClient.auth.admin.deleteUser(user.auth_id);
            }
            const bulkMessage = bulkError?.message ?? bulkResult?.message ?? 'Bulk user provisioning failed.';
            return failure(bulkMessage, 400, { errors: [...errors, bulkMessage] });
        }

        const orphanedAuthIds: string[] = bulkResult?.failed_auth_ids ?? [];
        for (const orphanId of orphanedAuthIds) {
            await adminClient.auth.admin.deleteUser(orphanId);
        }

        const provisionedCount = (bulkData as { provisioned_count?: number })?.provisioned_count ?? 0;
        const rpcErrors = (bulkData as { errors?: string[] })?.errors ?? [];

        return success({
            provisioned_count: provisionedCount,
            errors: [...errors, ...rpcErrors]
        }, `Provisioned ${provisionedCount} user(s).`);
    }

    // 4. Update User Flow
    if (action === 'update_user') {
        const { user_id, email, first_name, last_name, role_codes } = body;
        if (!user_id || !first_name || !last_name || !role_codes) {
            return failure('Missing required user fields for update.', 400);
        }

        let emailChanged = false;
        let isInvitedOrUnactivated = false;
        let isInactive = false;
        const newEmail = email ? email.trim() : null;

        if (newEmail) {
            const { data: existingAuthData } = await adminClient.auth.admin.getUserById(user_id);
            const currentAuthEmail = existingAuthData?.user?.email?.trim()?.toLowerCase();
            if (!currentAuthEmail || newEmail.toLowerCase() !== currentAuthEmail) {
                emailChanged = true;
                const { data: publicUser } = await adminClient
                    .from('users')
                    .select('status')
                    .eq('id', user_id)
                    .single();

                isInactive = publicUser?.status === 'Inactive';
                const isInvited = !publicUser?.status || publicUser?.status === 'Invited' || isInactive;
                const hasNeverSignedIn = !existingAuthData?.user?.last_sign_in_at;
                isInvitedOrUnactivated = isInvited || hasNeverSignedIn;
            }
        }

        // Keep the current values so the database change can be undone if the login update fails
        const { data: previousUser } = await userClient.rpc('fn_get_user_by_id', { p_user_id: user_id });

        // fn_update_user checks duplicate emails and role rules, so it runs before the login email changes
        const { data: updateData, error: updateError } = await userClient.rpc('fn_update_user', {
            p_user_id: user_id,
            p_first_name: first_name,
            p_last_name: last_name,
            p_role_codes: role_codes,
            p_email: newEmail,
            p_department_id: body.department_id || null
        });

        if (updateError) {
            return failure(updateError.message, 400);
        }

        const resObj = updateData as { success?: boolean; message?: string } | null;
        if (resObj && resObj.success === false) {
            return failure(resObj.message || 'Failed to update user.', 400);
        }

        const { error: updateAuthError } = await adminClient.auth.admin.updateUserById(user_id, {
            ...(newEmail
                ? { email: newEmail, email_confirm: true }
                : {}),
            user_metadata: {
                first_name: first_name.trim(),
                last_name: last_name.trim()
            }
        });

        if (updateAuthError) {
            const previous = previousUser as {
                department_id?: string | null;
                email?: string;
                first_name?: string;
                last_name?: string;
                role_codes?: string[];
            } | null;

            // Put the old values back so the profile and the login stay in step
            if (previous?.email) {
                await userClient.rpc('fn_update_user', {
                    p_user_id: user_id,
                    p_first_name: previous.first_name,
                    p_last_name: previous.last_name,
                    p_role_codes: previous.role_codes ?? [],
                    p_email: previous.email,
                    p_department_id: previous.department_id || null
                });
            }

            return failure(`The login email could not be updated, so no changes were saved: ${updateAuthError.message}`, 400);
        }

        // When email was changed, automatically send the invite / setup link to the new email
        if (emailChanged && newEmail) {
            // A deactivated user stays deactivated when only the email changes
            if (isInvitedOrUnactivated && !isInactive) {
                await adminClient
                    .from('users')
                    .update({ status: 'Invited', updated_at: new Date().toISOString() })
                    .eq('id', user_id);
            }

            const { error: sendError } = await adminClient.auth.resetPasswordForEmail(newEmail, {
                redirectTo: defaultRedirect
            });

            if (sendError) {
                return success(
                    { data: updateData, warning: sendError.message },
                    `User updated, but failed to send invitation setup link to ${newEmail}: ${sendError.message}`
                );
            }

            const successMsg = isInvitedOrUnactivated
                ? `User email updated. An invitation setup link has been sent to ${newEmail}.`
                : `User email updated. A password reset and access link has been sent to ${newEmail}.`;

            return success({ data: updateData }, successMsg);
        }

        return success({ data: updateData }, 'User updated successfully.');
    }

    return failure(`Unknown action: ${action}`, 400);
});

