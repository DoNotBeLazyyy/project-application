import { supabase } from '@services/supabase.client';
import { useAppStore } from '@stores/app.store';
import { useLoadingStore } from '@stores/loading.store';
import { useToastStore } from '@stores/toast.store';
import { FunctionsHttpError, SupabaseClient } from '@supabase/supabase-js';
import { ServiceErrorProps, ServiceResult } from '@type/service.type';
import { parseServiceError } from '@utils/error.util';

interface RawResponse {
    data: unknown;
    error: unknown;
    status?: number;
}

type QueryBuilderFn = (client: SupabaseClient) => PromiseLike<RawResponse>;

function isPostgresRpcError(error: unknown): boolean {
    return (
        typeof error === 'object'
        && error !== null
        && 'code' in error
        && typeof (error as { code?: unknown })['code'] === 'string'
        && /^[0-9A-Z]{5}$/.test((error as { code: string })['code'])
    );
}

function shouldRedirectToLogin(status: number | undefined, error: unknown): boolean {
    if (status !== 401 && status !== 403) {
        return false;
    }

    return !isPostgresRpcError(error);
}

/**
 * A 401/403 does not always mean the login is gone: a 403 is usually a permissions problem.
 * Only leave the page when Supabase confirms the login is invalid, and sign out for real so the
 * login page does not restore the old login and send the user straight back to the dashboard.
 */
async function handleAuthFailure(): Promise<void> {
    const { data, error } = await supabase.auth.getUser();
    if (!error && data?.user) {
        return;
    }

    await supabase.auth.signOut({ scope: 'local' });
    useAppStore.getState()
        .clearSession();
    window.location.href = '/login';
}

function isRpcFailurePayload(data: unknown): data is { success: false; message: string } {
    return (
        typeof data === 'object'
        && data !== null
        && 'success' in data
        && (data as Record<string, unknown>)['success'] === false
        && typeof (data as Record<string, unknown>)['message'] === 'string'
    );
}

function isRpcSuccessPayload(data: unknown): data is { success: true; message: string } {
    return (
        typeof data === 'object'
        && data !== null
        && 'success' in data
        && (data as Record<string, unknown>)['success'] === true
        && typeof (data as Record<string, unknown>)['message'] === 'string'
    );
}

function notify(message: string, variant: 'error' | 'success'): void {
    try {
        useToastStore.getState()
            .showToast(message, variant);
    }
    catch {
        return;
    }
}

export interface CallRpcOptions {
    background?: boolean;
    silent?: boolean;
}

function isBackgroundCall(options?: CallRpcOptions): boolean {
    return options?.background === true || options?.silent === true;
}

function isSilentCall(options?: CallRpcOptions): boolean {
    return options?.silent === true;
}

const READ_RPC_PATTERN = /^fn_(get|list)_/;
const READ_RETRY_DELAY_MS = 700;

/**
 * A dropped connection or a 5xx from an idle database is usually gone a moment later.
 * Read-only RPCs (fn_get_* / fn_list_*) are retried once in that case so a screen does not
 * open on an empty state; writes are never retried, and database errors are returned as-is.
 */
function isTransientFailure(status: number | undefined, error: unknown): boolean {
    if (!error || isPostgresRpcError(error)) {
        return false;
    }

    return !status || status >= 500;
}

async function runRpcWithReadRetry(fn: string, params?: Record<string, unknown>) {
    const first = await supabase.rpc(fn, params);

    if (!READ_RPC_PATTERN.test(fn) || !isTransientFailure(first.status, first.error)) {
        return first;
    }

    await new Promise((resolve) => setTimeout(resolve, READ_RETRY_DELAY_MS));

    return supabase.rpc(fn, params);
}

export async function callRpc<T>(
    fn: string,
    params?: Record<string, unknown>,
    options?: CallRpcOptions
): Promise<ServiceResult<T>> {
    const isSilent = isSilentCall(options);
    const isBackground = isBackgroundCall(options);

    if (!isBackground) {
        useLoadingStore.getState()
            .show();
    }
    try {
        const { data, error, status } = await runRpcWithReadRetry(fn, params);

        if (error) {
            if (shouldRedirectToLogin(status, error)) {
                await handleAuthFailure();
            }
            const parsed = parseServiceError(error);
            if (parsed.status === null && typeof status === 'number') {
                parsed.status = status;
            }
            if (!isSilent) {
                notify(parsed.message, 'error');
            }
            return { data: null, error: parsed };
        }

        if (isRpcFailurePayload(data)) {
            if (!isSilent) {
                notify(data.message, 'error');
            }
            return {
                data: null,
                error: {
                    code: null, message: data.message, status: null
                }
            };
        }

        if (isRpcSuccessPayload(data) && !isSilent) {
            notify(data.message, 'success');
        }

        return { data: data as T, error: null };
    }
    catch (err) {
        const parsed = parseServiceError(err);
        if (!isSilent) {
            notify(parsed.message, 'error');
        }
        return { data: null, error: parsed };
    }
    finally {
        if (!isBackground) {
            useLoadingStore.getState()
                .hide();
        }
    }
}

export async function callStorage<T>(
    operation: () => Promise<ServiceResult<T>>,
    options?: CallRpcOptions
): Promise<ServiceResult<T>> {
    const isSilent = isSilentCall(options);
    const isBackground = isBackgroundCall(options);

    if (!isBackground) {
        useLoadingStore.getState()
            .show();
    }
    try {
        const result = await operation();

        if (result.error) {
            if (shouldRedirectToLogin(result.error.status ?? undefined, result.error)) {
                await handleAuthFailure();
            }
            if (!isSilent) {
                notify(result.error.message, 'error');
            }
        }

        return result;
    }
    catch (err) {
        const parsed = parseServiceError(err);
        if (!isSilent) {
            notify(parsed.message, 'error');
        }
        return { data: null, error: parsed };
    }
    finally {
        if (!isBackground) {
            useLoadingStore.getState()
                .hide();
        }
    }
}

function isUnauthorizedFunctionError(error: unknown): boolean {
    return error instanceof FunctionsHttpError
        && (error.context as Response | undefined)?.status === 401;
}

async function parseFunctionError(error: unknown): Promise<ServiceErrorProps> {
    if (!(error instanceof FunctionsHttpError)) {
        return parseServiceError(error);
    }

    const response = error.context as Response;
    const status = typeof response?.status === 'number'
        ? response.status
        : null;

    try {
        const payload = await response.json() as { message?: string; code?: string } & Record<string, unknown>;
        return {
            message: typeof payload?.message === 'string'
                ? payload.message
                : 'The service is unavailable right now.',
            code: typeof payload?.code === 'string'
                ? payload.code
                : null,
            status,
            details: payload ?? undefined
        };
    }
    catch {
        return {
            message: 'The service is unavailable right now.', code: null, status
        };
    }
}

export async function callFunction<T>(
    name: string,
    body?: Record<string, unknown>,
    options?: CallRpcOptions
): Promise<ServiceResult<T>> {
    const isSilent = isSilentCall(options);
    const isBackground = isBackgroundCall(options);

    if (!isBackground) {
        useLoadingStore.getState()
            .show();
    }
    try {
        let { data, error } = await supabase.functions.invoke<T>(name, { body });

        // An expired login token gets a 401 before the function does any work, so it is safe
        // to refresh the login and send the same request once more.
        if (isUnauthorizedFunctionError(error)) {
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (!refreshError) {
                ({ data, error } = await supabase.functions.invoke<T>(name, { body }));
            }
        }

        if (error) {
            const parsed = await parseFunctionError(error);
            if (shouldRedirectToLogin(parsed.status ?? undefined, parsed)) {
                await handleAuthFailure();
            }
            if (!isSilent) {
                notify(parsed.message, 'error');
            }
            return { data: null, error: parsed };
        }

        if (isRpcFailurePayload(data)) {
            if (!isSilent) {
                notify(data.message, 'error');
            }
            return {
                data: null,
                error: {
                    code: null, message: data.message, status: null
                }
            };
        }

        if (isRpcSuccessPayload(data) && !isSilent) {
            notify(data.message, 'success');
        }

        return { data: data as T, error: null };
    }
    catch (err) {
        const parsed = parseServiceError(err);
        if (!isSilent) {
            notify(parsed.message, 'error');
        }
        return { data: null, error: parsed };
    }
    finally {
        if (!isBackground) {
            useLoadingStore.getState()
                .hide();
        }
    }
}

export async function callSingle<T>(
    queryFn: QueryBuilderFn,
    options?: CallRpcOptions
): Promise<ServiceResult<T>> {
    const isSilent = isSilentCall(options);
    const isBackground = isBackgroundCall(options);

    if (!isBackground) {
        useLoadingStore.getState()
            .show();
    }
    try {
        const { data, error, status } = await queryFn(supabase);
        if (error) {
            if (shouldRedirectToLogin(status, error)) {
                await handleAuthFailure();
            }
            const parsed = parseServiceError(error);
            if (!isSilent) {
                notify(parsed.message, 'error');
            }
            return { data: null, error: parsed };
        }
        return { data: data as T, error: null };
    }
    catch (err) {
        const parsed = parseServiceError(err);
        if (!isSilent) {
            notify(parsed.message, 'error');
        }
        return { data: null, error: parsed };
    }
    finally {
        if (!isBackground) {
            useLoadingStore.getState()
                .hide();
        }
    }
}