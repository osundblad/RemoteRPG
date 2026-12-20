import { describe, expect, it } from 'vitest';
import { clamp } from './clamp';

describe('clamp', () => {
  it.each([
    [5, 0, 10, 5],
    [-3, 0, 10, 0],
    [12, 0, 10, 10],
    [0, 0, 10, 0],
    [10, 0, 10, 10],
    [0.25, -1, 1, 0.25],
    [-7, -5, -2, -5],
  ])('keeps %d from %d to %d as %d', (value, min, max, kept) => {
    expect(clamp(value, min, max)).toBe(kept);
  });

  it('gives min when the range is empty, as Math.max(min, Math.min(max, value)) does', () => {
    expect(clamp(5, 10, 0)).toBe(10);
  });
});
