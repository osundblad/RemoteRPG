import type { Wall } from '../core/models';
import type { BoardPoint } from './distances';
import type { Segment } from './geometry';

/** How far along the way (0 to 1) a wall touching the start may be and still let the token go. */
const START = 1e-9;
/** How close to a wall's ends a line may pass and still be taken as hitting it (a fraction of the wall). */
const ENDS = 1e-9;

/**
 * Whether a wall stops a dragged token, as the server has it: walls, closed doors, secret doors not found or closed,
 * and windows, open or not.
 */
export function stopsTokens(wall: Wall): boolean {
  switch (wall.kind) {
    case 'DOOR':
      return !wall.doorOpen;
    case 'SECRET_DOOR':
      return !(wall.revealed && wall.doorOpen);
    default:
      return true;
  }
}

/**
 * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}, touching
 * counted (a wall's end, or a wall through {@code to}) but not a wall through {@code from}; -1 when it meets none. A
 * way along a wall's line meets it nowhere. The server's WallStop works the same.
 */
export function firstWallHit(from: BoardPoint, to: BoardPoint, walls: readonly Segment[]): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) {
    return -1;
  }
  let first = -1;
  for (const wall of walls) {
    const wx = wall.x2 - wall.x1;
    const wy = wall.y2 - wall.y1;
    const denominator = dx * wy - dy * wx;
    if (denominator === 0) {
      continue;
    }
    const t = ((wall.x1 - from.x) * wy - (wall.y1 - from.y) * wx) / denominator;
    const u = ((wall.x1 - from.x) * dy - (wall.y1 - from.y) * dx) / denominator;
    if (t > START && t <= 1 + START && u >= -ENDS && u <= 1 + ENDS && (first < 0 || t < first)) {
      first = t;
    }
  }
  return first;
}

/** Where a token dragged across a wall stops, and where on its way the wall is. */
export interface WallStopped {
  /** Where the token stops: where it lands. */
  stop: BoardPoint;
  /** Where the way first meets a wall. */
  wall: BoardPoint;
}

/**
 * Where a token going straight from {@code from} to {@code to} (where it would land) stops at the first of
 * {@code walls} on its way, as the server stops it: on the last spot before the wall that {@code place} (the map's
 * placement, from a point) gives and that it reaches without crossing, or, where tokens land anywhere
 * ({@code place} null), its radius ({@code radius}, board pixels) short of the wall; at worst where it was. Null when no
 * wall is in the way. {@code step} is how far back each spot tried lies from the one before (board pixels).
 */
export function wallStop(
  from: BoardPoint,
  to: BoardPoint,
  walls: readonly Segment[],
  place: ((x: number, y: number) => BoardPoint) | null,
  radius: number,
  step: number,
): WallStopped | null {
  const hit = firstWallHit(from, to, walls);
  if (hit < 0) {
    return null;
  }
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const atWall = hit * length;
  const wall = along(from, to, hit);
  if (!place) {
    return { stop: along(from, to, Math.max(0, atWall - radius) / length), wall };
  }
  for (let d = atWall; d > 0; d -= step) {
    const near = along(from, to, d / length);
    const spot = place(near.x, near.y);
    if (firstWallHit(from, spot, walls) < 0) {
      return { stop: spot, wall };
    }
  }
  return { stop: { x: from.x, y: from.y }, wall };
}

function along(from: BoardPoint, to: BoardPoint, t: number): BoardPoint {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}
