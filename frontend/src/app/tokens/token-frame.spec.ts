import { describe, expect, it } from 'vitest';
import {
  clampedCircle,
  looksBlurry,
  pictureAt,
  shownAt,
  startCircle,
  wheeledCircle,
  zoomedCircle,
} from './token-frame';

const wide = { width: 400, height: 200 };
const frame = { x: 300, y: 250, radius: 100 };

describe('the circle on a picture', () => {
  it('starts as large as fits, in the middle, but at the top of a tall picture', () => {
    expect(startCircle(wide)).toEqual({ x: 200, y: 100, r: 100 });
    expect(startCircle({ width: 200, height: 500 })).toEqual({ x: 100, y: 100, r: 100 });
    expect(startCircle({ width: 50, height: 50 })).toEqual({ x: 25, y: 25, r: 25 });
  });

  it('keeps its middle on the picture, and grows until it holds the whole of it', () => {
    expect(clampedCircle({ x: -5, y: 900, r: 1000 }, { width: 300, height: 400 })).toEqual({
      x: 0,
      y: 400,
      r: 250,
    });
    expect(clampedCircle({ x: 5, y: 5, r: 0.1 }, wide).r).toBe(8);
    // A tiny picture is not blown up out of reach of its own start.
    expect(clampedCircle({ x: 3, y: 3, r: 0.1 }, { width: 6, height: 6 }).r).toBe(3);
  });

  it('zooms with the point under the pointer staying there', () => {
    const circle = { x: 200, y: 100, r: 80 };
    const pointer = { x: 340, y: 230 };
    const at = pictureAt(circle, frame, pointer);

    for (const next of [
      wheeledCircle(circle, at, -200, wide),
      zoomedCircle(circle, at, 60, wide),
    ]) {
      expect(next.r).toBeLessThan(80); // zoomed in
      expect(shownAt(next, frame, at).x).toBeCloseTo(pointer.x);
      expect(shownAt(next, frame, at).y).toBeCloseTo(pointer.y);
    }
    expect(wheeledCircle(circle, at, 200, wide).r).toBeGreaterThan(80);
  });

  it('may look blurry when it takes in much less than the token has pixels', () => {
    expect(looksBlurry({ x: 0, y: 0, r: 80 }, 256)).toBe(true);
    expect(looksBlurry({ x: 0, y: 0, r: 80 }, 128)).toBe(false);
  });
});
