import { describe, expect, it } from 'vitest';
import { foliage, FoliageKind, sampleFoliage } from './foliage';

const KINDS: FoliageKind[] = ['leafy', 'pine', 'bush'];
const C = 100;
const R = 80;
const CLUMPS = [
  { x: 90, y: 100, r: 50 },
  { x: 120, y: 90, r: 40 },
];

describe('foliage', () => {
  it.each(KINDS)(
    '%s covers the middle, leaves the ground bare beyond the crown, and is the same for the same seed',
    (kind) => {
      const middle = sampleFoliage(kind, C, C, C, R, 3, CLUMPS);
      expect(middle.cover).toBeGreaterThan(0.9);
      expect(middle.height).toBeGreaterThan(0.3);
      for (const [x, y] of [
        [0, 0],
        [199, 0],
        [0, 199],
        [199, 199],
        [C + R * 1.3, C],
      ]) {
        expect(sampleFoliage(kind, x, y, C, R, 3, CLUMPS).cover).toBe(0);
      }
      expect(sampleFoliage(kind, 70, 120, C, R, 3, CLUMPS)).toEqual(
        sampleFoliage(kind, 70, 120, C, R, 3, CLUMPS),
      );
    },
  );

  it.each(KINDS)(
    '%s is higher in the middle than near its edge, and its edge differs between seeds',
    (kind) => {
      const heights = (seed: number) =>
        Array.from({ length: 30 }, (_, i) =>
          sampleFoliage(kind, C + (R * 0.85 * i) / 29, C, C, R, seed, CLUMPS),
        );
      const along = heights(3);
      expect(along[0].height).toBeGreaterThan(along[22].height);
      // Where the crown ends along a line out from the middle is not the same for every tree.
      const ends = [1, 2, 3, 4, 5, 6].map((seed) =>
        Array.from(
          { length: 60 },
          (_, i) => sampleFoliage(kind, C, C - (R * 1.2 * i) / 59, C, R, seed, CLUMPS).cover > 0,
        ).lastIndexOf(true),
      );
      expect(new Set(ends).size).toBeGreaterThan(1);
    },
  );

  it('cannot be made where there is no offscreen canvas, so the tree is drawn as shapes', () => {
    expect(
      foliage(
        'leafy',
        200,
        80,
        { dark: '#000000', base: '#336633', light: '#99cc66', accent: null },
        1,
      ),
    ).toBeNull();
  });
});
