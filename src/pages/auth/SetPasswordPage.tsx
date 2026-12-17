import CommonButton from '@components/button/CommonButton';
import CommonCard from '@components/card/CommonCard';
import ValidCommonInput from '@components/input/ValidCommonInput';
import InstitutionLogo from '@components/logo/InstitutionLogo';
import { getMyAccountStatus, logout } from '@services/auth.service';
import { supabase } from '@services/supabase.client';
import { callRpc } from '@services/supabase.wrapper';
import { useAppStore } from '@stores/app.store';
import { showResultDialog } from '@stores/result-dialog.store';
import { Session } from '@supabase/supabase-js';
import { SetPasswordFormValues } from '@type/user.type';
import { clearAuthUrlError, isLinkSession, parseAuthUrlError } from '@utils/auth-error.util';
import { parseServiceError } from '@utils/error.util';
import { DEFAULT_FORM_OPTIONS, formErrors } from '@utils/form.util';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';

/**
 * Button text for the reset, invite and retry cases.
 */
function getSubmitLabel(isRecovery: boolean, isPasswordSaved: boolean, isSubmitting: boolean): string {
    if (isRecovery) {
        return isSubmitting
            ? 'Saving Password…'
            : 'Reset Password';
    }
    if (isSubmitting) return 'Activating Account…';

    return isPasswordSaved
        ? 'Try Activation Again'
        : 'Activate Account';
}

function canSetPassword(session: Session): boolean {
    return isLinkSession(session.access_token) || useAppStore.getState().userProfile?.status === 'Invited';
}

export default function SetPasswordPage() {
    const navigate = useNavigate();
    const [sessionReady, setSessionReady] = useState(false);
    const [isTimedOut, setIsTimedOut] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    // A forgot-password link (type=recovery) resets the password; an invite activates the account
    const [isRecovery, setIsRecovery] = useState(false);
    // The password is saved but activation failed, so a retry only repeats the activation
    const [isPasswordSaved, setIsPasswordSaved] = useState(false);
    const mountedRef = useRef(true);

    const methods = useForm<SetPasswordFormValues>({
        ...DEFAULT_FORM_OPTIONS,
        defaultValues: {
            confirm_password: '',
            password: ''
        }
    });

    const { control, handleSubmit, getValues } = methods;

    useEffect(() => {
        mountedRef.current = true;

        const authErr = parseAuthUrlError();
        if (authErr) {
            if (mountedRef.current) {
                setIsTimedOut(true);
                setSubmitError(authErr.userMessage);
            }
            clearAuthUrlError();
            return;
        }

        // Set when the link carries a token: its verification decides, not whoever is signed in already
        let isVerifyingToken = false;

        // Support token_hash from query string or hash fragment
        if (typeof window !== 'undefined') {
            const searchParams = new URLSearchParams(window.location.search);
            const hashParams = new URLSearchParams(
                window.location.hash.startsWith('#')
                    ? window.location.hash.substring(1)
                    : window.location.hash
            );
            const tokenHash = searchParams.get('token_hash') || hashParams.get('token_hash');
            const rawType = searchParams.get('type') || hashParams.get('type') || 'invite';
            const tokenType = (rawType === 'recovery'
                ? 'recovery'
                : 'invite') as 'invite' | 'recovery';
            setIsRecovery(tokenType === 'recovery');

            if (tokenHash) {
                isVerifyingToken = true;
                supabase.auth.verifyOtp({ token_hash: tokenHash, type: tokenType })
                    .then(({ data, error }) => {
                        if (mountedRef.current) {
                            if (error) {
                                setIsTimedOut(true);
                                setSubmitError(
                                    error.message?.toLowerCase()
                                        .includes('expired')
                                    || error.message?.toLowerCase()
                                        .includes('invalid')
                                        ? 'Your invite or password reset link has expired or has already been used. Please request a new link or contact your administrator.'
                                        : error.message
                                );
                            }
                            else if (data?.session) {
                                setIsTimedOut(false);
                                setSubmitError(null);
                                setSessionReady(true);
                            }
                        }
                    });
            }
        }

        /**
         * Only a session opened by the emailed link (or an invited user finishing setup) may set a
         * password here. Without this, an admin who opens an expired or used link in their own
         * browser saw the form, and the "new user's" password was saved onto the admin account.
         */
        function acceptSession(session: Session | null) {
            if (!session || !mountedRef.current) {
                return;
            }

            if (canSetPassword(session)) {
                setSessionReady(true);
                return;
            }

            setIsTimedOut(true);
            setSubmitError(`This link has expired or was already used, so it cannot set a password. You are still signed in as ${session.user.email ?? 'another account'}; that account was not changed. Ask your administrator for a new link and open it after signing out.`);
        }

        if (!isVerifyingToken) {
            supabase.auth.getSession()
                .then(({ data: { session } }) => {
                    acceptSession(session);
                });
        }

        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
            if (session && (event === 'SIGNED_IN' || event === 'PASSWORD_RECOVERY')) {
                if (mountedRef.current && canSetPassword(session)) {
                    setIsTimedOut(false);
                    setSubmitError(null);
                    setSessionReady(true);
                    if (event === 'PASSWORD_RECOVERY') setIsRecovery(true);
                }
            }
        });

        const timeoutId = setTimeout(() => {
            if (mountedRef.current) {
                setIsTimedOut(true);
            }
        }, 8000);

        return () => {
            mountedRef.current = false;
            subscription.unsubscribe();
            clearTimeout(timeoutId);
        };
    }, []);

    async function handleRestart() {
        await supabase.auth.signOut();
        navigate('/login');
    }

    async function onSubmit(values: SetPasswordFormValues) {
        setSubmitError(null);

        // Re-checked at submit: the session could have been swapped in another tab since the page loaded
        const { data: { session: currentSession } } = await supabase.auth.getSession();
        if (!currentSession || !canSetPassword(currentSession)) {
            setSubmitError('This page is no longer signed in through your setup link. Open the latest link from your email again.');
            return;
        }

        if (!isPasswordSaved) {
            const { error: updateError } = await supabase.auth.updateUser({ password: values.password });
            if (updateError) {
                setSubmitError(parseServiceError(updateError).message ?? 'Failed to set password.');
                return;
            }
        }

        if (isRecovery) {
            // A reset must not change the account status (it would reactivate a suspended account),
            // except for an invited user: the new password is their first one, so they are activated
            // now instead of being asked to set a password again after signing in
            if (await getMyAccountStatus() === 'Invited') {
                await callRpc('fn_activate_user', undefined, { silent: true });
            }
            await logout();
            showResultDialog({
                variant: 'success',
                title: 'Password changed',
                message: 'Your new password is saved. Sign in with it now.'
            });
            navigate('/login', { state: { passwordResetSuccess: true } });
            return;
        }

        setIsPasswordSaved(true);
        const activateResult = await callRpc('fn_activate_user', undefined, { silent: true });
        if (activateResult.error) {
            setSubmitError('Your password was saved, but your account could not be activated. Select "Try Activation Again", or contact your administrator if this keeps happening.');
            return;
        }

        await logout();
        showResultDialog({
            variant: 'success',
            title: 'Account activated',
            message: 'Your password is set and your account is ready. Sign in with your email and new password.'
        });
        navigate('/login', { state: { activationSuccess: true } });
    }

    function handleFormErrors() {
        formErrors(methods.formState.errors, methods);
    }

    if (!sessionReady) {
        return (
            <div className="flex flex-col gap-4 h-full items-center justify-center p-4 text-center w-full">
                {!isTimedOut && (
                    <p className="text-(--mui-palette-text-secondary) text-sm">
                        Verifying your link…
                    </p>
                )}
                {isTimedOut && (
                    <div className="bg-red-50 border border-red-200 dark:bg-red-950/30 dark:border-red-900 flex flex-col gap-4 items-center max-w-md p-6 rounded-lg shadow-sm">
                        <h6 className="font-semibold text-(--mui-tokens-color-red-500) text-base">
                            Link Expired or Invalid
                        </h6>
                        <p className="leading-relaxed text-(--mui-palette-text-secondary) text-sm">
                            {submitError
                                ?? 'Your invite link may have expired or already been used. Please request a new setup link or contact your administrator.'}
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row w-full">
                            <CommonButton
                                fullWidth
                                variant="contained"
                                onClick={() => navigate('/forgot-password')}
                            >
                                Request New Link
                            </CommonButton>
                            <CommonButton
                                fullWidth
                                variant="outlined"
                                onClick={handleRestart}
                            >
                                Back to Sign In
                            </CommonButton>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="flex h-full items-center justify-center p-4 sm:p-6 w-full">
            <CommonCard className="flex flex-col gap-6 max-w-sm p-8 w-full">
                <InstitutionLogo
                    className="self-center"
                    size={64}
                />
                <div className="flex flex-col gap-1">
                    <h2 className="font-bold text-(--mui-palette-text-primary) text-xl">
                        {isRecovery
                            ? 'Reset Your Password'
                            : 'Set Your Password'}
                    </h2>
                    <p className="text-(--mui-palette-text-secondary) text-sm">
                        {isRecovery
                            ? 'Choose a new password for your account.'
                            : 'Create a secure password to activate your account.'}
                    </p>
                </div>

                <form
                    className="flex flex-col gap-4"
                    onSubmit={handleSubmit(onSubmit, handleFormErrors)}
                >
                    <div className="flex flex-col gap-1">
                        <span className="font-medium text-(--mui-palette-text-primary) text-sm">
                            New Password
                        </span>
                        <ValidCommonInput
                            control={control}
                            fullWidth
                            hasHelper
                            hasPasswordToggle
                            helperText="At least 8 characters."
                            name="password"
                            rules={{
                                deps: ['confirm_password'],
                                minLength: { message: 'Password must be at least 8 characters.', value: 8 },
                                required: 'Password is required.'
                            }}
                            size="large"
                            type="password"
                        />
                    </div>

                    <div className="flex flex-col gap-1">
                        <span className="font-medium text-(--mui-palette-text-primary) text-sm">
                            Confirm Password
                        </span>
                        <ValidCommonInput
                            control={control}
                            fullWidth
                            hasHelper
                            hasPasswordToggle
                            helperText="Re-enter the same password."
                            name="confirm_password"
                            rules={{
                                required: 'Please confirm your password.',
                                validate: (val) =>
                                    val === getValues('password')
                                        ? true
                                        : 'Passwords do not match.'
                            }}
                            size="large"
                            type="password"
                        />
                    </div>

                    {submitError && (
                        <p className="text-(--mui-palette-error-main) text-sm">
                            {submitError}
                        </p>
                    )}

                    <CommonButton
                        disabled={methods.formState.isSubmitting}
                        fullWidth
                        loading={methods.formState.isSubmitting}
                        type="submit"
                        variant="contained"
                    >
                        {getSubmitLabel(isRecovery, isPasswordSaved, methods.formState.isSubmitting)}
                    </CommonButton>
                </form>
            </CommonCard>
        </div>
    );
}