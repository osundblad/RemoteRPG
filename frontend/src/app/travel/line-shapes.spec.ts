import { describe, expect, it } from 'vitest';
import { lineShapes } from './line-shapes';
import type { Piece } from './road-lines';

const line = (x0: number, y0: number, x1: number, y1: number): Piece => [
  { x: x0, y: y0 },
  { x: x1, y: y1 },
];

/** The area of all the triangles, which those of a shape without overlaps cover once. */
function area({ positions, indices }: ReturnType<typeof lineShapes>): number {
  let sum = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [...indices.slice(i, i + 3)].map((at) => ({
      x: positions[2 * at],
      y: positions[2 * at + 1],
    }));
    sum += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
  }
  return sum;
}

describe('lineShapes', () => {
  it('makes a line a rectangle as wide as asked, whatever way it runs', () => {
    for (const one of [line(0, 0, 10, 0), line(5, 5, 5, -5), line(0, 0, 6, 8)]) {
      const shapes = lineShapes([one], 4, false);
      expect(shapes.positions).toHaveLength(2 * 4);
      expect(shapes.indices).toHaveLength(3 * 2);
      expect(area(shapes)).toBeCloseTo(40, 3);
    }
    const { positions } = lineShapes([line(0, 0, 10, 0)], 4, false);
    expect([...positions].filter((_, i) => i % 2).map(Math.abs)).toEqual([2, 2, 2, 2]);
  });

  it('rounds the ends off by a dot each, one where lines meet', () => {
    const one = lineShapes([line(0, 0, 10, 0)], 4, true);
    const dot = (area(one) - 40) / 2;
    expect(dot).toBeGreaterThan(0.9 * Math.PI * 4);
    expect(dot).toBeLessThan(Math.PI * 4);
    // Three lines from one point, which each has worked out a little differently.
    const star = [line(0, 0, 10, 0), line(1e-9, 0, 0, 10), line(-10, 0, 0, -1e-9)];
    expect(area(lineShapes(star, 4, true))).toBeCloseTo(3 * 40 + 4 * dot, 2);
  });

  it('draws nothing of no lines, and a dot of one without length', () => {
    expect(lineShapes([], 4, true).indices).toHaveLength(0);
    const { positions } = lineShapes([line(3, 3, 3, 3)], 4, true);
    expect([...positions].every(Number.isFinite)).toBe(true);
  });
});
