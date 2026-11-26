import { describe, expect, it } from 'vitest';
import { clamp01, mix3, smoothstep } from './math';

describe('the math the generators draw with', () => {
  it('keeps a number from 0 to 1', () => {
    expect([-2, 0, 0.25, 1, 3].map(clamp01)).toEqual([0, 0, 0.25, 1, 1]);
    expect(clamp01(Number.NaN)).toBeNaN();
  });

  it('steps smoothly between two edges, flat beyond them', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(2, 4, 3)).toBe(0.5);
    expect(smoothstep(0, 1, 0.25)).toBeCloseTo(0.15625, 12);
    // From the top edge down as well.
    expect(smoothstep(1, 0, 0.25)).toBeCloseTo(0.84375, 12);
  });

  it('mixes three numbers at a time', () => {
    expect(mix3([0, 10, 100], [10, 20, 200], 0.5)).toEqual([5, 15, 150]);
    expect(mix3([1, 2, 3], [4, 5, 6], 0)).toEqual([1, 2, 3]);
    expect(mix3([1, 2, 3], [4, 5, 6], 1)).toEqual([4, 5, 6]);
  });
});
