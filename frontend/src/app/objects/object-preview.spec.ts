import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ObjectPreview } from './object-preview';
import { ObjectRenderer, PreviewFrame } from './object-renderer';
import { SetItem } from './objects-archive';
import { Point } from './shapes';

const house: SetItem = { id: '1', generator: 'building', settings: {}, seed: 1, name: 'House' };
/** Ten squares across 100 pixels, the object in their middle. */
const frame: PreviewFrame = { squares: 10, left: 0, top: 0, x: 5, y: 5 };

function render(token: Point | null, zoomable = false) {
  const renderer = { preview: vi.fn(() => true), ready: vi.fn(() => null) };
  TestBed.configureTestingModule({ providers: [{ provide: ObjectRenderer, useValue: renderer }] });
  const fixture = TestBed.createComponent(ObjectPreview);
  fixture.componentRef.setInput('item', house);
  fixture.componentRef.setInput('frame', frame);
  fixture.componentRef.setInput('token', token);
  fixture.componentRef.setInput('zoomable', zoomable);
  const moved: Point[] = [];
  fixture.componentInstance.tokenMoved.subscribe((p) => {
    moved.push(p);
    fixture.componentRef.setInput('token', p);
  });
  fixture.detectChanges();
  const canvas = (fixture.nativeElement as HTMLElement).querySelector('canvas')!;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  const pointer = (type: string, clientX: number, clientY: number, button = 0) => {
    canvas.dispatchEvent(new MouseEvent(type, { clientX, clientY, button }));
    fixture.detectChanges();
  };
  /** The wheel turned over (x, y); whether the page was kept from scrolling. */
  const wheel = (clientX: number, clientY: number, deltaY: number) => {
    const event = new WheelEvent('wheel', { clientX, clientY, deltaY, cancelable: true });
    canvas.dispatchEvent(event);
    fixture.detectChanges();
    return event.defaultPrevented;
  };
  const view = () => fixture.componentInstance.view();
  const key = (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true });
    canvas.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  return { renderer, canvas, pointer, key, moved, wheel, view };
}

describe('ObjectPreview', () => {
  it('is a picture without a sample token, and takes no keys or drags', () => {
    const { renderer, canvas, pointer, key, moved } = render(null);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.hasAttribute('tabindex')).toBe(false);
    expect(canvas.getAttribute('aria-label')).not.toContain('sample PC');
    expect(renderer.preview).toHaveBeenCalledWith(canvas, house, frame, null);
    pointer('pointerdown', 50, 50);
    pointer('pointermove', 60, 50);
    expect(key('ArrowLeft').defaultPrevented).toBe(false);
    expect(moved).toEqual([]);
  });

  it('has its sample token dragged, held where it was taken', () => {
    const { renderer, canvas, pointer, moved } = render({ x: 3, y: 0 });
    // The token is at (80, 50), taken a little right of its middle.
    pointer('pointermove', 82, 50);
    expect(canvas.classList).toContain('grab');
    pointer('pointerdown', 82, 50);
    pointer('pointermove', 62, 40);
    expect(moved.at(-1)!.x).toBeCloseTo(1, 9);
    expect(moved.at(-1)!.y).toBeCloseTo(-1, 9);
    expect((renderer.preview.mock.calls.at(-1) as unknown[])[3]).toBe(moved.at(-1));
    pointer('pointermove', 52, 50);
    expect(moved.at(-1)!.x).toBeCloseTo(0, 9);
    pointer('pointerup', 52, 50);
    pointer('pointermove', 10, 10);
    expect(moved).toHaveLength(2);
    expect(canvas.classList).not.toContain('grab');
  });

  it('is not dragged beside the token, or with another button', () => {
    const { pointer, moved } = render({ x: 3, y: 0 });
    pointer('pointerdown', 50, 50);
    pointer('pointermove', 40, 50);
    pointer('pointerdown', 80, 50, 2);
    pointer('pointermove', 70, 50);
    expect(moved).toEqual([]);
  });

  it('has its sample token moved with the arrow keys', () => {
    const { canvas, key, moved } = render({ x: 3, y: 0 });
    expect(canvas.getAttribute('tabindex')).toBe('0');
    expect(canvas.getAttribute('aria-label')).toContain('sample PC');
    expect(key('ArrowLeft').defaultPrevented).toBe(true);
    key('ArrowDown');
    expect(moved).toEqual([
      { x: 2.75, y: 0 },
      { x: 2.75, y: 0.25 },
    ]);
    expect(key('a').defaultPrevented).toBe(false);
  });

  describe('zoomable, as the big preview', () => {
    it('zooms with the wheel round the pointer', () => {
      const { canvas, wheel, view } = render(null, true);
      expect(canvas.title).toContain('zoom');
      expect(wheel(50, 50, -200)).toBe(true);
      expect(view().scale).toBeGreaterThan(1);
      // The middle of the canvas (180 of its 360 pixels) stays where it is.
      expect(view().x).toBeCloseTo(180 - 180 * view().scale, 9);
    });

    it('moves round with a left drag away from the sample PC, which is dragged as before', () => {
      const { canvas, pointer, moved, view } = render({ x: 3, y: 0 }, true);
      expect(canvas.style.cursor).toBe('grab');
      // 100 pixels shown of 360: ten of them are 36.
      pointer('pointerdown', 20, 20);
      expect(canvas.style.cursor).toBe('grabbing');
      pointer('pointermove', 30, 25);
      pointer('pointerup', 30, 25);
      expect(view()).toEqual({ scale: 1, x: 36, y: 18 });
      expect(moved).toEqual([]);
      expect(canvas.style.cursor).toBe('grab');

      pointer('pointerdown', 82, 50);
      pointer('pointermove', 62, 50);
      pointer('pointerup', 62, 50);
      expect(moved.at(-1)!.x).toBeCloseTo(1, 9);
      expect(view()).toEqual({ scale: 1, x: 36, y: 18 });
    });

    it('moves round with a drag of the right button, over the sample PC too, and has no menu of its own', () => {
      const { canvas, pointer, moved, view } = render({ x: 3, y: 0 }, true);
      pointer('pointerdown', 80, 50, 2);
      pointer('pointermove', 70, 50, 2);
      pointer('pointerup', 70, 50, 2);
      expect(view()).toEqual({ scale: 1, x: -36, y: 0 });
      expect(moved).toEqual([]);
      const menu = new MouseEvent('contextmenu', { cancelable: true });
      canvas.dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(true);
    });
  });

  it('as a thumbnail, neither zooms nor moves round, nor keeps the page from scrolling or its menu', () => {
    const { canvas, pointer, wheel, view } = render(null);
    expect(wheel(50, 50, -200)).toBe(false);
    pointer('pointerdown', 20, 20, 2);
    pointer('pointermove', 30, 20, 2);
    expect(view()).toEqual({ scale: 1, x: 0, y: 0 });
    expect(canvas.style.cursor).toBe('');
    expect(canvas.hasAttribute('title')).toBe(false);
    const menu = new MouseEvent('contextmenu', { cancelable: true });
    canvas.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);
    // Nor are keys elsewhere on the page kept from it, Space or any other.
    for (const name of [' ', 'a']) {
      const pressed = new KeyboardEvent('keydown', { key: name, cancelable: true });
      window.dispatchEvent(pressed);
      expect(pressed.defaultPrevented).toBe(false);
    }
  });
});
