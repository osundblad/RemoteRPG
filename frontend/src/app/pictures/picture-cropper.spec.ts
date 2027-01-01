import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Box } from '../tokens/token-rendering';
import { PictureCropper } from './picture-cropper';

/** A cropper of a picture of 400 by 300 pixels, shown at half its size. */
function setup() {
  const fixture = TestBed.createComponent(PictureCropper);
  const asked: Box[] = [];
  const image = document.createElement('img');
  fixture.componentRef.setInput('image', image);
  fixture.componentRef.setInput('size', { width: 400, height: 300 });
  fixture.componentRef.setInput('crop', { x: 100, y: 100, width: 200, height: 100 });
  fixture.componentRef.setInput('shape', 'free');
  fixture.componentInstance.cropChange.subscribe((crop) => asked.push(crop));
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  vi.spyOn(el.querySelector('.picture')!, 'getBoundingClientRect').mockReturnValue({
    width: 200,
  } as DOMRect);
  const frame = el.querySelector<HTMLElement>('.frame')!;
  frame.setPointerCapture = vi.fn();
  const point = (type: string, x: number, y: number, on: Element = frame, pointerId = 1) => {
    const event = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: pointerId });
    on.dispatchEvent(event);
  };
  const key = (name: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: name, cancelable: true, ...init });
    frame.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { fixture, el, image, frame, asked, point, key };
}

describe('PictureCropper', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('shows the frame where the crop is', () => {
    const { style } = setup().frame;
    expect([style.left, style.width, style.height]).toEqual(['25%', '50%', '33.3333%']);
  });

  it('shows the picture it is given under the frame, and the next one in its place', () => {
    const { fixture, el, image } = setup();
    expect(el.querySelector('.picture')!.firstElementChild).toBe(image);
    const next = document.createElement('img');
    fixture.componentRef.setInput('image', next);
    fixture.detectChanges();
    expect([...el.querySelectorAll('img')]).toEqual([next]);
  });

  it('is moved by a drag, in the pixels of the picture, until it is let go', () => {
    const { asked, point } = setup();
    point('pointermove', 50, 50); // only passing by
    point('pointerdown', 10, 10);
    point('pointermove', 20, 15);
    point('pointermove', 99, 99, undefined, 2); // another finger
    point('pointerup', 20, 15);
    point('pointermove', 60, 60);
    expect(asked).toEqual([{ x: 120, y: 110, width: 200, height: 100 }]);
  });

  it('is resized by a handle', () => {
    const { el, asked, point } = setup();
    point('pointerdown', 0, 0, el.querySelector('[data-handle=se]')!);
    point('pointermove', 10, 20);
    expect(asked).toEqual([{ x: 100, y: 100, width: 220, height: 140 }]);
  });

  it('is moved by the arrow keys, ten pixels with Shift, and leaves the others alone', () => {
    const { asked, key } = setup();
    expect(key('ArrowLeft')).toBe(true);
    expect(key('ArrowDown', { shiftKey: true })).toBe(true);
    expect(key('ArrowLeft', { altKey: true })).toBe(false); // the browser's Back
    expect(key('Tab')).toBe(false);
    expect(asked.map(({ x, y }) => [x, y])).toEqual([
      [99, 100],
      [100, 110],
    ]);
  });
});
