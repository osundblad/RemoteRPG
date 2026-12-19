import { describe, expect, it } from 'vitest';
import { contains, containsPoint, overlaps, Rect } from './rect';

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

describe('overlaps', () => {
  const a = rect(0, 0, 70, 70);

  it.each([
    ['the same square', rect(0, 0, 70, 70)],
    ['one reaching in from the right', rect(60, 10, 70, 70)],
    ['one reaching in from above', rect(10, -60, 20, 70)],
    ['one lying inside', rect(20, 20, 10, 10)],
    ['one lying around it', rect(-10, -10, 100, 100)],
  ])('is true for %s', (_, b) => {
    expect(overlaps(a, b)).toBe(true);
    expect(overlaps(b, a)).toBe(true);
  });

  it.each([
    ['the square to the right, sharing an edge', rect(70, 0, 70, 70)],
    ['the square below, sharing an edge', rect(0, 70, 70, 70)],
    ['the square diagonally, sharing a corner', rect(70, 70, 70, 70)],
    ['one reaching in less than half a pixel, as rounding does', rect(69.6, 0, 70, 70)],
    ['one far away', rect(500, 500, 10, 10)],
  ])('is false for %s', (_, b) => {
    expect(overlaps(a, b)).toBe(false);
    expect(overlaps(b, a)).toBe(false);
  });
});

describe('contains', () => {
  const outer = rect(100, 100, 300, 200);

  it.each([
    ['one inside', rect(150, 150, 70, 70)],
    ['itself', rect(100, 100, 300, 200)],
    ['one on its corner', rect(330, 230, 70, 70)],
  ])('holds %s', (_, inner) => {
    expect(contains(outer, inner)).toBe(true);
  });

  it.each([
    ['one past its left edge', rect(99, 150, 70, 70)],
    ['one past its top edge', rect(150, 99, 70, 70)],
    ['one past its right edge', rect(331, 150, 70, 70)],
    ['one past its bottom edge', rect(150, 231, 70, 70)],
    ['one around it', rect(0, 0, 1000, 1000)],
  ])('does not hold %s', (_, inner) => {
    expect(contains(outer, inner)).toBe(false);
  });
});

describe('containsPoint', () => {
  const r = rect(-70, 0, 140, 70);

  it.each([
    [0, 35],
    [-70, 0],
    [70, 70],
  ])('holds (%d, %d), edges included', (x, y) => {
    expect(containsPoint(r, { x, y })).toBe(true);
  });

  it.each([
    [-71, 35],
    [71, 35],
    [0, -1],
    [0, 71],
  ])('does not hold (%d, %d)', (x, y) => {
    expect(containsPoint(r, { x, y })).toBe(false);
  });
});
