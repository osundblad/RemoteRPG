import { DEFAULT_DISTANCES, Diagonals, Distances, SquareScale } from '../core/models/distances';
import { snapToSquareCentres } from './geometry';

/** A point on the board, in board pixels. */
export interface BoardPoint {
  x: number;
  y: number;
}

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
 * or as far as it really is.
 */
export function squaresBetween(dx: number, dy: number, diagonals: Diagonals): number {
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

/** How many squares lie between two points on the board ({@code square} pixels a square), as diagonals count. */
export function measureSquares(
  from: BoardPoint,
  to: BoardPoint,
  diagonals: Diagonals,
  square: number,
): number {
  return squaresBetween((to.x - from.x) / square, (to.y - from.y) / square, diagonals);
}

/** A number with at most one decimal, without a trailing ".0": 35, 10.5, 2.1. */
export function formatAmount(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** "7 squares", "1 square", "2.5 squares". */
export function squaresText(squares: number): string {
  const amount = formatAmount(squares);
  return `${amount} ${amount === '1' ? 'square' : 'squares'}`;
}

/** How long a number of squares is in the scale's unit, "10.5 m"; null when the scale has no unit. */
export function lengthText(squares: number, scale: SquareScale): string | null {
  const unit = scale.unit.trim();
  return unit ? `${formatAmount(squares * scale.size)} ${unit}` : null;
}

/** The plate of a measure of {@code squares} squares: "10.5 m" with "7 squares" beside it, or just "7 squares". */
export function distanceLabel(squares: number, scale: SquareScale): DistanceLabel {
  const length = lengthText(squares, scale);
  return length
    ? { length, squares: squaresText(squares) }
    : { length: squaresText(squares), squares: null };
}

/** The campaign's distances, the defaults filling in what an older server leaves out. */
export function distancesOf(distances: Distances | null | undefined): Distances {
  return {
    square: distances?.square ?? DEFAULT_DISTANCES.square,
    diagonals: distances?.diagonals ?? DEFAULT_DISTANCES.diagonals,
  };
}

/** How long a square of a map is: the map's own, or else the campaign's. */
export function squareOf(
  map: { scale?: SquareScale | null } | null | undefined,
  distances: Distances | null | undefined,
): SquareScale {
  return map?.scale ?? distancesOf(distances).square;
}

/**
 * Where a ruler's end goes for a pointer at {@code point}: as it is with {@code free} (Alt held); else on the middle
 * of the token under it ({@code radius} pixels round its middle; the nearest of several), or on the middle of the
 * square it is in.
 */
export function rulerPoint(
  point: BoardPoint,
  tokens: readonly BoardPoint[],
  free: boolean,
  square: number,
  radius: number,
): BoardPoint {
  if (free) {
    return { x: point.x, y: point.y };
  }
  let nearest: BoardPoint | null = null;
  let nearestDistance = radius;
  for (const token of tokens) {
    const distance = Math.hypot(token.x - point.x, token.y - point.y);
    if (distance <= nearestDistance) {
      nearest = token;
      nearestDistance = distance;
    }
  }
  return nearest ? { x: nearest.x, y: nearest.y } : snapToSquareCentres(point.x, point.y, square);
}

/**
 * How many squares a token went from where a drag of it started to where it lands: from the square it stood in to the
 * square it lands in, so a token that goes anywhere counts the squares it entered.
 */
export function movedSquares(
  from: BoardPoint,
  to: BoardPoint,
  diagonals: Diagonals,
  square: number,
): number {
  return measureSquares(
    snapToSquareCentres(from.x, from.y, square),
    snapToSquareCentres(to.x, to.y, square),
    diagonals,
    square,
  );
}
