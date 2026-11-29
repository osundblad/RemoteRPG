import { signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import {
  clampedView,
  contentPoint,
  DEFAULT_LIMITS,
  FITTED,
  pannedView,
  PanZoom,
  pinchedView,
  resizedView,
  sameView,
  sidesOf,
  View,
  wheeledView,
  zoomedView,
} from './pan-zoom';

/** A canvas 100 pixels across. */
const SIZE = 100;

describe('the view of a generator board', () => {
  it('zooms between fitted and six times the size, moved no further than 3/16 of it past the edges', () => {
    // Fitted, 3/16 of 100 pixels is 18.75.
    expect(clampedView({ scale: 0.5, x: 10, y: -10 }, SIZE)).toEqual({ scale: 1, x: 10, y: -10 });
    expect(clampedView({ scale: 0.5, x: 50, y: -50 }, SIZE)).toEqual({
      scale: 1,
      x: 18.75,
      y: -18.75,
    });
    // Six times: the content 600 pixels, its margin 112.5.
    expect(clampedView({ scale: 9, x: -900, y: 200 }, SIZE)).toEqual({
      scale: 6,
      x: 100 - 600 - 112.5,
      y: 112.5,
    });
    expect(DEFAULT_LIMITS).toEqual({ maxZoom: 6, margin: 3 / 16 });
  });

  it('keeps to limits of its own when given them', () => {
    const limits = { maxZoom: 2, margin: 0 };
    expect(clampedView({ scale: 9, x: -900, y: 200 }, SIZE, limits)).toEqual({
      scale: 2,
      x: -100,
      y: 0,
    });
  });

  it('zooms round a point, which stays where it is', () => {
    const view = zoomedView(FITTED, 50, 50, 2, SIZE);
    expect(view).toEqual({ scale: 2, x: -50, y: -50 });
    expect(contentPoint(view, 50, 50)).toEqual({ x: 50, y: 50 });
    expect(contentPoint(view, 0, 0)).toEqual({ x: 25, y: 25 });
    // Round a point off the canvas, the content is kept on it (its margin past the edge at most) rather than the point
    // in place.
    expect(zoomedView(FITTED, 200, 0, 2, SIZE)).toEqual({ scale: 2, x: -137.5, y: 0 });
  });

  it('zooms in with the wheel turned up and out with it turned down, no further than its limits', () => {
    const inward = wheeledView(FITTED, 50, 50, -200, SIZE);
    expect(inward.scale).toBeGreaterThan(1);
    expect(wheeledView(inward, 50, 50, 200, SIZE).scale).toBeCloseTo(1, 9);
    expect(wheeledView(FITTED, 50, 50, -100_000, SIZE).scale).toBe(6);
    expect(wheeledView(FITTED, 50, 50, 500, SIZE)).toEqual(FITTED);
  });

  it('moves round as far as its margin past the edges, fitted too', () => {
    const view = { scale: 2, x: -50, y: -50 };
    expect(pannedView(view, 20, -10, SIZE)).toEqual({ scale: 2, x: -30, y: -60 });
    expect(pannedView(view, 500, -500, SIZE)).toEqual({ scale: 2, x: 37.5, y: -137.5 });
    expect(pannedView(FITTED, 50, 10, SIZE)).toEqual({ scale: 1, x: 18.75, y: 10 });
  });

  it('follows a pinch within its limits', () => {
    const start = { distance: 10, boardPoint: { x: 50, y: 50 }, scale: 1 };
    expect(pinchedView(start, 20, { x: 50, y: 50 }, SIZE)).toEqual({ scale: 2, x: -50, y: -50 });
    expect(pinchedView(start, 100, { x: 50, y: 50 }, SIZE).scale).toBe(6);
    expect(pinchedView(start, 5, { x: 50, y: 50 }, SIZE)).toEqual(FITTED);
  });

  it('keeps each side of a canvas that is not square to its own length', () => {
    const size = { width: 200, height: 100 };
    // Fitted, the margin is 3/16 of each side: 37.5 across, 18.75 down.
    expect(clampedView({ scale: 1, x: 90, y: 90 }, size)).toEqual({ scale: 1, x: 37.5, y: 18.75 });
    expect(clampedView({ scale: 2, x: -900, y: -900 }, size)).toEqual({
      scale: 2,
      x: 200 - 400 - 75,
      y: 100 - 200 - 37.5,
    });
    expect(sidesOf(100)).toEqual({ width: 100, height: 100 });
  });

  it('is the same view on a larger canvas, resized', () => {
    expect(resizedView({ scale: 2, x: -50, y: 10 }, 2)).toEqual({ scale: 2, x: -100, y: 20 });
    expect(sameView(resizedView(FITTED, 3), FITTED)).toBe(true);
  });
});

describe('PanZoom', () => {
  /** A pan and zoom on a canvas 100 pixels across, and its view. */
  function panZoom(): { pz: PanZoom; view: ReturnType<typeof signal<View>> } {
    const view = signal<View>(FITTED);
    return { pz: new PanZoom(view, () => SIZE), view };
  }
  /** What PanZoom reads of a pointer event (jsdom has no PointerEvent). */
  const pointer = (_type: string, init: Partial<PointerEvent> = {}) =>
    ({ pointerId: 1, pointerType: 'mouse', button: 0, ...init }) as PointerEvent;
  const space = (type: 'keydown' | 'keyup', target: EventTarget = document.body) => {
    const event = new KeyboardEvent(type, { key: ' ', cancelable: true });
    Object.defineProperty(event, 'target', { value: target });
    return event;
  };

  it('zooms with the wheel round the pointer, and lets the page scroll where it zooms no further', () => {
    const { pz, view } = panZoom();
    const inward = new WheelEvent('wheel', { deltaY: -200, cancelable: true });
    pz.wheel(inward, { x: 50, y: 50 });
    expect(view().scale).toBeGreaterThan(1);
    expect(inward.defaultPrevented).toBe(true);
    expect(pz.fitted()).toBe(false);

    pz.fit();
    expect(view()).toEqual(FITTED);
    expect(pz.fitted()).toBe(true);
    // Zoomed out as far as it goes: the page scrolls, but a trackpad's pinch (with Ctrl) never zooms the page.
    const outward = new WheelEvent('wheel', { deltaY: 200, cancelable: true });
    pz.wheel(outward, { x: 50, y: 50 });
    expect(outward.defaultPrevented).toBe(false);
    const pinch = new WheelEvent('wheel', { deltaY: 200, ctrlKey: true, cancelable: true });
    pz.wheel(pinch, { x: 50, y: 50 });
    expect(pinch.defaultPrevented).toBe(true);
  });

  it.each([
    ['the middle button', 1],
    ['the right button', 2],
  ])('moves round with a drag of %s, and leaves the left one to its owner', (_, button) => {
    const { pz, view } = panZoom();
    expect(pz.down(pointer('pointerdown', { button: 0 }), { x: 50, y: 50 })).toBe(false);
    expect(pz.move(pointer('pointermove'), { x: 40, y: 40 })).toBe(false);
    pz.up(pointer('pointerup'));

    expect(pz.down(pointer('pointerdown', { button }), { x: 50, y: 50 })).toBe(true);
    expect(pz.panning()).toBe(true);
    expect(pz.cursor()).toBe('grabbing');
    expect(pz.move(pointer('pointermove'), { x: 60, y: 45 })).toBe(true);
    expect(view()).toEqual({ scale: 1, x: 10, y: -5 });
    pz.up(pointer('pointerup', { button }));
    expect(pz.panning()).toBe(false);
    expect(pz.cursor()).toBeNull();
    expect(pz.move(pointer('pointermove'), { x: 70, y: 45 })).toBe(false);
  });

  it('keeps to limits that change, on a canvas that is not square', () => {
    const view = signal<View>(FITTED);
    let maxZoom = 2;
    const pz = new PanZoom(
      view,
      () => ({ width: 200, height: 100 }),
      () => ({ maxZoom, margin: 0 }),
    );
    pz.wheel(new WheelEvent('wheel', { deltaY: -100_000 }), { x: 100, y: 50 });
    expect(view()).toEqual({ scale: 2, x: -100, y: -50 });
    maxZoom = 4;
    pz.wheel(new WheelEvent('wheel', { deltaY: -100_000 }), { x: 100, y: 50 });
    expect(view().scale).toBe(4);
  });

  it('moves round with any button it is told to grab with', () => {
    const { pz, view } = panZoom();
    pz.grab({ x: 50, y: 50 });
    pz.move(pointer('pointermove'), { x: 45, y: 55 });
    expect(view()).toEqual({ scale: 1, x: -5, y: 5 });
  });

  it('moves round with the left button while Space is held over the canvas, but not typed into a field', () => {
    const { pz, view } = panZoom();
    // Away from the canvas, Space is the page's.
    const away = space('keydown');
    pz.key(away, true);
    expect(away.defaultPrevented).toBe(false);
    expect(pz.spaceHeld()).toBe(false);

    pz.hover(true);
    const field = document.createElement('input');
    const typed = space('keydown', field);
    pz.key(typed, true);
    expect(typed.defaultPrevented).toBe(false);
    expect(pz.spaceHeld()).toBe(false);

    const held = space('keydown');
    pz.key(held, true);
    expect(held.defaultPrevented).toBe(true);
    expect(pz.spaceHeld()).toBe(true);
    expect(pz.cursor()).toBe('grab');
    expect(pz.down(pointer('pointerdown', { button: 0 }), { x: 50, y: 50 })).toBe(true);
    pz.move(pointer('pointermove'), { x: 40, y: 50 });
    expect(view()).toEqual({ scale: 1, x: -10, y: 0 });
    pz.up(pointer('pointerup'));

    pz.key(space('keyup'), false);
    expect(pz.spaceHeld()).toBe(false);
    // Other keys, and the window losing the keyboard while Space is down.
    pz.key(new KeyboardEvent('keydown', { key: 'a' }), true);
    expect(pz.spaceHeld()).toBe(false);
    pz.key(space('keydown'), true);
    pz.blur();
    expect(pz.spaceHeld()).toBe(false);
  });

  it('zooms with two fingers pinching, the first left to its owner until the second comes', () => {
    const { pz, view } = panZoom();
    const touch = (type: string, pointerId: number) =>
      pointer(type, { pointerId, pointerType: 'touch' });
    expect(pz.down(touch('pointerdown', 1), { x: 40, y: 50 })).toBe(false);
    expect(pz.move(touch('pointermove', 1), { x: 40, y: 50 })).toBe(false);
    expect(pz.down(touch('pointerdown', 2), { x: 60, y: 50 })).toBe(true);
    // Twice as far apart round the same middle: twice the size round it.
    expect(pz.move(touch('pointermove', 2), { x: 70, y: 50 })).toBe(true);
    expect(pz.move(touch('pointermove', 1), { x: 30, y: 50 })).toBe(true);
    expect(view()).toEqual({ scale: 2, x: -50, y: -50 });
    pz.up(touch('pointerup', 2));
    // One finger left: it pinches no more.
    expect(pz.move(touch('pointermove', 1), { x: 20, y: 50 })).toBe(false);
  });
});
