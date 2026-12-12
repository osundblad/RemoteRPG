import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toast, TOAST_MS, ToastMessage } from './toast';

describe('Toast', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function render() {
    const message = new ToastMessage();
    const fixture = TestBed.createComponent(Toast);
    fixture.componentRef.setInput('message', message);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const shown = () => {
      fixture.detectChanges();
      return root.querySelector('p.toast[role=status]');
    };
    return { message, shown };
  }

  it('shows nothing until told, then the notice for a while', () => {
    const { message, shown } = render();
    expect(shown()).toBeNull();

    message.show('Deleted 5 pictures.');
    expect(shown()?.textContent?.trim()).toBe('Deleted 5 pictures.');

    vi.advanceTimersByTime(TOAST_MS - 1);
    expect(shown()).not.toBeNull();
    vi.advanceTimersByTime(1);
    expect(shown()).toBeNull();
  });

  it('gives a new notice its full time, as a new element so it fades in again', () => {
    const { message, shown } = render();
    message.show('Merged 1 duplicate picture.');
    const first = shown();
    vi.advanceTimersByTime(TOAST_MS - 100);

    message.show('Deleted 2 pictures.');
    vi.advanceTimersByTime(TOAST_MS - 100);

    expect(shown()?.textContent?.trim()).toBe('Deleted 2 pictures.');
    expect(shown()).not.toBe(first);
  });

  it('is taken away at once by clear or an empty notice, and goes nowhere once stopped', () => {
    const { message, shown } = render();
    message.show('Imported 4 token pictures.');
    message.clear();
    expect(shown()).toBeNull();

    message.show('Imported 4 token pictures.');
    message.show(null);
    expect(shown()).toBeNull();

    message.show('Imported 4 token pictures.');
    message.stop();
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(shown()).not.toBeNull();
  });
});
