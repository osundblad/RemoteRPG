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
 * How near a wall, in board pixels, counts as on it: a way that comes this near meets the wall, and a token whose center
 * is this near one is on it (see {@link firstWallHit}). As on the server.
 */
export const TOUCH = 0.001;

/**
 * How far along the way from {@code from} to {@code to} (0 to 1) it first meets one of {@code walls}; -1 when it meets
 * none. It meets a wall when it crosses it (from one side of the wall's line to the other between its ends, told by the
 * signs) or comes within {@link TOUCH} of it anywhere: at {@code to}, at a wall's end, or going along its line. The
 * server's WallStop works the same, but for a wall within {@code TOUCH} of {@code from} (the token is on it, as when the
 * GM closed a door on it): the server lets it leave only to the side it came from, which only the server knows, so here
 * such a wall does not count, and a drop the server keeps on the wall is told as a stop.
 */
export function firstWallHit(from: BoardPoint, to: BoardPoint, walls: readonly Segment[]): number {
  if (to.x === from.x && to.y === from.y) {
    return -1;
  }
  const way: Segment = { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
  let first = -1;
  for (const wall of walls) {
    if (distance(wall, from.x, from.y) <= TOUCH) {
      continue; // on the wall already: which side it may leave to only the server knows
    }
    const t = meets(way, wall);
    if (t >= 0 && (first < 0 || t < first)) {
      first = t;
    }
  }
  return first;
}

/** How far along {@code way} (0 to 1) it first meets {@code wall}, its start not on it; -1 when it does not. */
function meets(way: Segment, wall: Segment): number {
  const fromSide = side(wall, way.x1, way.y1);
  const toSide = side(wall, way.x2, way.y2);
  const end1 = side(way, wall.x1, wall.y1);
  const end2 = side(way, wall.x2, wall.y2);
  if (
    fromSide !== 0 &&
    toSide !== 0 &&
    fromSide > 0 !== toSide > 0 &&
    end1 !== 0 &&
    end2 !== 0 &&
    end1 > 0 !== end2 > 0
  ) {
    return fromSide / (fromSide - toSide); // crosses it between its ends
  }
  // Otherwise it meets the wall only by coming within TOUCH of it: at its end, or at one of the wall's ends.
  let t = distance(wall, way.x2, way.y2) <= TOUCH ? 1 : -1;
  for (const [x, y] of [
    [wall.x1, wall.y1],
    [wall.x2, wall.y2],
  ]) {
    if (distance(way, x, y) <= TOUCH) {
      const at = Math.min(1, Math.max(0, projection(way, x, y)));
      t = t < 0 ? at : Math.min(t, at);
    }
  }
  return t;
}

/** Which side of the line of {@code s} the point is on, by the sign: 0 on the line. */
function side(s: Segment, x: number, y: number): number {
  return (s.x2 - s.x1) * (y - s.y1) - (s.y2 - s.y1) * (x - s.x1);
}

/** How far along {@code s} (0 at its start, 1 at its end) the point nearest {@code (x, y)} on its line is. */
function projection(s: Segment, x: number, y: number): number {
  const sx = s.x2 - s.x1;
  const sy = s.y2 - s.y1;
  const length2 = sx * sx + sy * sy;
  return length2 === 0 ? 0 : ((x - s.x1) * sx + (y - s.y1) * sy) / length2;
}

/** How far {@code (x, y)} is from the nearest point of {@code s}, in board pixels. */
function distance(s: Segment, x: number, y: number): number {
  const t = Math.min(1, Math.max(0, projection(s, x, y)));
  return Math.hypot(s.x1 + (s.x2 - s.x1) * t - x, s.y1 + (s.y2 - s.y1) * t - y);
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
