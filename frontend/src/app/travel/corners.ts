import { hexAt, hexCorners, hexesWithin, HexPoint } from '../core/hexes';
import type { Point } from '../core/point';
import { LandGrid, SIDES } from './land-grid';

/** A side that ends in a corner, by the two hexes it lies between, with the corner at its other end. */
export interface SideAt {
  readonly hex: number;
  readonly next: number;
  readonly end: HexPoint;
}

/** Whether two points are the same corner. */
export function sameCorner(a: Point, b: Point): boolean {
  return distance(a, b) < 1;
}

/** How far it is from one point to another. */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The corner of the hexes nearest to a point on the map. */
export function cornerNear(grid: LandGrid, at: Point): HexPoint {
  return hexCorners(grid.shape, hexAt(grid.shape, at.x, at.y)).sort(
    (a, b) => distance(at, a) - distance(at, b),
  )[0];
}

/** The number a hex on the map gives to a corner, or -1 when it is none of its corners. */
export function cornerOf(grid: LandGrid, hex: number, corner: Point): number {
  return hexCorners(grid.shape, grid.hex(hex)).findIndex((point) => sameCorner(point, corner));
}

/** The hexes on the map that meet in a corner. */
export function hexesAt(grid: LandGrid, corner: Point): number[] {
  return hexesWithin(hexAt(grid.shape, corner.x, corner.y), 1)
    .map((hex) => grid.index(hex))
    .filter((hex) => hex >= 0 && cornerOf(grid, hex, corner) >= 0);
}

/** The sides that meet in a corner. */
export function sidesAt(grid: LandGrid, corner: Point): SideAt[] {
  const around = hexesAt(grid, corner);
  return around.flatMap((hex, i) =>
    around.slice(i + 1).map((next) => {
      const [a, b] = sideEnds(grid, hex, grid.sideTo(hex, next));
      return { hex, next, end: sameCorner(a, corner) ? b : a };
    }),
  );
}

/** The two corners a side of a hex runs between, the first one first. */
export function sideEnds(grid: LandGrid, hex: number, side: number): [HexPoint, HexPoint] {
  const corners = hexCorners(grid.shape, grid.hex(hex));
  return [corners[(side + 1) % SIDES], corners[(side + 2) % SIDES]];
}
