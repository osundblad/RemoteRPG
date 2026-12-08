import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBanner } from './error-banner';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../core/notice-time';

describe('ErrorBanner', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function show(message: string, stays = false) {
    const fixture = TestBed.createComponent(ErrorBanner);
    fixture.componentRef.setInput('message', message);
    fixture.componentRef.setInput('stays', stays);
    fixture.detectChanges();
    let dismissed = 0;
    fixture.componentInstance.dismissed.subscribe(() => dismissed++);
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, dismissed: () => dismissed };
  }

  it('announces the message and says when it is dismissed', () => {
    const { root, dismissed } = show('The server is not answering.');

    expect(root.getAttribute('role')).toBe('alert');
    expect(root.textContent).toContain('The server is not answering.');
    root.querySelector('button')!.click();

    expect(dismissed()).toBe(1);
  });

  it('goes by itself after a while, the time starting anew for a new message', () => {
    const { fixture, dismissed } = show('Not allowed.');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1000);
    fixture.componentRef.setInput('message', 'Not sent: you are offline.');
    fixture.detectChanges();

    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
    expect(dismissed()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(dismissed()).toBe(1);
  });

  it('stays while the pointer is over it or the focus in it, and gets its full time when left', () => {
    const { root, dismissed } = show('Not allowed.');
    root.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(dismissed()).toBe(0);

    root.dispatchEvent(new MouseEvent('mouseleave'));
    root.querySelector('button')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(dismissed()).toBe(0);

    root.querySelector('button')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - 1);
    expect(dismissed()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(dismissed()).toBe(1);
  });

  it('fades away in the last part of its time, and comes back in full while the pointer is over it', () => {
    const { fixture, root, dismissed } = show('Rolling too fast, wait a moment');
    const fading = () => {
      fixture.detectChanges();
      return root.classList.contains('fading-away');
    };
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS - 1);
    expect(fading()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(fading()).toBe(true);

    root.dispatchEvent(new MouseEvent('mouseenter'));
    expect(fading()).toBe(false);
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 3);
    expect(fading()).toBe(false);
    expect(dismissed()).toBe(0);

    root.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    expect(fading()).toBe(true);
    vi.advanceTimersByTime(NOTICE_FADE_MS);
    expect(dismissed()).toBe(1);
  });

  it('waits for Dismiss when it asks the viewer to act', () => {
    const { dismissed } = show('You are no longer in this campaign.', true);
    vi.advanceTimersByTime(NOTICE_SHOWN_MS * 10);
    expect(dismissed()).toBe(0);
  });
});
