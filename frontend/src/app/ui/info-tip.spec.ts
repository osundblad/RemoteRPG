import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INFO_TIP_HOVER_MS, INFO_TIP_LEAVE_MS, InfoTip } from './info-tip';

@Component({
  imports: [InfoTip],
  template: `
    <label class="fog">
      <input type="checkbox" />
      Fog of war
      <app-info-tip
        tipId="fog-info"
        label="About fog of war"
        text="Players see what their PCs see."
      />
    </label>
    <details>
      <summary>
        Walls
        <app-info-tip tipId="walls-info" label="About walls" text="Walls block the view." />
      </summary>
    </details>
    <button type="button" class="outside">Elsewhere</button>
  `,
})
class Host {}

describe('InfoTip', () => {
  function setup() {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const [fog, walls] = Array.from(root.querySelectorAll<HTMLElement>('app-info-tip'));
    const bubbleOf = (tip: HTMLElement) => tip.querySelector<HTMLElement>('.info-bubble')!;
    const shown = (tip: HTMLElement) => {
      fixture.detectChanges();
      return !bubbleOf(tip).hidden;
    };
    return { fixture, root, fog, walls, bubbleOf, shown };
  }

  const press = (target: HTMLElement, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event;
  };
  const pointer = (target: HTMLElement, type: string, pointerType = 'mouse') =>
    target.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: type === 'pointerdown' }));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is a button that tells its text to screen readers, with no browser tooltip', () => {
    const { fog, shown } = setup();
    expect(fog.getAttribute('role')).toBe('button');
    expect(fog.getAttribute('tabindex')).toBe('0');
    expect(fog.getAttribute('aria-label')).toBe('About fog of war');
    expect(fog.getAttribute('aria-describedby')).toBe('fog-info');
    expect(fog.querySelector('#fog-info')?.textContent).toBe('Players see what their PCs see.');
    expect(fog.hasAttribute('title')).toBe(false);
    expect(fog.getAttribute('aria-expanded')).toBe('false');
    expect(shown(fog)).toBe(false);
  });

  it('shows its text at once on a click, and puts it away on the next, never changing its label’s control', () => {
    const { root, fog, bubbleOf, shown } = setup();
    const checkbox = root.querySelector<HTMLInputElement>('.fog input')!;

    fog.click();
    expect(shown(fog)).toBe(true);
    expect(checkbox.checked).toBe(false);
    expect(bubbleOf(fog).textContent).toBe('Players see what their PCs see.');
    expect(fog.getAttribute('aria-expanded')).toBe('true');
    expect(fog.classList).toContain('open');

    bubbleOf(fog).click(); // reading it, not closing it
    expect(shown(fog)).toBe(true);

    // The label's own click (what browsers check before changing its control) is stopped, and never reaches it.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    const reached = vi.fn();
    fog.closest('label')!.addEventListener('click', reached);
    fog.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    expect(shown(fog)).toBe(false);
    expect(checkbox.checked).toBe(false);
  });

  it('does not open the fold its summary belongs to', () => {
    const { root, walls, shown } = setup();
    walls.click();
    expect(shown(walls)).toBe(true);
    expect(root.querySelector('details')!.open).toBe(false);
  });

  it('shows with Enter or Space, and goes with Escape (the focus back on the icon) or Tab', () => {
    const { fog, shown } = setup();
    document.body.append(fog.closest('label')!.parentElement!);

    const space = press(fog, ' ');
    expect(space.defaultPrevented).toBe(true); // no scrolling
    expect(shown(fog)).toBe(true);
    press(fog, ' ');
    expect(shown(fog)).toBe(false);

    press(fog, 'Enter');
    expect(shown(fog)).toBe(true);
    const escape = press(fog, 'Escape');
    expect(escape.defaultPrevented).toBe(true);
    expect(shown(fog)).toBe(false);
    expect(document.activeElement).toBe(fog);

    press(fog, 'Enter');
    press(fog, 'Tab');
    expect(shown(fog)).toBe(false);
    // Escape with nothing shown is left to the page.
    expect(press(fog, 'Escape').defaultPrevented).toBe(false);
  });

  it('shows after a moment of hovering, and goes once the pointer leaves it and its bubble', () => {
    const { fog, bubbleOf, shown } = setup();

    pointer(fog, 'pointerenter');
    vi.advanceTimersByTime(INFO_TIP_HOVER_MS - 1);
    expect(shown(fog)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(shown(fog)).toBe(true);

    // Crossing over to the bubble keeps it.
    pointer(fog, 'pointerleave');
    pointer(bubbleOf(fog), 'pointerenter');
    vi.advanceTimersByTime(INFO_TIP_LEAVE_MS);
    expect(shown(fog)).toBe(true);
    pointer(bubbleOf(fog), 'pointerleave');
    vi.advanceTimersByTime(INFO_TIP_LEAVE_MS);
    expect(shown(fog)).toBe(false);

    // Passing over it shows nothing.
    pointer(fog, 'pointerenter');
    pointer(fog, 'pointerleave');
    vi.advanceTimersByTime(INFO_TIP_HOVER_MS);
    expect(shown(fog)).toBe(false);
  });

  it('keeps a bubble shown on hover once the icon is clicked', () => {
    const { fog, shown } = setup();
    pointer(fog, 'pointerenter');
    vi.advanceTimersByTime(INFO_TIP_HOVER_MS);
    fog.click();
    pointer(fog, 'pointerleave');
    vi.advanceTimersByTime(INFO_TIP_LEAVE_MS);
    expect(shown(fog)).toBe(true);
  });

  it('takes a tap as a click only, not as hovering too', () => {
    const { fog, shown } = setup();
    pointer(fog, 'pointerenter', 'touch');
    vi.advanceTimersByTime(INFO_TIP_HOVER_MS);
    expect(shown(fog)).toBe(false);
    fog.click();
    expect(shown(fog)).toBe(true);
  });

  it('shows one bubble at a time', () => {
    const { fog, walls, shown } = setup();
    fog.click();
    walls.click();
    expect(shown(fog)).toBe(false);
    expect(shown(walls)).toBe(true);
  });

  it('goes when something else is pressed or the page scrolls', () => {
    const { root, fog, bubbleOf, shown } = setup();
    fog.click();
    pointer(bubbleOf(fog), 'pointerdown');
    expect(shown(fog)).toBe(true);
    pointer(root.querySelector<HTMLElement>('.outside')!, 'pointerdown');
    expect(shown(fog)).toBe(false);

    fog.click();
    expect(shown(fog)).toBe(true);
    window.dispatchEvent(new Event('scroll'));
    expect(shown(fog)).toBe(false);

    fog.click();
    expect(shown(fog)).toBe(true);
    root.querySelector('details')!.dispatchEvent(new Event('scroll')); // a panel scrolling
    expect(shown(fog)).toBe(false);
  });

  it('lets go of the shown bubble when it is gone', () => {
    const { fixture, walls, shown } = setup();
    walls.click();
    expect(shown(walls)).toBe(true);
    fixture.destroy();
    // A tip made afterwards is shown on its own.
    const again = setup();
    again.fog.click();
    expect(again.shown(again.fog)).toBe(true);
  });
});
