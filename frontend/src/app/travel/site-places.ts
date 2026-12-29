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
import type { TravelSite } from '../core/models';
import type { Point } from '../core/point';
import type { LandGrid } from './land-grid';
import { isOpenWater, isWater } from './land-kinds';
import type { LandAt } from './roads';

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
 * there, or at the corner nearest that none of the {@code others} has. A corner of open water that is one of land too
 * is taken on land, as a harbor is, unless that hex has a site already. Null off the map.
 */
export function spotAt(
  grid: LandGrid,
  at: LandAt,
  others: readonly TravelSite[],
  point: Point,
  scale: number,
): SiteSpot | null {
  const { shape } = grid;
  const hex = grid.index(hexAt(shape, point.x, point.y));
  if (hex < 0) {
    return null;
  }
  const middle = hexCenter(shape, grid.hex(hex));
  if (HEX_WIDTH * scale < AIMABLE || away(point, middle) < MIDDLE_REACH * HEX_RADIUS) {
    return { hex, place: 0 };
  }
  const taken = others
    .filter((site) => site.place > 0)
    .map((site) => hexCorners(shape, grid.hex(site.hex))[site.place - 1]);
  const [nearest] = hexCorners(shape, grid.hex(hex))
    .map((corner, i) => ({ corner, place: i + 1 }))
    .filter(({ corner }) => !taken.some((other) => away(corner, other) < 1))
    .sort((a, b) => away(point, a.corner) - away(point, b.corner));
  if (!nearest) {
    return { hex, place: 0 };
  }
  if (isOpenWater(at(hex).terrain)) {
    const [ashore] = grid
      .around(hex, 1)
      .filter((near) => !isWater(at(near).terrain) && !others.some((site) => site.hex === near))
      .map((near) => ({ hex: near, place: cornerNumber(grid, near, nearest.corner) }))
      .filter(({ place }) => place > 0)
      .sort((a, b) => toMiddle(grid, a.hex, point) - toMiddle(grid, b.hex, point));
    if (ashore) {
      return ashore;
    }
  }
  return { hex, place: nearest.place };
}

/** Which corner of a hex the point is, as a place; 0 for none. */
function cornerNumber(grid: LandGrid, hex: number, point: Point): number {
  return 1 + hexCorners(grid.shape, grid.hex(hex)).findIndex((corner) => away(corner, point) < 1);
}

function toMiddle(grid: LandGrid, hex: number, point: Point): number {
  return away(point, hexCenter(grid.shape, grid.hex(hex)));
}

function away(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
