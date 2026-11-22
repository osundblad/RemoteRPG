import { describe, expect, it } from 'vitest';
import { voronoi } from './voronoi';

/** Points scattered over a few cells, the same every run. */
const POINTS = Array.from({ length: 400 }, (_, i) => ({
  x: ((i * 0.6180339887) % 1) * 12 - 6,
  y: ((i * 0.4142135623) % 1) * 12 - 6,
}));

describe('voronoi', () => {
  it('on a grid (no randomness) measures the distance to the nearest corner and to the lines halfway between', () => {
    for (const { x, y } of POINTS) {
      const v = voronoi(x, y, 7, 0);
      const ox = x - Math.round(x);
      const oy = y - Math.round(y);
      expect(v.centre).toBeCloseTo(Math.hypot(ox, oy), 9);
      expect(v.border).toBeCloseTo(Math.min(0.5 - Math.abs(ox), 0.5 - Math.abs(oy)), 9);
    }
  });

  it('measures the border exactly: it changes no faster than the point moves, and is nought where cells meet', () => {
    for (const { x, y } of POINTS) {
      const v = voronoi(x, y, 3);
      expect(v.border).toBeGreaterThanOrEqual(-1e-9);
      expect(v.centre).toBeGreaterThanOrEqual(0);
      const step = 0.01;
      const next = voronoi(x + step, y, 3);
      expect(Math.abs(next.border - v.border)).toBeLessThanOrEqual(step + 1e-9);
      // Moving less than its distance to the border keeps the point in its cell.
      if (v.border > step * 1.5) {
        expect(next.cell).toBe(v.cell);
      }
    }
    // Along a line across many cells, the cell changes only where the border comes down to nought.
    let last = voronoi(-6, 0.3, 3);
    for (let x = -6; x < 6; x += 0.002) {
      const v = voronoi(x, 0.3, 3);
      if (v.cell !== last.cell) {
        expect(Math.min(v.border, last.border)).toBeLessThan(0.01);
      }
      last = v;
    }
  });

  it('places its points by the seed, the same each time', () => {
    const cells = (seed: number) => POINTS.map(({ x, y }) => voronoi(x, y, seed).cell);
    expect(cells(5)).toEqual(cells(5));
    expect(cells(5)).not.toEqual(cells(6));
    // Every cell its own number.
    expect(new Set(cells(5)).size).toBeGreaterThan(50);
  });
});
