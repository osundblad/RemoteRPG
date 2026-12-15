import { isHexes } from '../core/hexes';
import type { GridShape } from '../core/models';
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

/** How long a number of squares is: "40 ft", or "8 squares" ("8 hexes" on a hex map) when the scale has no unit. */
function lengthOf(squares: number, scale: SquareScale, shape: GridShape): string {
  return lengthText(squares, scale) ?? squaresText(squares, shape);
}

/** What shows under a PC/NPC's name when it is off the ground: "↑ 40 ft", "↓ 3 m", "↑ 8 squares"; null on it. */
export function elevationMark(
  squares: number,
  scale: SquareScale,
  shape: GridShape = 'SQUARES',
): string | null {
  if (!squares) {
    return null;
  }
  return `${squares > 0 ? '↑' : '↓'} ${lengthOf(Math.abs(squares), scale, shape)}`;
}

/**
 * How high a PC/NPC is, in words: "40 ft above the ground (8 squares)", "3 m below the ground (2 squares)", "8 squares
 * above the ground" when the scale has no unit; null on the ground. On a hex map only the length, "40 ft above the
 * ground", as hexes are no measure of height ("8 hexes above the ground" without a unit).
 */
export function elevationDescription(
  squares: number,
  scale: SquareScale,
  shape: GridShape = 'SQUARES',
): string | null {
  if (!squares) {
    return null;
  }
  const amount = Math.abs(squares);
  const where = squares > 0 ? 'above the ground' : 'below the ground';
  const length = lengthText(amount, scale);
  if (!length) {
    return `${squaresText(amount, shape)} ${where}`;
  }
  return isHexes(shape) ? `${length} ${where}` : `${length} ${where} (${squaresText(amount)})`;
}

/**
 * A measure's plate line when its end is higher or lower than its start: "40 ft higher", "10 ft lower", "8 squares
 * higher"; null when both are as high.
 */
export function riseText(
  rise: number,
  scale: SquareScale,
  shape: GridShape = 'SQUARES',
): string | null {
  if (!rise) {
    return null;
  }
  return `${lengthOf(Math.abs(rise), scale, shape)} ${rise > 0 ? 'higher' : 'lower'}`;
}

/**
 * How far below and above the ground a map lets its PCs/NPCs go, in squares of where their feet are; 0 and 0 keeps
 * everybody on the ground, which is always within it. The GM may put one outside it; players and keys only bring it
 * back toward it. As the server's ElevationRange.
 */
export interface ElevationRange {
  /** How far below the ground, 0 or more. */
  deepest: number;
  /** How far above the ground, 0 or more. */
  highest: number;
}

/** The range a map lets its PCs/NPCs go within (missing limits: on the ground). */
export function elevationRangeOf(
  map: { highestAbove?: number; deepestBelow?: number } | null | undefined,
): ElevationRange {
  return { deepest: map?.deepestBelow ?? 0, highest: map?.highestAbove ?? 0 };
}

/** Whether the map keeps everybody on the ground: it gives no room above or below. */
export function keepsOnTheGround(range: ElevationRange): boolean {
  return range.deepest === 0 && range.highest === 0;
}

/**
 * Where a PC/NPC at {@code now} goes when a player (or a key) asks for {@code wanted}: as near as the range allows,
 * or, from outside it, as near as no further out than it is now.
 */
export function towardRange(now: number, wanted: number, range: ElevationRange): number {
  return Math.max(Math.min(lowestOf(range), now), Math.min(Math.max(range.highest, now), wanted));
}

/** The lowest height within the range: 0 rather than -0 on a map that gives no room below. */
function lowestOf(range: ElevationRange): number {
  return 0 - range.deepest;
}

/**
 * Where a PC/NPC at this height goes when the map's range changes from {@code before} to {@code after}: one within the
 * old range moves to the nearest height within the new one; one outside it was put there by the GM and stays.
 */
export function movedByLimits(
  elevation: number,
  before: ElevationRange,
  after: ElevationRange,
): number {
  const within = elevation >= lowestOf(before) && elevation <= before.highest;
  return within ? Math.max(lowestOf(after), Math.min(after.highest, elevation)) : elevation;
}

/**
 * The height a key press takes a PC/NPC to, {@code by} squares up or down, within the map's range (from outside it,
 * only toward it). A step that would cross the ground lands on it, and a held key (a repeat) does not leave it: so a
 * held key stops at the ground once, and a new press goes on.
 */
export function steppedElevation(
  current: number,
  by: number,
  range: ElevationRange,
  held = false,
): number {
  const to = current + by;
  const crosses = (current > 0 && to < 0) || (current < 0 && to > 0);
  return towardRange(current, crosses || (held && current === 0) ? 0 : to, range);
}

/**
 * The map's range in words, for tips: "on the ground only", "up to 4 squares above the ground", "down to 10 squares
 * below the ground", "from 10 squares below to 4 above the ground"; in hexes on a hex map.
 */
export function rangeText(range: ElevationRange, shape: GridShape = 'SQUARES'): string {
  const { deepest, highest } = range;
  if (keepsOnTheGround(range)) {
    return 'on the ground only';
  }
  if (!deepest) {
    return `up to ${squaresText(highest, shape)} above the ground`;
  }
  if (!highest) {
    return `down to ${squaresText(deepest, shape)} below the ground`;
  }
  return `from ${squaresText(deepest, shape)} below to ${highest} above the ground`;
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
