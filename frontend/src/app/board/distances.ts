import {
  HEX_ROW,
  HEX_WIDTH,
  hexAt,
  hexCenter,
  hexFootprint,
  HexShape,
  isHexes,
} from '../core/hexes';
import { DEFAULT_DISTANCES, Diagonals, Distances, SquareScale } from '../core/models/distances';
import type { GridShape } from '../core/models/session';
import type { TravelMap } from '../core/models/travel';
import type { Point } from '../core/point';
import { footprintSquares } from '../core/token-size';

/** A point on the board, in board pixels. */
export type BoardPoint = Point;

/** What a measure's plate says: the length in the game's unit, and how many squares that is beside it. */
export interface DistanceLabel {
  /** "10.5 m"; with no unit, the squares: "7 squares". */
  length: string;
  /** "7 squares", or null when {@link length} already says it (no unit). */
  squares: string | null;
}

/**
 * How many squares a step of {@code dx} by {@code dy} squares is, as the campaign counts diagonals: each diagonal step
 * as one (the longer side), alternately one and two (1, 2, 1...: half the diagonal steps, rounded down, count twice),
 * or as far as it really is. A {@code rise} up or down (in squares) counts as a third direction: the count on the
 * ground, then that and the rise counted the same way, as one more step. So under "each counts 1" it is the longest of
 * the three and under "true distance" the straight distance; under "alternate" it is near (the help says so).
 */
export function squaresBetween(dx: number, dy: number, diagonals: Diagonals, rise = 0): number {
  const ground = flatSquares(dx, dy, diagonals);
  return rise ? flatSquares(ground, rise, diagonals) : ground;
}

/** How many squares a step of {@code dx} by {@code dy} squares is on the ground: see {@link squaresBetween}. */
function flatSquares(dx: number, dy: number, diagonals: Diagonals): number {
  const across = Math.abs(dx);
  const down = Math.abs(dy);
  switch (diagonals) {
    case 'TRUE_DISTANCE':
      return Math.hypot(across, down);
    case 'ALTERNATE': {
      // Rounded first, so a step measured freely that is a whole diagonal but for the pixels counts as one.
      const diagonal = Math.round(Math.min(across, down) * 100) / 100;
      return Math.max(across, down) + Math.floor(diagonal / 2);
    }
    default:
      return Math.max(across, down);
  }
}

/**
 * How many squares lie between two points on the board ({@code square} pixels a square), as diagonals count; with the
 * second {@code rise} squares higher (lower when negative) than the first. On hexes, how many hexes: there are no
 * diagonal steps, so the rule counts only the rise (see {@link squaresBetween}).
 */
export function measureSquares(
  from: BoardPoint,
  to: BoardPoint,
  diagonals: Diagonals,
  square: number,
  rise = 0,
  shape: GridShape = 'SQUARES',
): number {
  if (isHexes(shape)) {
    const ground = hexDistance(shape, from, to);
    return rise ? flatSquares(ground, rise, diagonals) : ground;
  }
  return squaresBetween((to.x - from.x) / square, (to.y - from.y) / square, diagonals, rise);
}

/**
 * How many hexes apart two points are: between the middles of two hexes, the steps from one to the other; between
 * other points as much more or less as they are off those middles (the distance hexes measure, the largest of the
 * three axes' differences), so it grows evenly as a free end moves.
 */
export function hexDistance(shape: GridShape, from: BoardPoint, to: BoardPoint): number {
  // Worked out for pointy-top hexes; flat-top ones are the same mirrored along the diagonal.
  const flat = shape === 'HEX_FLAT';
  const dx = flat ? to.y - from.y : to.x - from.x;
  const dy = flat ? to.x - from.x : to.y - from.y;
  const r = dy / HEX_ROW;
  const q = dx / HEX_WIDTH - r / 2;
  const steps = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
  // A whole number of steps comes out whole, whatever the rounding of the pixels.
  return Math.round(steps * 1e6) / 1e6;
}

/** A number with at most one decimal, without a trailing ".0": 35, 10.5, 2.1. */
export function formatAmount(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** "7 squares", "1 square", "2.5 squares"; on hexes "7 hexes", "1 hex". */
export function squaresText(squares: number, shape: GridShape = 'SQUARES'): string {
  const amount = formatAmount(squares);
  if (isHexes(shape)) {
    return `${amount} ${amount === '1' ? 'hex' : 'hexes'}`;
  }
  return `${amount} ${amount === '1' ? 'square' : 'squares'}`;
}

/** How long a number of squares is in the scale's unit, "10.5 m"; null when the scale has no unit. */
export function lengthText(squares: number, scale: SquareScale): string | null {
  const unit = scale.unit.trim();
  return unit ? `${formatAmount(squares * scale.size)} ${unit}` : null;
}

/**
 * The plate of a measure of {@code squares} squares: "10.5 m" with "7 squares" beside it, or just "7 squares"; on
 * hexes "7 hexes".
 */
export function distanceLabel(
  squares: number,
  scale: SquareScale,
  shape: GridShape = 'SQUARES',
): DistanceLabel {
  const length = lengthText(squares, scale);
  return length
    ? { length, squares: squaresText(squares, shape) }
    : { length: squaresText(squares, shape), squares: null };
}

/** The campaign's distances, the defaults filling in what an older server leaves out. */
export function distancesOf(distances: Distances | null | undefined): Distances {
  return {
    square: distances?.square ?? DEFAULT_DISTANCES.square,
    diagonals: distances?.diagonals ?? DEFAULT_DISTANCES.diagonals,
    cones: distances?.cones ?? DEFAULT_DISTANCES.cones,
  };
}

/** How long a square of a map is: across a hex of a travel map, else the map's own, or the campaign's. */
export function squareOf(
  map:
    | { scale?: SquareScale | null; travel?: Pick<TravelMap, 'rules' | 'times'> | null }
    | null
    | undefined,
  distances: Distances | null | undefined,
): SquareScale {
  const times = map?.travel?.rules?.times ?? map?.travel?.times;
  if (times) {
    return { size: times.hexKm, unit: 'km' };
  }
  return map?.scale ?? distancesOf(distances).square;
}

/** A ruler's end as the pointer picks it: the middle of a token, or the pointer itself; {@code free} with Alt held. */
export interface RulerEnd extends BoardPoint {
  /** Kept where it is, rather than put on the middle of its square. */
  free: boolean;
  /**
   * The size of the token it is the middle of, in squares across (see core/token-size); missing for the pointer. A
   * token of more than a square is measured from its square nearest the other end.
   */
  size?: number;
  /** How high the token it is the middle of is above the ground, in squares; missing on the ground or for the pointer. */
  elevation?: number;
}

/**
 * A token as the ruler sees it: its middle, its size in squares across (missing: 1) and how high it is above the
 * ground in squares (missing: on it).
 */
export interface SizedPoint extends BoardPoint {
  size?: number;
  elevation?: number;
}

/** How near a grid line (in squares) a point counts as on it, as a token placed on Half grid is. */
const ON_LINE = 0.001;

/**
 * Where a ruler's end is picked for a pointer at {@code point}: the middle of the token under it (on its disc,
 * {@code radius} pixels round its middle for a token of one square and as much more as it is bigger; the nearest
 * middle of several), else the pointer itself. {@link placeEnds} then puts it on its square.
 */
export function rulerEnd(
  point: BoardPoint,
  tokens: readonly SizedPoint[],
  free: boolean,
  radius: number,
): RulerEnd {
  if (free) {
    return { x: point.x, y: point.y, free };
  }
  let nearest: SizedPoint | null = null;
  let nearestDistance = Infinity;
  for (const token of tokens) {
    const distance = Math.hypot(token.x - point.x, token.y - point.y);
    // Of tokens as near (a bird over a goblin), the higher: the one drawn on top.
    if (
      distance <= radius * (token.size ?? 1) &&
      (distance < nearestDistance ||
        (distance === nearestDistance && (token.elevation ?? 0) >= (nearest?.elevation ?? 0)))
    ) {
      nearest = token;
      nearestDistance = distance;
    }
  }
  return nearest
    ? {
        x: nearest.x,
        y: nearest.y,
        free,
        size: nearest.size ?? 1,
        ...(nearest.elevation ? { elevation: nearest.elevation } : {}),
      }
    : { x: point.x, y: point.y, free };
}

/**
 * Where the two ends of a measure go: each on the middle of the square it is in (a free one stays where it is), so a
 * measure is whole squares. An end on a grid line (a token placed on Half grid) is in the square on that line nearest
 * the other end, as a creature between squares is measured from the square nearest its target; when both are on
 * lines, both go the same way, keeping the whole squares between them. The same for a token's drag (see
 * {@link movedSquares}), so the ruler and a drag of a token of one square always agree. A token of more than a square
 * is measured from the square of its footprint nearest the other end; between two such, from the nearest two.
 */
export function placeEnds(
  from: RulerEnd,
  to: RulerEnd,
  square: number,
  shape: GridShape = 'SQUARES',
): [BoardPoint, BoardPoint] {
  if (isHexes(shape)) {
    return placeHexEnds(from, to, shape);
  }
  const [fromXs, toXs] = nearestSquares(from.x, from.size, to.x, to.size, square);
  const [fromYs, toYs] = nearestSquares(from.y, from.size, to.y, to.size, square);
  const [fromX, toX] = placeAxis(fromXs, from.free, toXs, to.free, square);
  const [fromY, toY] = placeAxis(fromYs, from.free, toYs, to.free, square);
  return [
    { x: fromX, y: fromY },
    { x: toX, y: toY },
  ];
}

/**
 * {@link placeEnds} on hexes: each end on the middle of the hex it is in (a free one stays where it is); a token of
 * more than a hex from the hex of its footprint nearest the other end, and between two such, from the nearest two
 * (the first of as near ones, as the footprint lists them).
 */
function placeHexEnds(from: RulerEnd, to: RulerEnd, shape: HexShape): [BoardPoint, BoardPoint] {
  const spots = (end: RulerEnd): BoardPoint[] => {
    if (end.free) {
      return [{ x: end.x, y: end.y }];
    }
    const hexes =
      end.size !== undefined && end.size > 1
        ? hexFootprint(shape, end.x, end.y, end.size)
        : [hexAt(shape, end.x, end.y)];
    return hexes.map((hex) => hexCenter(shape, hex));
  };
  let best: [BoardPoint, BoardPoint] | null = null;
  let bestSteps = Infinity;
  let bestSquared = Infinity;
  for (const a of spots(from)) {
    for (const b of spots(to)) {
      const steps = hexDistance(shape, a, b);
      const squared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      if (steps < bestSteps || (steps === bestSteps && squared < bestSquared)) {
        best = [a, b];
        bestSteps = steps;
        bestSquared = squared;
      }
    }
  }
  return best!;
}

/**
 * Along one axis, the middles of the squares of two ends' footprints nearest each other: for a token of more than a
 * square, the one of its squares nearest the other end (both ends' nearest, when they are side by side along it); an
 * end of one square, or none, stays where it is.
 */
function nearestSquares(
  a: number,
  aSize: number | undefined,
  b: number,
  bSize: number | undefined,
  square: number,
): [number, number] {
  const aHalf = ((footprintSquares(aSize ?? 1) - 1) / 2) * square;
  const bHalf = ((footprintSquares(bSize ?? 1) - 1) / 2) * square;
  if (a + aHalf < b - bHalf) {
    return [a + aHalf, b - bHalf];
  }
  if (b + bHalf < a - aHalf) {
    return [a - aHalf, b + bHalf];
  }
  // Overlapping along this axis: as near the other's middle as the footprint goes, and the other as near that.
  const nearestTo = (middle: number, half: number, target: number) =>
    middle -
    half +
    Math.round(
      (Math.min(Math.max(target, middle - half), middle + half) - (middle - half)) / square,
    ) *
      square;
  const at = nearestTo(a, aHalf, b);
  return [at, nearestTo(b, bHalf, at)];
}

/** {@link placeEnds} along one axis. */
function placeAxis(
  a: number,
  aFree: boolean,
  b: number,
  bFree: boolean,
  square: number,
): [number, number] {
  const aLine = !aFree && onLine(a, square);
  const bLine = !bFree && onLine(b, square);
  const place = (
    value: number,
    free: boolean,
    line: boolean,
    other: number,
    otherLine: boolean,
  ) => {
    if (free) {
      return value;
    }
    if (!line) {
      return (Math.floor(value / square) + 0.5) * square;
    }
    const at = Math.round(value / square) * square;
    return otherLine || other >= value ? at + square / 2 : at - square / 2;
  };
  return [place(a, aFree, aLine, b, bLine), place(b, bFree, bLine, a, aLine)];
}

function onLine(value: number, square: number): boolean {
  const squares = value / square;
  return Math.abs(squares - Math.round(squares)) < ON_LINE;
}

/**
 * How many squares a token went from where a drag of it started to where it lands: from the square it stood in to the
 * square it lands in, put on their squares as the ruler's ends are ({@link placeEnds}), so a drag and the ruler from
 * a token of one square to the same spot say the same. A bigger token went as far as each of its squares did. On
 * hexes, from the hex it stood in to the one it lands in; a token of more than a hex, which stands where hexes meet,
 * as many whole hexes as it went.
 */
export function movedSquares(
  from: BoardPoint,
  to: BoardPoint,
  diagonals: Diagonals,
  square: number,
  shape: GridShape = 'SQUARES',
  size = 1,
): number {
  if (isHexes(shape) && size > 1) {
    return Math.round(hexDistance(shape, from, to));
  }
  const [a, b] = placeEnds({ ...from, free: false }, { ...to, free: false }, square, shape);
  return measureSquares(a, b, diagonals, square, 0, shape);
}

/**
 * How far a token of {@code size} went along a way of legs, from {@code points[0]} by each point in turn: the total
 * after each leg, as {@link movedSquares} counts each, but with "alternate" diagonals counted across the whole way, so
 * a diagonal leg after one with a single diagonal step starts on a long step (1, 2, 1... goes on). Empty for fewer than
 * two points.
 */
export function pathSquares(
  points: readonly BoardPoint[],
  diagonals: Diagonals,
  square: number,
  shape: GridShape = 'SQUARES',
  size = 1,
): number[] {
  const totals: number[] = [];
  if (diagonals !== 'ALTERNATE' || isHexes(shape)) {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      total += movedSquares(points[i - 1], points[i], diagonals, square, shape, size);
      totals.push(total);
    }
    return totals;
  }
  let straight = 0;
  let diagonal = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = placeEnds(
      { ...points[i - 1], free: false },
      { ...points[i], free: false },
      square,
      shape,
    );
    const across = Math.abs(b.x - a.x) / square;
    const down = Math.abs(b.y - a.y) / square;
    // Rounded as a single leg is (see flatSquares), so a whole diagonal but for the pixels counts as one.
    const steps = Math.round(Math.min(across, down) * 100) / 100;
    straight += Math.max(across, down) - steps;
    diagonal += steps;
    totals.push(straight + diagonal + Math.floor(diagonal / 2));
  }
  return totals;
}
