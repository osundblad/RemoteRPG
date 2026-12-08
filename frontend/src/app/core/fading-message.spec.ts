import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FadingMessage } from './fading-message';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from './notice-time';

describe('FadingMessage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('fades for the last part of its time, then is gone', () => {
    const message = new FadingMessage();
    message.show('Refused');

    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS - 1);
    expect(message.fading()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(message.fading()).toBe(true);
    expect(message.text()).toBe('Refused');
    vi.advanceTimersByTime(NOTICE_FADE_MS);
    expect(message.text()).toBeNull();
    expect(message.fading()).toBe(false);
  });

  it('gives a new message its full time', () => {
    const message = new FadingMessage();
    message.show('First');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);

    message.show('Second');
    expect(message.fading()).toBe(false);
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
    expect(message.text()).toBe('Second');
    vi.advanceTimersByTime(1);
    expect(message.text()).toBeNull();
  });

  it('stays in full while held, and starts its time anew when released', () => {
    const message = new FadingMessage();
    message.show('Refused');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    expect(message.fading()).toBe(true);

    message.hold();
    expect(message.fading()).toBe(false);
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(message.text()).toBe('Refused');

    message.release();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
    expect(message.text()).toBe('Refused');
    vi.advanceTimersByTime(1);
    expect(message.text()).toBeNull();
  });

  it('is not held any more once cleared, as what showed it is gone', () => {
    const message = new FadingMessage();
    message.show('First');
    message.hold();
    message.clear();
    expect(message.text()).toBeNull();

    message.show('Second');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    expect(message.text()).toBeNull();
  });

  it('goes nowhere by itself once stopped, and has nothing to time without a message', () => {
    const message = new FadingMessage();
    message.release();
    expect(vi.getTimerCount()).toBe(0);

    message.show('Refused');
    message.stop();
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 2);
    expect(message.text()).toBe('Refused');
  });
});
