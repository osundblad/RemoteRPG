import { HttpErrorResponse } from '@angular/common/http';

/** A call to the server that failed, as the pages need it: how the server answered, and why it refused. */
export interface ApiError {
  /** The HTTP status; 0 when the call never got an answer. */
  readonly status: number;
  /** The server's reason for refusing the call (e.g. which row of a table is wrong); null when it gave none. */
  readonly message: string | null;
  /** The field of the request that is at fault, when the server names one (a roll's {@code variables}); else null. */
  readonly field: string | null;
  /** Whether the server could not be reached: the call never got an answer. */
  readonly unreachable: boolean;
  /** Whether the server refused an upload as too large (its limit is 100 MB). */
  readonly tooLarge: boolean;
}

/** The failed call behind {@code error}, or null when {@code error} is something else (a failure in the browser). */
export function apiError(error: unknown): ApiError | null {
  if (!(error instanceof HttpErrorResponse)) {
    return null;
  }
  // Without an answer the error is the browser's own ("Failed to fetch"), not a reason the server gave
  const message: unknown = error.status === 0 ? null : error.error?.message;
  const field: unknown = error.error?.field;
  return {
    status: error.status,
    message: typeof message === 'string' && message ? message : null,
    field: typeof field === 'string' && field ? field : null,
    unreachable: error.status === 0,
    tooLarge: error.status === 413,
  };
}

/** The server's reason for refusing a call, as it gives it, or {@code fallback} when it gives none. */
export function errorText(error: unknown, fallback: string): string {
  return apiError(error)?.message ?? fallback;
}
