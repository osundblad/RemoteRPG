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
  /** Whether the server refused an upload as too large (its message says how large one may be). */
  readonly tooLarge: boolean;
  /** Whether one of the server's limits refused it: the page may know an earlier value of that. */
  readonly limit: boolean;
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
    limit: error.error?.limit === true,
  };
}

/** The server's reason for refusing a call, as it gives it, or {@code fallback} when it gives none. */
export function errorText(error: unknown, fallback: string): string {
  return apiError(error)?.message ?? fallback;
}

/** Whether a change got no answer, as the connection broke: the server may have saved all of it. */
export function unanswered(e: unknown): boolean {
  return apiError(e)?.unreachable ?? false;
}

/** Whether a failed change may be saved all the same: it got no answer, or the server failed on the way. */
export function leavesOpen(e: unknown): boolean {
  return unanswered(e) || (apiError(e)?.status ?? 0) >= 500;
}

/**
 * Says that nobody knows whether something was done ("Elric was changed"), why, and what to do next. What is loaded since may not show it
 * yet: the server may still be at work on it.
 */
export function uncertain(
  e: unknown,
  done: string,
  next = 'Load the page again in a moment to be sure.',
): string {
  const why = unanswered(e) ? 'gave no answer' : 'failed';
  return `The server ${why}, so it is not certain whether ${done}. ${next}`;
}

/**
 * Why a change failed: the server's reason or {@code fallback}; or that it is not certain whether it was done
 * ("Stormbringer was moved to the trash"), when the failure leaves that open.
 */
export function changeErrorText(e: unknown, fallback: string, done: string): string {
  return errorText(e, leavesOpen(e) ? uncertain(e, done) : fallback);
}
