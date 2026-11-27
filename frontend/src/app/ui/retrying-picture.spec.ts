import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PICTURE_TRIES } from '../core/picture-fetch';
import { RetryingPicture } from './retrying-picture';

@Component({
  imports: [RetryingPicture],
  template: `@if (shown()) {
    <img [appPicture]="url()" alt="" />
  }`,
})
class Host {
  readonly url = signal('/api/a.png');
  readonly shown = signal(true);
}

describe('RetryingPicture', () => {
  let fetch: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;
  let made: number;
  let revoked: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    fetch = vi.fn<(url: string) => Promise<Response>>();
    vi.stubGlobal('fetch', fetch);
    made = 0;
    revoked = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:copy-${++made}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function create() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const img = () => fixture.nativeElement.querySelector('img') as HTMLImageElement;
    const fail = () => img().dispatchEvent(new Event('error'));
    return { fixture, img, fail };
  }

  it('shows the picture at its URL', () => {
    const { img } = create();
    expect(img().getAttribute('src')).toBe('/api/a.png');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fetches a picture that failed again after 5 s, and shows what came back', async () => {
    fetch.mockResolvedValue(new Response('picture'));
    const { fixture, img, fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/a.png', expect.anything());
    fixture.detectChanges();
    expect(img().getAttribute('src')).toBe('blob:copy-1');
  });

  it('honours the wait a 429 asks for while it tries again', async () => {
    fetch
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '8' } }))
      .mockResolvedValueOnce(new Response('picture'));
    const { fixture, img, fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(5_000 + 7_999);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    fixture.detectChanges();
    expect(img().getAttribute('src')).toBe('blob:copy-1');
  });

  it('leaves a picture that is not there as it is, and does not try once more', async () => {
    fetch.mockResolvedValue(new Response(null, { status: 404 }));
    const { fixture, img, fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    fail();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    fixture.detectChanges();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(img().getAttribute('src')).toBe('/api/a.png');
  });

  it('gives up after a few tries while the server stays too busy', async () => {
    fetch.mockImplementation(async () => new Response(null, { status: 429 }));
    const { fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    fail();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(PICTURE_TRIES);
  });

  it('does not fetch again when what came back cannot be shown either', async () => {
    fetch.mockResolvedValue(new Response('not a picture'));
    const { fixture, fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(5_000);
    fixture.detectChanges();
    fail();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('starts over for a new URL, and lets the last copy go', async () => {
    fetch.mockImplementation(async () => new Response('picture'));
    const { fixture, img, fail } = create();
    fail();
    await vi.advanceTimersByTimeAsync(5_000);
    fixture.detectChanges();

    fixture.componentInstance.url.set('/api/b.png');
    fixture.detectChanges();
    expect(img().getAttribute('src')).toBe('/api/b.png');
    expect(revoked).toEqual(['blob:copy-1']);
    fail();
    await vi.advanceTimersByTimeAsync(5_000);
    fixture.detectChanges();
    expect(fetch).toHaveBeenLastCalledWith('/api/b.png', expect.anything());
    expect(img().getAttribute('src')).toBe('blob:copy-2');
  });

  it('stops trying once the picture is gone', async () => {
    fetch.mockResolvedValue(new Response('picture'));
    const { fixture, fail } = create();
    fail();
    fixture.componentInstance.shown.set(false);
    fixture.detectChanges();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(fetch).not.toHaveBeenCalled();
  });
});
