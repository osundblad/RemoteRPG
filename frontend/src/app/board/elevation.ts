import { SquareScale } from '../core/models/distances';
import { lengthText, squaresText } from './distances';

/** How many squares a key press raises or lowers a PC/NPC, and with Shift. */
export const ELEVATION_STEP = 1;
export const ELEVATION_BIG_STEP = 5;

/** How far above or below the ground a PC/NPC may be, in squares, as the server takes it. */
export const MAX_ELEVATION = 999;

/** How high a PC/NPC is above the ground, in squares (below it when negative; missing: on the ground). */
export function elevationOf(token: { elevation?: number | null }): number {
  return token.elevation ?? 0;
}

/** How long a number of squares is: "40 ft", or "8 squares" when the scale has no unit. */
function lengthOf(squares: number, scale: SquareScale): string {
  return lengthText(squares, scale) ?? squaresText(squares);
}

/** What shows under a PC/NPC's name when it is off the ground: "↑ 40 ft", "↓ 3 m", "↑ 8 squares"; null on it. */
export function elevationMark(squares: number, scale: SquareScale): string | null {
  if (!squares) {
    return null;
  }
  return `${squares > 0 ? '↑' : '↓'} ${lengthOf(Math.abs(squares), scale)}`;
}

/**
 * How high a PC/NPC is, in words: "40 ft above the ground (8 squares)", "3 m below the ground (2 squares)", "8 squares
 * above the ground" when the scale has no unit; null on the ground.
 */
export function elevationDescription(squares: number, scale: SquareScale): string | null {
  if (!squares) {
    return null;
  }
  const amount = Math.abs(squares);
  const where = squares > 0 ? 'above the ground' : 'below the ground';
  const length = lengthText(amount, scale);
  return length ? `${length} ${where} (${squaresText(amount)})` : `${squaresText(amount)} ${where}`;
}

/**
 * A measure's plate line when its end is higher or lower than its start: "40 ft higher", "10 ft lower", "8 squares
 * higher"; null when both are as high.
 */
export function riseText(rise: number, scale: SquareScale): string | null {
  if (!rise) {
    return null;
  }
  return `${lengthOf(Math.abs(rise), scale)} ${rise > 0 ? 'higher' : 'lower'}`;
}

/**
 * The height a key press takes a PC/NPC to, {@code by} squares up or down: going down it stops at the ground, so a
 * stray press never sends it under; below the ground is only for typing, and there a key down leaves it as it is.
 */
export function steppedElevation(current: number, by: number): number {
  if (by >= 0) {
    return Math.min(MAX_ELEVATION, current + by);
  }
  return current <= 0 ? current : Math.max(0, current + by);
}

/** How many whole squares tall a PC/NPC is: as tall as it is wide, one of ½ a square as one. */
export function levelsOf(size: number | undefined): number {
  return Math.max(1, Math.ceil(size ?? 1));
}

/** How many squares tall a PC/NPC is: as tall as it is wide, one of ½ a square half a square. */
export function heightOf(size: number | undefined): number {
  const across = size ?? 1;
  return across < 1 ? across : levelsOf(across);
}

/** Something measured up and down: the square it is lowest in, and how many squares tall it is from there. */
export interface Levels {
  elevation: number;
  levels: number;
}

/** A PC/NPC's levels, from its height and size; the ground (one level at 0) for a point. */
export function levelsAt(
  token: { elevation?: number | null; size?: number } | null | undefined,
): Levels {
  return token
    ? { elevation: elevationOf(token), levels: levelsOf(token.size) }
    : { elevation: 0, levels: 1 };
}

/**
 * The levels of a ruler's or template's end: those of the PC/NPC it is on (one with a size; its height missing on the
 * ground), else the ground's.
 */
export function endLevels(end: { size?: number; elevation?: number }): Levels {
  return end.size === undefined
    ? { elevation: 0, levels: 1 }
    : { elevation: end.elevation ?? 0, levels: levelsOf(end.size) };
}

/**
 * The heights two things are measured between, in squares: the levels of each nearest the other (a big token is as
 * tall as it is wide, as the ruler counts from its square nearest the other end on the ground), the same height when
 * they reach one another's.
 */
export function nearestLevels(from: Levels, to: Levels): [number, number] {
  const fromTop = from.elevation + from.levels - 1;
  const toTop = to.elevation + to.levels - 1;
  if (fromTop < to.elevation) {
    return [fromTop, to.elevation];
  }
  if (toTop < from.elevation) {
    return [from.elevation, toTop];
  }
  const level = Math.max(from.elevation, to.elevation);
  return [level, level];
}

/** How many squares apart two things are up and down, from their levels nearest each other (0 when they overlap). */
export function levelGap(a: Levels, b: Levels): number {
  const [from, to] = nearestLevels(a, b);
  return Math.abs(to - from);
}
