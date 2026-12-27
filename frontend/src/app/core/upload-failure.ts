import { apiError } from './api-error';

/** Why an upload failed, in the server's words when it gave any, e.g. that the file is not a supported image. */
export function uploadFailure(what: string, error: unknown): string {
  return failure(`upload the ${what}`, error);
}

/** Why something could not be done: "Could not {doing}: ...". */
export function failure(doing: string, error: unknown): string {
  const failed = apiError(error);
  let reason: string | undefined;
  if (failed) {
    if (failed.unreachable) {
      reason = 'the server cannot be reached';
    } else if (failed.tooLarge) {
      reason = failed.message ?? 'the file is too large';
    } else {
      reason = failed.message ?? `the server answered ${failed.status}`;
    }
  } else if (error instanceof Error && error.message) {
    reason = error.message;
  }
  return reason ? `Could not ${doing}: ${reason}` : `Could not ${doing}.`;
}
