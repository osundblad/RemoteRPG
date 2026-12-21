import type { Wall } from '../core/models';
import type { BoardPoint } from './distances';
import type { Segment } from './geometry';

/** How many spots back from the wall are tried for the stop before the token stays where it was, as on the server. */
export const MAX_TRIES = 60;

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
 * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}; -1 when it meets
 * none. It meets a wall when it goes from one side of the wall's line to the other, or onto it, between the wall's
 * ends, touching counted (a wall's end, or a wall through {@code to}). One that starts exactly on a wall's line, or
 * goes along it, does not meet that wall. The sides are told apart exactly, so a token stopped however near a wall is
 * still on its side. The server's WallStop works the same.
 */
export function firstWallHit(from: BoardPoint, to: BoardPoint, walls: readonly Segment[]): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) {
    return -1;
  }
  let first = -1;
  for (const wall of walls) {
    const fromSide = side(wall, from);
    if (fromSide === 0) {
      continue; // on the wall's line: it may leave it either way, or go along it
    }
    const toSide = side(wall, to);
    if (toSide !== 0 && toSide > 0 === fromSide > 0) {
      continue; // stays on its side of the line
    }
    // The wall's ends on either side of the way, or one on it: the way meets the wall, not only its line.
    const end1 = dx * (wall.y1 - from.y) - dy * (wall.x1 - from.x);
    const end2 = dx * (wall.y2 - from.y) - dy * (wall.x2 - from.x);
    if ((end1 > 0 && end2 > 0) || (end1 < 0 && end2 < 0)) {
      continue;
    }
    const t = fromSide / (fromSide - toSide);
    if (first < 0 || t < first) {
      first = t;
    }
  }
  return first;
}

/** Which side of the wall's line the point is on, by the sign: 0 on the line. */
function side(wall: Segment, point: BoardPoint): number {
  return (wall.x2 - wall.x1) * (point.y - wall.y1) - (wall.y2 - wall.y1) * (point.x - wall.x1);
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
 * ({@code place} null), its radius ({@code radius}, board pixels) short of the wall; at worst where it was, as when
 * none of the {@link MAX_TRIES} spots tried will do. Null when no wall is in the way. {@code step} is how far back each
 * spot tried lies from the one before (board pixels).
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
    const stop = along(from, to, Math.max(0, atWall - radius) / length);
    // Rounding may put a stop very near the wall on its far side: then it stays where it was.
    return { stop: firstWallHit(from, stop, walls) < 0 ? stop : { x: from.x, y: from.y }, wall };
  }
  for (let d = atWall, tries = 0; d > 0 && tries < MAX_TRIES; d -= step, tries++) {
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
