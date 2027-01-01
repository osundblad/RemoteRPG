import { describe, expect, it } from 'vitest';
import { Box } from '../tokens/token-rendering';
import {
  CropShape,
  Handle,
  HANDLES,
  moved,
  resized,
  scaledSize,
  squareIn,
  wholeOf,
  withNumber,
} from './crop';

const picture = { width: 400, height: 300 };
const crop: Box = { x: 100, y: 100, width: 200, height: 100 };
const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

describe('crop', () => {
  it('makes the largest square in the middle of a crop', () => {
    expect(squareIn(wholeOf(picture))).toEqual(box(50, 0, 300, 300));
    expect(squareIn(box(10, 20, 50, 81))).toEqual(box(10, 35, 50, 50));
  });

  it('moves as far as the picture goes, by whole pixels', () => {
    expect(moved(crop, 5.4, -3.6, picture)).toEqual(box(105, 96, 200, 100));
    expect(moved(crop, 999, 999, picture)).toEqual(box(200, 200, 200, 100));
    expect(moved(crop, -999, -999, picture)).toEqual(box(0, 0, 200, 100));
  });

  it.each<[Handle, Box]>([
    ['nw', box(110, 120, 190, 80)],
    ['n', box(100, 120, 200, 80)],
    ['ne', box(100, 120, 210, 80)],
    ['e', box(100, 100, 210, 100)],
    ['se', box(100, 100, 210, 120)],
    ['s', box(100, 100, 200, 120)],
    ['sw', box(110, 100, 190, 120)],
    ['w', box(110, 100, 190, 100)],
  ])('is resized by its %s handle, the sides across from it staying', (handle, expected) => {
    expect(resized(crop, handle, 10, 20, picture, 'free')).toEqual(expected);
  });

  it.each<[Handle, Box]>([
    ['se', box(100, 100, 120, 120)],
    ['nw', box(80, 80, 120, 120)],
    ['e', box(100, 100, 110, 110)],
    ['n', box(100, 80, 120, 120)],
  ])('stays a square by its %s handle', (handle, expected) => {
    const square = box(100, 100, 100, 100);
    const sign = handle === 'nw' || handle === 'n' ? -1 : 1;
    expect(resized(square, handle, sign * 10, sign * 20, picture, 'square')).toEqual(expected);
  });

  it.each<CropShape>(['free', 'square'])(
    'never leaves the picture, turns inside out or stops being %s, however far a handle is pulled',
    (shape) => {
      const from = shape === 'square' ? box(100, 100, 100, 100) : crop;
      for (const handle of HANDLES) {
        for (const [dx, dy] of [
          [999, 999],
          [-999, -999],
          [999, -999],
          [-999, 999],
        ]) {
          const now = resized(from, handle, dx, dy, picture, shape);
          expect(now.x).toBeGreaterThanOrEqual(0);
          expect(now.y).toBeGreaterThanOrEqual(0);
          expect(now.x + now.width).toBeLessThanOrEqual(400);
          expect(now.y + now.height).toBeLessThanOrEqual(300);
          expect(Math.min(now.width, now.height)).toBeGreaterThanOrEqual(16);
          if (shape === 'square') {
            expect(now.width).toBe(now.height);
          }
        }
      }
    },
  );

  it('takes typed numbers as far as the picture goes', () => {
    expect(withNumber(crop, 'x', 50, picture, 'free')).toEqual(box(50, 100, 200, 100));
    expect(withNumber(crop, 'y', 999, picture, 'free')).toEqual(box(100, 200, 200, 100));
    expect(withNumber(crop, 'width', 999, picture, 'free')).toEqual(box(100, 100, 300, 100));
    expect(withNumber(crop, 'height', -5, picture, 'free')).toEqual(box(100, 100, 200, 1));
    expect(withNumber(crop, 'width', 999, picture, 'square')).toEqual(box(100, 100, 200, 200));
  });

  it('is saved at a share of its size, a pixel at least', () => {
    expect(scaledSize(crop, 0.25)).toEqual({ width: 50, height: 25 });
    expect(scaledSize({ width: 4000, height: 1 }, 0.25)).toEqual({ width: 1000, height: 1 });
  });
});
