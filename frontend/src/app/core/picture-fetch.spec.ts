import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchPicture, PICTURE_TRIES, PictureLoadError, retryAfter } from './picture-fetch';

/** An answer of the server: the picture when 200, else the status with the headers given. */
function answer(status: number, headers: Record<string, string> = {}): Response {
  return new Response(status === 200 ? 'picture' : null, { status, headers });
}

/** A fetch that answers each call with the next of these, or fails like a network error for an Error. */
function server(...answers: (Response | Error)[]) {
  const fetch = vi.fn(async () => {
    const next = answers.shift();
    if (!next) {
      throw new Error('asked once too often');
    }
    if (next instanceof Error) {
      throw next;
    }
    return next;
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

/** Settles the promise without awaiting it, so the test can move the clock while it runs. */
function track<T>(promise: Promise<T>) {
  const state: { value?: T; error?: unknown; done: boolean } = { done: false };
  promise.then(
    (value) => Object.assign(state, { value, done: true }),
    (error: unknown) => Object.assign(state, { error, done: true }),
  );
  return state;
}

describe('fetchPicture', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('fetches the picture once, with the session cookie', async () => {
    const fetch = server(answer(200));
    const blob = await fetchPicture('/api/p.png');
    expect(await blob.text()).toBe('picture');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/p.png', {
      credentials: 'same-origin',
      signal: undefined,
    });
  });

  it('waits as long as a 429 says in Retry-After before asking again', async () => {
    const fetch = server(answer(429, { 'Retry-After': '2' }), answer(200));
    const result = track(fetchPicture('/api/p.png'));
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it('waits 5 s, then twice as long each time, when the server names no wait', async () => {
    const fetch = server(answer(503), new TypeError('Failed to fetch'), answer(502), answer(200));
    const result = track(fetchPicture('/api/p.png'));
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(result.done).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it(`gives up after ${PICTURE_TRIES} tries, with the last status`, async () => {
    const fetch = server(...Array.from({ length: PICTURE_TRIES }, () => answer(429)));
    const result = track(fetchPicture('/api/p.png'));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(PICTURE_TRIES);
    expect(result.error).toBeInstanceOf(PictureLoadError);
    expect((result.error as PictureLoadError).status).toBe(429);
  });

  it('gives up after as many network errors, with the last of them', async () => {
    const failure = new TypeError('Failed to fetch');
    const fetch = server(...Array.from({ length: PICTURE_TRIES }, () => failure));
    const result = track(fetchPicture('/api/p.png'));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(PICTURE_TRIES);
    expect(result.error).toBe(failure);
  });

  it.each([404, 403, 400, 500])('does not ask again after %i', async (status) => {
    const fetch = server(answer(status));
    const result = track(fetchPicture('/api/p.png'));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((result.error as PictureLoadError).status).toBe(status);
  });

  it('waits 5 s before the first try after a failure seen elsewhere', async () => {
    const fetch = server(answer(200));
    const result = track(fetchPicture('/api/p.png', { waitFirst: true }));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.done).toBe(true);
  });

  it('stops while it waits once the picture is no longer wanted', async () => {
    const fetch = server(answer(429), answer(200));
    const stop = new AbortController();
    const result = track(fetchPicture('/api/p.png', { signal: stop.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    stop.abort();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.error).toBe(stop.signal.reason);
  });

  it('does not start when the picture is no longer wanted', async () => {
    const fetch = server(answer(200));
    const stop = new AbortController();
    stop.abort();
    await expect(fetchPicture('/api/p.png', { signal: stop.signal, waitFirst: true })).rejects.toBe(
      stop.signal.reason,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not ask again after its fetch was aborted', async () => {
    const stop = new AbortController();
    const fetch = vi.fn(async () => {
      stop.abort();
      throw stop.signal.reason;
    });
    vi.stubGlobal('fetch', fetch);
    const result = track(fetchPicture('/api/p.png', { signal: stop.signal }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(result.error).toBe(stop.signal.reason);
  });
});

describe('retryAfter', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['5', 5_000],
    [' 12 ', 12_000],
    ['0', 1_000],
    ['3600', 60_000],
  ])('reads %j seconds as %i ms, from a second to a minute', (header, ms) => {
    expect(retryAfter(answer(429, { 'Retry-After': header }))).toBe(ms);
  });

  it('reads a date as the time until then', () => {
    vi.useFakeTimers({ now: Date.parse('2026-11-27T12:00:00Z') });
    const header = 'Fri, 27 Nov 2026 12:00:07 GMT';
    expect(retryAfter(answer(503, { 'Retry-After': header }))).toBe(7_000);
  });

  it.each<Record<string, string>>([{}, { 'Retry-After': 'soon' }, { 'Retry-After': '' }])(
    'has none for %j',
    (headers) => {
      expect(retryAfter(answer(429, headers))).toBeUndefined();
    },
  );
});
