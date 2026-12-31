import {
  Hex,
  HEX_RADIUS,
  HEX_WIDTH,
  hexAt,
  hexCenter,
  hexCorners,
  HexPoint,
  HexShape,
} from '../core/hexes';
import type { Point } from '../core/point';
import type { LandGrid } from './land-grid';

/** Where in a hex a site is: 0 for the middle, else one more than the number of its corner in hexCorners. */
export interface SiteSpot {
  readonly hex: number;
  readonly place: number;
}

/** A sign at a corner is drawn a little inside its own hex: this much of the way from the middle. */
const INWARD = 0.72;
/** Within this much of the way to a corner a site is put in the middle. */
const MIDDLE_REACH = 0.5;
/** Hexes narrower than this on the screen, in pixels, have no corners to aim at: a site goes in the middle. */
const AIMABLE = 40;

/** Where a site's sign stands on the board. */
export function placePoint(shape: HexShape, hex: Hex, place: number): HexPoint {
  const middle = hexCenter(shape, hex);
  const corner = hexCorners(shape, hex)[place - 1];
  return corner
    ? {
        x: middle.x + (corner.x - middle.x) * INWARD,
        y: middle.y + (corner.y - middle.y) * INWARD,
      }
    : middle;
}

/**
 * Where a site goes when the GM points at {@code point}, with the map shown at {@code scale}: in the middle of the hex
 * there, or at the corner of it that is nearest, whatever is in the hexes beside it. Null off the map.
 */
export function spotAt(grid: LandGrid, point: Point, scale: number): SiteSpot | null {
  const { shape } = grid;
  const hex = grid.index(hexAt(shape, point.x, point.y));
  if (hex < 0) {
    return null;
  }
  const middle = hexCenter(shape, grid.hex(hex));
  if (HEX_WIDTH * scale < AIMABLE || away(point, middle) < MIDDLE_REACH * HEX_RADIUS) {
    return { hex, place: 0 };
  }
  const distances = hexCorners(shape, grid.hex(hex)).map((corner) => away(point, corner));
  return { hex, place: 1 + distances.indexOf(Math.min(...distances)) };
}

function away(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
