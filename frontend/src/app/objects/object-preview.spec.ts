import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ObjectPreview } from './object-preview';
import { ObjectRenderer, PreviewFrame } from './object-renderer';
import { SetItem } from './objects-archive';
import { Point } from './shapes';

const house: SetItem = { id: '1', generator: 'building', settings: {}, seed: 1, name: 'House' };
/** Ten squares across 100 pixels, the object in their middle. */
const frame: PreviewFrame = { squares: 10, left: 0, top: 0, x: 5, y: 5 };

function render(token: Point | null) {
  const renderer = { preview: vi.fn(() => true), ready: vi.fn(() => null) };
  TestBed.configureTestingModule({ providers: [{ provide: ObjectRenderer, useValue: renderer }] });
  const fixture = TestBed.createComponent(ObjectPreview);
  fixture.componentRef.setInput('item', house);
  fixture.componentRef.setInput('frame', frame);
  fixture.componentRef.setInput('token', token);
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
  const key = (name: string) => {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true });
    canvas.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  };
  return { renderer, canvas, pointer, key, moved };
}

describe('ObjectPreview', () => {
  it('is a picture without a sample token, and takes no keys or drags', () => {
    const { renderer, canvas, pointer, key, moved } = render(null);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.hasAttribute('tabindex')).toBe(false);
    expect(canvas.getAttribute('aria-label')).not.toContain('sample PC');
    expect(renderer.preview).toHaveBeenCalledWith(canvas, house, 1, frame, null);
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
    expect((renderer.preview.mock.calls.at(-1) as unknown[])[4]).toBe(moved.at(-1));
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
});
