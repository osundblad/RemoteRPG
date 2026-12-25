import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { FeedbackLink } from './feedback-link';

function render(newTab: boolean): HTMLAnchorElement {
  const fixture = TestBed.createComponent(FeedbackLink);
  fixture.componentRef.setInput('newTab', newTab);
  fixture.detectChanges();
  return (fixture.nativeElement as HTMLElement).querySelector('a')!;
}

describe('FeedbackLink', () => {
  it('leads to the feedback page, and says what it is for', () => {
    const link = render(false);
    expect(link.getAttribute('href')).toBe('#/feedback');
    expect(link.textContent?.trim()).toBe('Feedback');
    expect(link.title).toContain('wrong, confusing or missing');
    expect(link.hasAttribute('target')).toBe(false);
  });

  it('opens a new tab from a tool, and says so to a screen reader', () => {
    const link = render(true);
    expect([link.target, link.rel]).toEqual(['_blank', 'noopener']);
    expect(link.textContent?.replace(/\s+/g, ' ').trim()).toBe('Feedback (opens in a new tab)');
  });
});
