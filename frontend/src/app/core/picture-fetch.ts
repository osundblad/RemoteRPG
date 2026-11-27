/** How many times a picture is asked for at most: once, and again four times after a failure that may pass. */
export const PICTURE_TRIES = 5;

/** The wait before the first try again, when the server does not say; each further one waits twice as long. */
export const PICTURE_RETRY_DELAY_MS = 5_000;

/** The longest wait before trying again, whatever the server asks for. */
export const PICTURE_MAX_DELAY_MS = 60_000;

/**
 * The answers that may be different a moment later: the server had too many of the caller's requests at once (429,
 * with Retry-After), was too busy or restarting (502, 503, 504), or the request took too long (408). A picture that
 * is not there or not the caller's (404, 403) stays so, and is not asked for again.
 */
const PASSING_STATUSES = new Set([408, 429, 502, 503, 504]);

/** A picture the server would not send, with the status it answered. */
export class PictureLoadError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

/** How a picture is fetched. */
export interface PictureFetchOptions {
  /** Ends the tries, and any wait between them, when the picture is no longer wanted. */
  signal?: AbortSignal;
  /**
   * Waits before the first try, as after a failure seen elsewhere (an `<img>` that did not load, whose status is not
   * known).
   */
  waitFirst?: boolean;
}

/**
 * The picture at the URL, fetched with the session cookie. A failure that may pass (a network error, or a status in
 * {@link PASSING_STATUSES}) is tried again after the wait the server asks for in Retry-After, else after 5 s, 10 s,
 * 20 s and 40 s, at most {@link PICTURE_TRIES} times in all; any other status fails at once.
 */
export async function fetchPicture(url: string, options: PictureFetchOptions = {}): Promise<Blob> {
  const { signal } = options;
  let delay = options.waitFirst ? PICTURE_RETRY_DELAY_MS : 0;
  for (let attempt = 1; ; attempt++) {
    if (delay > 0) {
      await pause(delay, signal);
    }
    let response: Response;
    try {
      response = await fetch(url, { credentials: 'same-origin', signal });
    } catch (e) {
      if (signal?.aborted || attempt >= PICTURE_TRIES) {
        throw e;
      }
      delay = backoff(attempt);
      continue;
    }
    if (response.ok) {
      return response.blob();
    }
    if (!PASSING_STATUSES.has(response.status) || attempt >= PICTURE_TRIES) {
      throw new PictureLoadError(response.status);
    }
    delay = retryAfter(response) ?? backoff(attempt);
  }
}

/** The wait after the given failed try when the server names none: 5 s, then twice as long each time. */
function backoff(attempt: number): number {
  return Math.min(PICTURE_RETRY_DELAY_MS * 2 ** (attempt - 1), PICTURE_MAX_DELAY_MS);
}

/**
 * The wait the response asks for in its Retry-After header, as seconds or as a date, from a second to a minute;
 * undefined when it has none, or one that cannot be read.
 */
export function retryAfter(response: Response): number | undefined {
  const header = response.headers.get('Retry-After')?.trim();
  if (!header) {
    return undefined;
  }
  let ms: number;
  if (/^\d+$/.test(header)) {
    ms = Number(header) * 1000;
  } else {
    const date = Date.parse(header);
    if (Number.isNaN(date)) {
      return undefined;
    }
    ms = date - Date.now();
  }
  return Math.min(Math.max(ms, 1000), PICTURE_MAX_DELAY_MS);
}

/** Waits the given time, or fails as soon as the signal aborts. */
function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const aborted = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    signal?.addEventListener('abort', aborted, { once: true });
  });
}
