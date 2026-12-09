import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FadingMessage } from '../core/fading-message';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../core/notice-time';
import { FadingText } from './fading-text';

@Component({
  imports: [FadingText],
  template: `<p [appFadingText]="message">{{ message.text() }}</p>`,
})
class Host {
  readonly message = new FadingMessage();
}

describe('FadingText', () => {
  afterEach(() => vi.useRealTimers());

  it('fades with its message, which stays in full while the pointer is over it', () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Host);
    const message = fixture.componentInstance.message;
    message.show('Not a campaign file.');
    fixture.detectChanges();
    const p = (fixture.nativeElement as HTMLElement).querySelector('p')!;
    expect(p.classList).not.toContain('fading-away');

    vi.advanceTimersByTime(NOTICE_SHOWN_MS - NOTICE_FADE_MS);
    fixture.detectChanges();
    expect(p.classList).toContain('fading-away');

    p.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(p.classList).not.toContain('fading-away');
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    expect(message.text()).toBe('Not a campaign file.');

    p.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(NOTICE_SHOWN_MS);
    expect(message.text()).toBeNull();
    message.stop();
  });
});
