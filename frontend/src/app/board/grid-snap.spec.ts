import { describe, expect, it } from 'vitest';
import {
  HEX_RADIUS,
  hexAt,
  hexCentre,
  hexCorners,
  hexNeighbours,
  hexSideMiddles,
} from '../core/hexes';
import type { GridShape } from '../core/models';
import { turnedAround } from './geometry';
import { gridSnap } from './grid-snap';

/** Whether a point is within {@code tolerance} pixels of a corner of the hex it is in or of one next to it. */
function onCorner(shape: GridShape, p: { x: number; y: number }, tolerance = 1e-6): boolean {
  const hex = hexAt(shape, p.x, p.y);
  return [hex, ...hexNeighbours(hex)].some((h) =>
    hexCorners(shape, h).some((c) => Math.hypot(c.x - p.x, c.y - p.y) < tolerance),
  );
}

describe('gridSnap', () => {
  it('keeps to half squares on a square grid, a quarter turn with Shift', () => {
    const snap = gridSnap('SQUARES');
    expect(snap.point(50, 20)).toEqual({ x: 35, y: 35 });
    expect(snap.shift(50, -20)).toEqual({ dx: 35, dy: -35 });
    expect(snap.pivot(80, 100)).toEqual({ x: 70, y: 105 });
    expect(snap.bigTurn).toBe(90);
    expect(snap.step).toBe(35);
    expect(gridSnap(undefined)).toBe(snap);
  });

  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'on %s hexes puts points on the corners and side middles of the hex they are in',
    (shape) => {
      const snap = gridSnap(shape);
      const corner = hexCorners(shape, { q: 3, r: 2 })[1];
      expect(snap.point(corner.x + 3, corner.y - 2)).toEqual(corner);
      const middle = hexSideMiddles(shape, { q: 3, r: 2 })[4];
      expect(snap.point(middle.x - 2, middle.y + 1)).toEqual(middle);
      expect(snap.bigTurn).toBe(60);
      expect(snap.step).toBeCloseTo(HEX_RADIUS / 2);
    },
  );

  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'on %s hexes moves by whole hex steps, which keep corners on corners',
    (shape) => {
      const snap = gridSnap(shape);
      const zero = hexCentre(shape, { q: 0, r: 0 });
      const next = hexCentre(shape, { q: 1, r: 0 });
      const near = snap.shift(next.x - zero.x + 9, next.y - zero.y - 7);
      expect(near.dx).toBeCloseTo(next.x - zero.x);
      expect(near.dy).toBeCloseTo(next.y - zero.y);
      const { dx, dy } = snap.shift(213, 158);
      for (const corner of hexCorners(shape, { q: 4, r: 4 })) {
        expect(onCorner(shape, { x: corner.x + dx, y: corner.y + dy })).toBe(true);
      }
    },
  );

  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'on %s hexes turns a sixth round the middle of a hex, which keeps walls on corners',
    (shape) => {
      const snap = gridSnap(shape);
      const corners = hexCorners(shape, { q: 5, r: 3 });
      const walls = [
        { id: 'a', x1: corners[0].x, y1: corners[0].y, x2: corners[1].x, y2: corners[1].y },
        { id: 'b', x1: corners[1].x, y1: corners[1].y, x2: corners[2].x, y2: corners[2].y },
      ];
      expect(snap.pivot(corners[1].x + 5, corners[1].y)).toEqual(
        hexCentre(shape, hexAt(shape, corners[1].x + 5, corners[1].y)),
      );
      for (const wall of turnedAround(walls, snap.bigTurn, 35, snap.pivot)) {
        // Kept to two decimals, as the server keeps them.
        expect(onCorner(shape, { x: wall.x1, y: wall.y1 }, 0.01)).toBe(true);
        expect(onCorner(shape, { x: wall.x2, y: wall.y2 }, 0.01)).toBe(true);
      }
    },
  );
});
