import type { GridShape } from './models';
import type { Point } from './point';

/**
 * The hexes of a hex map, as the server's Hexes has them: 70 board pixels across their flat sides (as wide as a
 * square), laid out from the board's (0, 0) with the first hex's top and left edges on it, named by axial coordinates
 * (q along a row, r down the rows). Worked out for hexes with a corner at the top; those with a flat side at the top are
 * the same mirrored along the diagonal (x and y swap). Every formula is the server's, in the same order, so both reach
 * the same bits: where a token lands, its footprint and the corner it goes on agree.
 */

/** Across a hex, from flat side to flat side, in board pixels. */
export const HEX_WIDTH = 70;
/** From a hex's middle to a corner. */
export const HEX_RADIUS = HEX_WIDTH / Math.sqrt(3);
/** From one row of pointy-top hexes to the next (between columns, for flat-top ones). */
export const HEX_ROW = 1.5 * HEX_RADIUS;

/** How much shorter than its circle's radius a hex's middle must be from a token's center to be under it. */
const FOOTPRINT_SLACK = 0.5;

/** A hex, by its axial coordinates. */
export interface Hex {
  readonly q: number;
  readonly r: number;
}

/** A point on the board, in board pixels, that is not to be changed. */
export type HexPoint = Readonly<Point>;

/** A grid of hexes: with a flat side at the top, or a corner. */
export type HexShape = Exclude<GridShape, 'SQUARES'>;

/** Whether a map's grid is made of hexes. */
export function isHexes(shape: GridShape | null | undefined): shape is HexShape {
  return shape === 'HEX_FLAT' || shape === 'HEX_POINTY';
}

/** How many steps from hex to hex it takes to get from {@code a} to {@code b}. */
export function hexSteps(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** The six hexes around one. */
export function hexNeighbors(hex: Hex): Hex[] {
  const { q, r } = hex;
  return [
    { q: q + 1, r },
    { q: q - 1, r },
    { q, r: r + 1 },
    { q, r: r - 1 },
    { q: q + 1, r: r - 1 },
    { q: q - 1, r: r + 1 },
  ];
}

/** The hex the point (x, y) lies in. */
export function hexAt(shape: GridShape, x: number, y: number): Hex {
  const flat = shape === 'HEX_FLAT';
  const px = flat ? y : x;
  const py = flat ? x : y;
  const r = (py - HEX_RADIUS) / HEX_ROW;
  const q = (px - HEX_WIDTH / 2) / HEX_WIDTH - r / 2;
  return round(q, r);
}

/** The middle of a hex. */
export function hexCenter(shape: GridShape, hex: Hex): HexPoint {
  return pointy(
    shape,
    HEX_WIDTH / 2 + HEX_WIDTH * (hex.q + hex.r / 2),
    HEX_RADIUS + HEX_ROW * hex.r,
  );
}

/**
 * The six corners of a hex, each on the corners' lattice so a corner shared by three hexes is the same point from
 * each of them.
 */
export function hexCorners(shape: GridShape, hex: Hex): HexPoint[] {
  return around(
    shape,
    hex,
    [
      [0, -HEX_RADIUS],
      [HEX_WIDTH / 2, -HEX_RADIUS / 2],
      [HEX_WIDTH / 2, HEX_RADIUS / 2],
      [0, HEX_RADIUS],
      [-HEX_WIDTH / 2, HEX_RADIUS / 2],
      [-HEX_WIDTH / 2, -HEX_RADIUS / 2],
    ],
    HEX_WIDTH / 2,
    HEX_RADIUS / 2,
  );
}

/** The middles of a hex's six sides, halfway to the hexes around it, on their lattice like the corners. */
export function hexSideMiddles(shape: GridShape, hex: Hex): HexPoint[] {
  return around(
    shape,
    hex,
    [
      [HEX_WIDTH / 2, 0],
      [HEX_WIDTH / 4, HEX_ROW / 2],
      [-HEX_WIDTH / 4, HEX_ROW / 2],
      [-HEX_WIDTH / 2, 0],
      [-HEX_WIDTH / 4, -HEX_ROW / 2],
      [HEX_WIDTH / 4, -HEX_ROW / 2],
    ],
    HEX_WIDTH / 4,
    HEX_RADIUS / 4,
  );
}

/**
 * The corner or side middle of a hex nearest (x, y), where walls and floors' corners go on a hex map: of the hex the
 * point lies in, which has the nearest of them on its edge. Of as near ones, the first corner, then the first middle.
 */
export function hexSnapPoint(shape: GridShape, x: number, y: number): HexPoint {
  const hex = hexAt(shape, x, y);
  let best: HexPoint | null = null;
  let bestSquared = Infinity;
  for (const point of [...hexCorners(shape, hex), ...hexSideMiddles(shape, hex)]) {
    const squared = squaredTo(point, x, y);
    if (squared < bestSquared) {
      best = point;
      bestSquared = squared;
    }
  }
  return best!;
}

/** The point of a hex map's grid nearest (x, y): the middle, a corner or a side's middle of the hex it is in. */
export function nearestHexPoint(shape: GridShape, x: number, y: number): HexPoint {
  const middle = hexCenter(shape, hexAt(shape, x, y));
  const edge = hexSnapPoint(shape, x, y);
  return squaredTo(edge, x, y) < squaredTo(middle, x, y) ? edge : middle;
}

/**
 * A move of (dx, dy) on a hex map put on the nearest whole number of hex steps, so what is on the hexes' corners and
 * side middles stays on them.
 */
export function hexShift(shape: GridShape, dx: number, dy: number): HexPoint {
  const origin = hexCenter(shape, { q: 0, r: 0 });
  const to = hexCenter(shape, hexAt(shape, origin.x + dx, origin.y + dy));
  return { x: to.x - origin.x + 0, y: to.y - origin.y + 0 };
}

/**
 * The corner nearest (x, y): one of the corners of the hex it lies in, the first in {@link hexCorners}'s order when
 * several are as near (compared by squared distances, as the server does).
 */
export function nearestHexCorner(shape: GridShape, x: number, y: number): HexPoint {
  let nearest: HexPoint | null = null;
  let best = Number.POSITIVE_INFINITY;
  for (const corner of hexCorners(shape, hexAt(shape, x, y))) {
    const squared = squaredTo(corner, x, y);
    if (squared < best) {
      best = squared;
      nearest = corner;
    }
  }
  return nearest!;
}

/** How many hexes across a token of this size is: a ½ token takes one hex. */
function across(size: number): number {
  return Math.trunc(Math.max(1, size));
}

/**
 * Where a token of {@code size} put down at (x, y) goes on whole hexes: one an odd number across (or ½) in the middle
 * of the hex the point lies in, one an even number across on the nearest corner, where three hexes meet.
 */
export function hexSpot(shape: GridShape, x: number, y: number, size: number): HexPoint {
  if (across(size) % 2 === 0) {
    return nearestHexCorner(shape, x, y);
  }
  return hexCenter(shape, hexAt(shape, x, y));
}

/**
 * The hexes a token of {@code size} at (x, y) takes: those of where it would land ({@link hexSpot}) whose middle lies
 * inside its circle. ½ and 1 take one hex, 2 takes 3, 3 takes 7 and 4 takes 12.
 */
export function hexFootprint(shape: GridShape, x: number, y: number, size: number): Hex[] {
  const spot = hexSpot(shape, x, y, size);
  const n = across(size);
  if (n === 1) {
    return [hexAt(shape, spot.x, spot.y)];
  }
  const reach = (n * HEX_WIDTH) / 2 - FOOTPRINT_SLACK;
  return hexesWithin(hexAt(shape, spot.x, spot.y), n).filter(
    (hex) => squaredTo(hexCenter(shape, hex), spot.x, spot.y) < reach * reach,
  );
}

/** The hexes at most {@code steps} steps from {@code middle}, it included. */
export function hexesWithin(middle: Hex, steps: number): Hex[] {
  const hexes: Hex[] = [];
  for (let dq = -steps; dq <= steps; dq++) {
    for (let dr = Math.max(-steps, -dq - steps); dr <= Math.min(steps, -dq + steps); dr++) {
      hexes.push({ q: middle.q + dq, r: middle.r + dr });
    }
  }
  return hexes;
}

/** Points at offsets from a hex's middle, worked out for pointy-top hexes and put on the lattice of across by down. */
function around(
  shape: GridShape,
  hex: Hex,
  offsets: readonly (readonly [number, number])[],
  acrossStep: number,
  downStep: number,
): HexPoint[] {
  const x = HEX_WIDTH / 2 + HEX_WIDTH * (hex.q + hex.r / 2);
  const y = HEX_RADIUS + HEX_ROW * hex.r;
  return offsets.map(([ox, oy]) =>
    pointy(
      shape,
      Math.round((x + ox) / acrossStep) * acrossStep,
      Math.round((y + oy) / downStep) * downStep,
    ),
  );
}

/** A point worked out for pointy-top hexes, mirrored for flat-top ones. */
function pointy(shape: GridShape, x: number, y: number): HexPoint {
  return shape === 'HEX_FLAT' ? { x: y, y: x } : { x, y };
}

/** The squared distance from {@code point} to (x, y). */
function squaredTo(point: HexPoint, x: number, y: number): number {
  const dx = point.x - x;
  const dy = point.y - y;
  return dx * dx + dy * dy;
}

/**
 * The hexes whose middles lie in a rectangle (its edges counting as in), row by row from the top (for flat-top hexes,
 * column by column from the left), in board pixels.
 */
export function hexesIn(
  shape: GridShape,
  rect: { x: number; y: number; width: number; height: number },
): Hex[] {
  // Worked out for pointy-top hexes; flat-top ones are the same mirrored along the diagonal.
  const flat = shape === 'HEX_FLAT';
  const left = flat ? rect.y : rect.x;
  const top = flat ? rect.x : rect.y;
  const right = left + (flat ? rect.height : rect.width);
  const bottom = top + (flat ? rect.width : rect.height);
  const hexes: Hex[] = [];
  for (
    let r = Math.ceil((top - HEX_RADIUS) / HEX_ROW - 1e-9);
    r <= Math.floor((bottom - HEX_RADIUS) / HEX_ROW + 1e-9);
    r++
  ) {
    const first = Math.ceil((left - HEX_WIDTH / 2) / HEX_WIDTH - r / 2 - 1e-9);
    const last = Math.floor((right - HEX_WIDTH / 2) / HEX_WIDTH - r / 2 + 1e-9);
    for (let q = first; q <= last; q++) {
      hexes.push({ q, r });
    }
  }
  return hexes;
}

/** Which way along the board: across (x) or down (y). */
export type BoardAxis = 'across' | 'down';

/**
 * How far apart the middles of a map's squares or hexes are along an axis: a square's width, or for hexes a hex's
 * width one way and a row's height the other.
 */
export function gridPitch(shape: GridShape | null | undefined, axis: BoardAxis): number {
  if (!isHexes(shape)) {
    return HEX_WIDTH;
  }
  return (shape === 'HEX_POINTY') === (axis === 'across') ? HEX_WIDTH : HEX_ROW;
}

/** How many hexes of a hex map a board {@code pixels} long along {@code axis} shows, one cut off counting. */
export function hexCount(shape: GridShape, pixels: number, axis: BoardAxis): number {
  return Math.ceil(pixels / gridPitch(shape, axis) - 1e-9);
}

/** The fewest whole squares a board needs along {@code axis} to show {@code hexes} hexes (see {@link hexCount}). */
export function squaresForHexes(shape: GridShape, hexes: number, axis: BoardAxis): number {
  return Math.max(1, Math.floor(((hexes - 1) * gridPitch(shape, axis)) / HEX_WIDTH + 1e-9) + 1);
}

/** The hex fractional axial coordinates lie in, the one whose middle is nearest (rounded as cube coordinates). */
function round(q: number, r: number): Hex {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q);
  const dr = Math.abs(rr - r);
  const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  }
  // + 0 turns a rounded -0 into 0, as the server's whole numbers are.
  return { q: rq + 0, r: rr + 0 };
}
