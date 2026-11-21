import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DescriptionTip } from './description-tip';

describe('DescriptionTip', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  /** A tip for a row at (50, 20) to (150, 40), with a link inside it. */
  function create(description: string | null, compact = false) {
    const anchor = document.createElement('div');
    anchor.innerHTML = '<a href="#">Orc</a>';
    anchor.getBoundingClientRect = () => ({ left: 50, top: 20, right: 150, bottom: 40 }) as DOMRect;
    document.body.append(anchor);
    const fixture = TestBed.createComponent(DescriptionTip);
    fixture.componentRef.setInput('anchor', anchor);
    fixture.componentRef.setInput('description', description);
    fixture.componentRef.setInput('compact', compact);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const tip = () => {
      fixture.detectChanges();
      return root.querySelector<HTMLElement>('[role=tooltip]');
    };
    return { fixture, anchor, tip };
  }

  it('shows the description formatted once the pointer has rested on the anchor, beside it', () => {
    const { anchor, tip } = create('A **big** orc.');

    anchor.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(399);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(1);

    expect(tip()?.querySelector('strong')?.textContent).toBe('big');
    expect(tip()?.style.left).toBe('158px');
    expect(tip()?.style.top).toBe('20px');
  });

  it('shows nothing when the pointer leaves before the delay, and hides when it leaves', () => {
    const { anchor, tip } = create('An orc.');

    anchor.dispatchEvent(new MouseEvent('mouseenter'));
    anchor.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(1000);
    expect(tip()).toBeNull();

    anchor.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(400);
    expect(tip()).not.toBeNull();
    anchor.dispatchEvent(new MouseEvent('mouseleave'));
    expect(tip()).toBeNull();
  });

  it('shows at once on focus, and stays while the focus moves inside the anchor', () => {
    const { anchor, tip } = create('An orc.');
    const link = anchor.querySelector('a')!;

    anchor.dispatchEvent(new FocusEvent('focusin'));
    expect(tip()).not.toBeNull();
    anchor.dispatchEvent(new FocusEvent('focusout', { relatedTarget: link }));
    expect(tip()).not.toBeNull();
    anchor.dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body }));
    expect(tip()).toBeNull();
  });

  it('shows a compact tip as plain text', () => {
    const { anchor, tip } = create('**12:30**', true);

    anchor.dispatchEvent(new FocusEvent('focusin'));

    expect(tip()?.classList).toContain('compact');
    expect(tip()?.textContent?.trim()).toBe('**12:30**');
  });

  it('shows nothing without a description', () => {
    const { anchor, tip } = create('  ');

    anchor.dispatchEvent(new FocusEvent('focusin'));

    expect(tip()).toBeNull();
  });
});
