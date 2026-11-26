import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StickyActions } from './sticky-actions';

@Component({
  imports: [StickyActions],
  template: `<div class="actions" appStickyActions><button type="button">Add</button></div>`,
})
class Host {}

/** An intersection observer that tells what the test says, as the browser would while the panel scrolls. */
function fakeObserver() {
  const observers: { callback: IntersectionObserverCallback; target?: Element }[] = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly entry: { callback: IntersectionObserverCallback; target?: Element };
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.target = target;
      }
      disconnect() {
        observers.splice(observers.indexOf(this.entry), 1);
      }
    },
  );
  /** The buttons are {@code top} to {@code bottom} on the screen, and the panel shows them from top to visibleBottom. */
  const report = (top: number, bottom: number, visibleTop: number, visibleBottom: number) => {
    for (const { callback, target } of observers) {
      const height = bottom - top;
      const shown = Math.max(0, Math.min(bottom, visibleBottom) - Math.max(top, visibleTop));
      callback(
        [
          {
            target: target!,
            isIntersecting: shown > 0,
            intersectionRatio: shown / height,
            boundingClientRect: { top, bottom } as DOMRectReadOnly,
            intersectionRect: { top: Math.max(top, visibleTop) } as DOMRectReadOnly,
          } as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    }
  };
  return { observers, report };
}

describe('StickyActions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sticks to the bottom of the panel, marked stuck only while the form goes on below', () => {
    const { report, observers } = fakeObserver();
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    TestBed.tick();
    const actions = (fixture.nativeElement as HTMLElement).querySelector('.actions')!;
    expect(actions.classList).toContain('sticky-actions');

    report(500, 540, 0, 539); // the last pixel past the panel's edge: stuck there
    fixture.detectChanges();
    expect(actions.classList).toContain('stuck');

    report(300, 340, 0, 539); // at the end of the form, wholly in view
    fixture.detectChanges();
    expect(actions.classList).not.toContain('stuck');

    report(-10, 30, 0, 539); // scrolled past them upwards: not stuck at the bottom
    fixture.detectChanges();
    expect(actions.classList).not.toContain('stuck');

    fixture.destroy();
    expect(observers).toHaveLength(0);
  });

  it('just stays in place where the browser has no intersection observer', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    TestBed.tick();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.sticky-actions.stuck'),
    ).toBeNull();
  });
});
