export interface ServiceErrorProps {
    message: string;
    code: string | null;
    status: number | null;
    // Extra fields a server function sent with its error, e.g. the user_id of a matching account
    details?: Record<string, unknown>;
}

export interface ServiceResult<T> {
    data: T | null;
    error: ServiceErrorProps | null;
}

export interface SupabaseRawResult<T> {
    data: T | null;
    error: { message: string; code?: string; status?: number; details?: string } | null;
}