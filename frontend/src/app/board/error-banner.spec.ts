import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBanner } from './error-banner';

describe('ErrorBanner', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function show(message: string) {
    const fixture = TestBed.createComponent(ErrorBanner);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();
    let dismissed = 0;
    fixture.componentInstance.dismissed.subscribe(() => dismissed++);
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, root, dismissed: () => dismissed };
  }

  it('announces the message with the error icon, and says when it is dismissed', () => {
    const { root, dismissed } = show('Could not load the board.');

    expect(root.getAttribute('role')).toBe('alert');
    expect(root.textContent).toContain('Could not load the board.');
    expect(root.querySelector('app-icon')).not.toBeNull();
    root.querySelector('button')!.click();

    expect(dismissed()).toBe(1);
  });

  it('waits for Dismiss, however long', () => {
    const { root, dismissed } = show('You are no longer in this campaign.');
    vi.advanceTimersByTime(60_000);
    expect(dismissed()).toBe(0);
    expect(root.classList).not.toContain('fading-away');
  });
});
