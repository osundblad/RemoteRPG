import { hexSpot, isHexes } from '../core/hexes';
import type { GridShape, TokenSnap } from '../core/models';
import { footprintSquares } from '../core/token-size';
import type { BoardBox } from './rect';

/** Distance from point (px, py) to the segment (ax, ay)-(bx, by). */
export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** A straight line from (x1, y1) to (x2, y2), in board pixels. */
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The stretch of {@code wall} around the point nearest to (px, py), between the closest places on either side where
 * another segment crosses or touches it (or the wall's own ends). Mirrors the server's WallPieces, which decides
 * what a click with the wall part eraser removes; this one only shows it.
 */
export function wallPieceAt(
  wall: Segment,
  others: readonly Segment[],
  px: number,
  py: number,
): Segment {
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return wall;
  }
  const tolerance = PIECE_TOLERANCE_PX / length;
  const cuts = [0, 1];
  for (const other of others) {
    cuts.push(...cutsBy(wall, other, length).filter((t) => t > tolerance && t < 1 - tolerance));
  }
  cuts.sort((a, b) => a - b);
  const at = Math.max(
    0,
    Math.min(1, ((px - wall.x1) * dx + (py - wall.y1) * dy) / (length * length)),
  );
  const from = cuts.filter((t) => t < 1 && t <= at).pop() ?? 0;
  const to = cuts.find((t) => t > from) ?? 1;
  return {
    x1: wall.x1 + from * dx,
    y1: wall.y1 + from * dy,
    x2: wall.x1 + to * dx,
    y2: wall.y1 + to * dy,
  };
}

/**
 * As {@link wallPieceAt}, of a wall that bends, made of {@code lines} end to end: the stretch as parts (0 to 1) of its
 * whole length. The others cut it on any of its lines, its bends do not. Mirrors the server's WallPieces.
 */
export function bentPieceAt(
  lines: readonly Segment[],
  others: readonly Segment[],
  px: number,
  py: number,
): Span {
  const lengths = lines.map((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1));
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  const tolerance = PIECE_TOLERANCE_PX / whole;
  const cuts: number[] = [];
  let nearest = Infinity;
  let at = 0;
  let start = 0;
  lines.forEach((line, i) => {
    const length = lengths[i];
    if (length === 0) {
      return;
    }
    for (const other of others) {
      for (const t of cutsBy(line, other, length)) {
        const cut = (start + t * length) / whole;
        const slack = PIECE_TOLERANCE_PX / length;
        if (t >= -slack && t <= 1 + slack && cut > tolerance && cut < 1 - tolerance) {
          cuts.push(cut);
        }
      }
    }
    const distance = distanceToSegment(px, py, line.x1, line.y1, line.x2, line.y2);
    if (distance < nearest) {
      nearest = distance;
      const [dx, dy] = [line.x2 - line.x1, line.y2 - line.y1];
      const t = ((px - line.x1) * dx + (py - line.y1) * dy) / (length * length);
      at = (start + Math.max(0, Math.min(1, t)) * length) / whole;
    }
    start += length;
  });
  return [Math.max(0, ...cuts.filter((t) => t <= at)), Math.min(1, ...cuts.filter((t) => t > at))];
}

/** How near a wall that bends a door's ends are for the door to be in it, and how far round the wall may go between them. */
const ON_WALL_PX = 2;
const MOST_ROUND = 1.5;

/**
 * The stretches of a wall that bends, made of {@code lines} end to end, that a door or window between two points on it
 * takes the place of, as parts (0 to 1) of its whole length: none when the wall goes much farther round between them
 * than the door (the two sides of a passage), and two when it runs over the point a ring starts from. Mirrors the
 * server's WallPieces, for the doors that are not in line with the wall.
 */
export function stretchesUnderDoor(lines: readonly Segment[], door: Segment): Span[] {
  const lengths = lines.map((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1));
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  const placeOf = (x: number, y: number): number | null => {
    let nearest = ON_WALL_PX;
    let place: number | null = null;
    let start = 0;
    lines.forEach((l, i) => {
      const distance = distanceToSegment(x, y, l.x1, l.y1, l.x2, l.y2);
      if (lengths[i] > 0 && distance <= nearest && (place === null || distance < nearest)) {
        const t =
          ((x - l.x1) * (l.x2 - l.x1) + (y - l.y1) * (l.y2 - l.y1)) / (lengths[i] * lengths[i]);
        nearest = distance;
        place = (start + Math.max(0, Math.min(1, t)) * lengths[i]) / whole;
      }
      start += lengths[i];
    });
    return place;
  };
  const [a, b] = [placeOf(door.x1, door.y1), placeOf(door.x2, door.y2)];
  if (a === null || b === null) {
    return [];
  }
  const [from, to] = [Math.min(a, b), Math.max(a, b)];
  const last = lines[lines.length - 1];
  const overStart = lines[0].x1 === last.x2 && lines[0].y1 === last.y2 && to - from > 0.5;
  const length = (overStart ? 1 - (to - from) : to - from) * whole;
  if (length < 1 || length > MOST_ROUND * Math.hypot(door.x2 - door.x1, door.y2 - door.y1)) {
    return [];
  }
  return overStart
    ? [
        [0, from],
        [to, 1],
      ]
    : [[from, to]];
}

/** How close (in board pixels) another segment has to come to count as touching a wall. */
const PIECE_TOLERANCE_PX = 0.5;

/** Where along {@code wall} (0 at its start, 1 at its end) {@code other} crosses or touches it. */
function cutsBy(wall: Segment, other: Segment, length: number): number[] {
  const rx = wall.x2 - wall.x1;
  const ry = wall.y2 - wall.y1;
  const sx = other.x2 - other.x1;
  const sy = other.y2 - other.y1;
  const qx = other.x1 - wall.x1;
  const qy = other.y1 - wall.y1;
  const otherLength = Math.hypot(sx, sy);
  if (otherLength === 0) {
    return [];
  }
  const denominator = rx * sy - ry * sx;
  if (Math.abs(denominator) > 1e-9 * length * otherLength) {
    const t = (qx * sy - qy * sx) / denominator;
    const u = (qx * ry - qy * rx) / denominator;
    const slackT = PIECE_TOLERANCE_PX / length;
    const slackU = PIECE_TOLERANCE_PX / otherLength;
    return t >= -slackT && t <= 1 + slackT && u >= -slackU && u <= 1 + slackU ? [t] : [];
  }
  // Parallel: only a segment on the same line can touch, and then its ends cut the wall.
  if (Math.abs(qx * ry - qy * rx) / length > PIECE_TOLERANCE_PX) {
    return [];
  }
  const along = (x: number, y: number) =>
    ((x - wall.x1) * rx + (y - wall.y1) * ry) / (length * length);
  return [along(other.x1, other.y1), along(other.x2, other.y2)];
}

/** The fewest and most segments a circle wall is built from. */
export const MIN_CIRCLE_SEGMENTS = 16;
export const MAX_CIRCLE_SEGMENTS = 64;

/**
 * A closed ring of segments around (cx, cy) at {@code radius}, about {@code segmentLength} long each: a multiple of 4
 * between {@link MIN_CIRCLE_SEGMENTS} and {@link MAX_CIRCLE_SEGMENTS}, starting due east, so the ring is symmetric
 * across the grid lines through its center. Neighbors share their end points exactly.
 */
export function circleSegments(
  cx: number,
  cy: number,
  radius: number,
  segmentLength: number,
): Segment[] {
  const wanted = Math.round((2 * Math.PI * radius) / segmentLength / 4) * 4;
  const count = Math.max(MIN_CIRCLE_SEGMENTS, Math.min(MAX_CIRCLE_SEGMENTS, wanted));
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count;
    return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
  });
  return points.map((p, i) => {
    const next = points[(i + 1) % count];
    return { x1: p.x, y1: p.y, x2: next.x, y2: next.y };
  });
}

/**
 * A closed ring of segments around (cx, cy) with the radii {@code rx} across and {@code ry} down, about
 * {@code segmentLength} long each, as {@link circleSegments} makes a circle: the same number of segments for its
 * perimeter, a multiple of 4, starting due east. Empty when either radius is under a pixel.
 */
export function ellipseSegments(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  segmentLength: number,
): Segment[] {
  if (rx < 1 || ry < 1) {
    return [];
  }
  // Ramanujan's approximation of the perimeter
  const h = ((rx - ry) / (rx + ry)) ** 2;
  const perimeter = Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  const wanted = Math.round(perimeter / segmentLength / 4) * 4;
  const count = Math.max(MIN_CIRCLE_SEGMENTS, Math.min(MAX_CIRCLE_SEGMENTS, wanted));
  const points = Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count;
    return { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
  return points.map((p, i) => {
    const next = points[(i + 1) % count];
    return { x1: p.x, y1: p.y, x2: next.x, y2: next.y };
  });
}

/**
 * The four sides of the rectangle with opposite corners {@code a} and {@code b}, clockwise from the top left, each
 * sharing its ends with its neighbors; empty when it is narrower than {@code minSide} either way.
 */
export function rectangleSegments(
  a: { x: number; y: number },
  b: { x: number; y: number },
  minSide: number,
): Segment[] {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  if (right - left < minSide || bottom - top < minSide) {
    return [];
  }
  return [
    { x1: left, y1: top, x2: right, y2: top },
    { x1: right, y1: top, x2: right, y2: bottom },
    { x1: right, y1: bottom, x2: left, y2: bottom },
    { x1: left, y1: bottom, x2: left, y2: top },
  ];
}

/**
 * How far to move walls so the middle of their bounding box lands on {@code at}, in whole multiples of {@code step}
 * (half a square), so walls on that grid stay on it; or put on the steps {@code shift} takes (a hex map's).
 */
export function offsetTo(
  walls: readonly Segment[],
  at: { x: number; y: number },
  step: number,
  shift?: (dx: number, dy: number) => { dx: number; dy: number },
): { dx: number; dy: number } {
  if (!walls.length) {
    return { dx: 0, dy: 0 };
  }
  const xs = walls.flatMap((w) => [w.x1, w.x2]);
  const ys = walls.flatMap((w) => [w.y1, w.y2]);
  const dx = at.x - (Math.min(...xs) + Math.max(...xs)) / 2;
  const dy = at.y - (Math.min(...ys) + Math.max(...ys)) / 2;
  if (shift) {
    return shift(dx, dy);
  }
  const snap = (v: number) => Math.round(v / step) * step + 0;
  return { dx: snap(dx), dy: snap(dy) };
}

/** A drawing's points (x0, y0, x1, y1, ...) as segments from each point to the next, for the box and turning maths. */
export function pointSegments(points: readonly number[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i + 1 < points.length; i += 2) {
    const j = i + 2 < points.length ? i + 2 : i;
    out.push({ x1: points[i], y1: points[i + 1], x2: points[j], y2: points[j + 1] });
  }
  return out;
}

/**
 * Drawings (their points, x0, y0, ...) turned together {@code degrees} clockwise around the middle of their bounding
 * box, the middle put on the nearest multiple of {@code step} (or where {@code pivot} puts it), as {@link turnedAround}
 * turns walls; each point kept to two decimals, as the server keeps them.
 */
export function turnedPoints(
  lists: readonly (readonly number[])[],
  degrees: number,
  step: number,
  pivot?: (x: number, y: number) => { x: number; y: number },
): number[][] {
  const all = lists.flat();
  if (!all.length) {
    return [];
  }
  const xs = all.filter((_, k) => k % 2 === 0);
  const ys = all.filter((_, k) => k % 2 === 1);
  const { x: cx, y: cy } = turnCenter(xs, ys, step, pivot);
  const a = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const keep = (v: number) => Math.round(v * 100) / 100 + 0;
  return lists.map((points) =>
    points.flatMap((_, k) => {
      if (k % 2 === 1) {
        return [];
      }
      const [x, y] = [points[k], points[k + 1]];
      return [
        keep(cx + (x - cx) * cos - (y - cy) * sin),
        keep(cy + (x - cx) * sin + (y - cy) * cos),
      ];
    }),
  );
}

/**
 * Walls turned together {@code degrees} clockwise around the middle of their bounding box, the middle put on the
 * nearest multiple of {@code step} (half a square), so a quarter turn keeps walls on that grid on it, or where
 * {@code pivot} puts it (a hex's middle, round which a sixth of a turn keeps walls on a hex map's grid); their ends kept
 * to two decimals, as the server keeps them.
 */
export function turnedAround<T extends Segment & { id: string; bends?: readonly number[] | null }>(
  walls: readonly T[],
  degrees: number,
  step: number,
  pivot?: (x: number, y: number) => { x: number; y: number },
): (Segment & { id: string; bends?: number[] })[] {
  if (!walls.length) {
    return [];
  }
  const bendsOf = (w: T, side: number) => (w.bends ?? []).filter((_, k) => k % 2 === side);
  const xs = walls.flatMap((w) => [w.x1, w.x2, ...bendsOf(w, 0)]);
  const ys = walls.flatMap((w) => [w.y1, w.y2, ...bendsOf(w, 1)]);
  const { x: cx, y: cy } = turnCenter(xs, ys, step, pivot);
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const keep = (v: number) => Math.round(v * 100) / 100 + 0; // + 0: no -0
  const turn = (x: number, y: number) => [
    keep(cx + (x - cx) * cos - (y - cy) * sin),
    keep(cy + (x - cx) * sin + (y - cy) * cos),
  ];
  return walls.map((w) => {
    const [x1, y1] = turn(w.x1, w.y1);
    const [x2, y2] = turn(w.x2, w.y2);
    const turned = { id: w.id, x1, y1, x2, y2 };
    const { bends } = w;
    return bends?.length
      ? { ...turned, bends: bends.flatMap((x, k) => (k % 2 ? [] : turn(x, bends[k + 1]))) }
      : turned;
  });
}

/** The middle of the box round these points, on the nearest multiple of {@code step} or where {@code pivot} puts it. */
function turnCenter(
  xs: readonly number[],
  ys: readonly number[],
  step: number,
  pivot?: (x: number, y: number) => { x: number; y: number },
): { x: number; y: number } {
  const x = (Math.min(...xs) + Math.max(...xs)) / 2;
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  if (pivot) {
    return pivot(x, y);
  }
  return { x: Math.round(x / step) * step, y: Math.round(y / step) * step };
}

/** How far off a wall's line a door's ends may be and it still lies along the wall, in map pixels (as the server). */
const ALONG_TOLERANCE_PX = 2;
/** A piece of wall shorter than this, in map pixels, is no wall (as the server). */
const MIN_WALL_PIECE_PX = 1;

/**
 * The stretch of {@code wall} a door or window lies along, as fractions along the wall: both its ends within
 * {@link ALONG_TOLERANCE_PX} of the wall's line, and overlapping the wall by at least {@link MIN_WALL_PIECE_PX}; null
 * when it does not (a door that only crosses the wall, or lies beyond its ends). Mirrors the server's
 * WallPieces.stretchUnder, which cuts a wall under a door placed on it.
 */
export function stretchUnder(wall: Segment, door: Segment): Span | null {
  const rx = wall.x2 - wall.x1;
  const ry = wall.y2 - wall.y1;
  const length = Math.hypot(rx, ry);
  if (length === 0) {
    return null;
  }
  const offLine = (x: number, y: number) =>
    Math.abs((x - wall.x1) * ry - (y - wall.y1) * rx) / length;
  if (
    offLine(door.x1, door.y1) > ALONG_TOLERANCE_PX ||
    offLine(door.x2, door.y2) > ALONG_TOLERANCE_PX
  ) {
    return null;
  }
  const along = (x: number, y: number) =>
    ((x - wall.x1) * rx + (y - wall.y1) * ry) / (length * length);
  const a = along(door.x1, door.y1);
  const b = along(door.x2, door.y2);
  const from = Math.min(1, Math.max(0, Math.min(a, b)));
  const to = Math.min(1, Math.max(0, Math.max(a, b)));
  return (to - from) * length < MIN_WALL_PIECE_PX ? null : [from, to];
}

/**
 * A wall about to be drawn, without the stretches where doors, windows or secret doors already lie along it (see
 * {@link stretchUnder}): the openings stay open, as a door placed on a wall cuts it. Pieces shorter than
 * {@link MIN_WALL_PIECE_PX} go; the wall whole when nothing lies along it.
 */
export function wallAroundOpenings(wall: Segment, openings: readonly Segment[]): Segment[] {
  const spans = openings
    .map((opening) => stretchUnder(wall, opening))
    .filter((span): span is Span => span !== null);
  if (!spans.length) {
    return [wall];
  }
  const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
  // A piece keeps the wall's own ends exactly, so it still meets the walls it met there.
  const piece = (from: number, to: number): Segment => {
    const { x1, y1, x2, y2 } = segmentSpan(wall, [from, to]);
    return {
      ...(from === 0 ? { x1: wall.x1, y1: wall.y1 } : { x1, y1 }),
      ...(to === 1 ? { x2: wall.x2, y2: wall.y2 } : { x2, y2 }),
    };
  };
  const pieces: Segment[] = [];
  let at = 0;
  for (const [from, to] of [...mergeSpans(spans), [1, 1] as Span]) {
    if ((from - at) * length >= MIN_WALL_PIECE_PX) {
      pieces.push(piece(at, from));
    }
    at = Math.max(at, to);
  }
  return pieces;
}

/** Distance from a point to a polyline given as a flat list x0, y0, x1, y1, ... */
export function distanceToPolyline(px: number, py: number, points: readonly number[]): number {
  if (points.length < 2) {
    return Infinity;
  }
  if (points.length === 2) {
    return Math.hypot(px - points[0], py - points[1]);
  }
  let best = Infinity;
  for (let i = 0; i + 3 < points.length; i += 2) {
    best = Math.min(
      best,
      distanceToSegment(px, py, points[i], points[i + 1], points[i + 2], points[i + 3]),
    );
  }
  return best;
}

/** Shorter pieces of a cut line (in board pixels) are erased too. */
const MIN_CUT_PIECE_PX = 1;
/** A stretch shorter than this (in board pixels) is not cut out: the eraser only grazed the line. */
const MIN_CUT_PX = 0.01;

/** A line cut by the eraser: what is left of it and what goes, each as lines of their own. */
export interface PolylineCut {
  kept: number[][];
  removed: number[][];
}

/** A stretch of a segment, as fractions along it: 0 at its start, 1 at its end. */
export type Span = readonly [from: number, to: number];

/**
 * Cuts everything within {@code reach} of the path out of a line, or null when the path does not touch it. Line and
 * path are flat lists x0, y0, x1, y1, ...; a line of a single point is a dot, which goes whole. Mirrors the server's
 * StrokePieces, which decides what is erased; this one only shows it.
 */
export function cutPolyline(
  points: readonly number[],
  path: readonly number[],
  reach: number,
): PolylineCut | null {
  if (points.length < 2) {
    return null;
  }
  const line = boxOf(points, 0, points.length);
  const bands = stepsOf(path).filter((band) => boxesNear(line, boxOf(band, 0, 4), reach));
  if (!bands.length) {
    return null;
  }
  if (line.left === line.right && line.top === line.bottom) {
    const dot = { x1: points[0], y1: points[1], x2: points[0], y2: points[1] };
    return bands.some((band) => insideBand(dot, band, reach))
      ? { kept: [], removed: [[points[0], points[1]]] }
      : null;
  }
  const kept: number[][] = [];
  const removed: number[][] = [];
  let piece: number[] = [];
  const endPiece = () => {
    if (lengthOf(piece) >= MIN_CUT_PIECE_PX) {
      kept.push(piece);
    }
    piece = [];
  };
  for (let i = 0; i + 3 < points.length; i += 2) {
    const s = { x1: points[i], y1: points[i + 1], x2: points[i + 2], y2: points[i + 3] };
    const keep = (from: number, to: number) => {
      if (!piece.length) {
        piece.push(...pointAlong(s, from));
      }
      piece.push(...pointAlong(s, to));
    };
    let at = 0;
    for (const [from, to] of cutsOf(s, bands, reach)) {
      if (from > at) {
        keep(at, from);
      }
      endPiece();
      if (to > at) {
        removed.push([...pointAlong(s, Math.max(at, from)), ...pointAlong(s, to)]);
        at = to;
      }
    }
    if (at < 1) {
      keep(at, 1);
    }
  }
  endPiece();
  return removed.length ? { kept, removed } : null;
}

/** The steps of a path, each as x1, y1, x2, y2; a path of one point is one step. */
function stepsOf(path: readonly number[]): number[][] {
  if (path.length === 2) {
    return [[...path, ...path]];
  }
  const steps: number[][] = [];
  for (let i = 0; i + 3 < path.length; i += 2) {
    steps.push(path.slice(i, i + 4));
  }
  return steps;
}

/** The stretches of the segment within reach of the bands, in order. */
function cutsOf(s: Segment, bands: readonly number[][], reach: number): Span[] {
  const length = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  const box = boxOf([s.x1, s.y1, s.x2, s.y2], 0, 4);
  return bands
    .filter((band) => boxesNear(box, boxOf(band, 0, 4), reach))
    .map((band) => insideBand(s, band, reach))
    .filter((span) => span !== null)
    .filter(([from, to]) => (to - from) * length >= MIN_CUT_PX)
    .sort((a, b) => a[0] - b[0]);
}

/** The stretches of a wall within {@code reach} of the path (a flat list x0, y0, x1, y1, ...), in order. */
export function wallSpans(wall: Segment, path: readonly number[], reach: number): Span[] {
  return mergeSpans(cutsOf(wall, stepsOf(path), reach));
}

/**
 * The steps of a wall, {@code step} long along its longer axis and ending on multiples of it or at the wall's ends,
 * that the pointer passed while within {@code reach} of the wall, or null if it passed none. The eraser's reach takes
 * no step of its own, so one that only grazes the next step leaves it.
 */
export function wallSteps(
  wall: Segment,
  [x1, y1, x2, y2]: readonly number[],
  reach: number,
  step: number,
): Span | null {
  const near = insideBand({ x1, y1, x2, y2 }, [wall.x1, wall.y1, wall.x2, wall.y2], reach);
  if (!near) {
    return null;
  }
  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return [0, 1];
  }
  const passed = near.map((t) => {
    const [x, y] = pointAlong({ x1, y1, x2, y2 }, t);
    return Math.max(0, Math.min(1, ((x - wall.x1) * dx + (y - wall.y1) * dy) / lengthSquared));
  });
  const [start, along] = Math.abs(dx) >= Math.abs(dy) ? [wall.x1, dx] : [wall.y1, dy];
  const places = passed.map((t) => (start + t * along) / step);
  let first = Math.floor(Math.min(...places) + STEP_SLACK);
  const last = Math.max(first + 1, Math.ceil(Math.max(...places) - STEP_SLACK));
  // Right at the wall's far end there is no step beyond it: the last one is taken.
  if (first * step >= Math.max(start, start + along) - STEP_SLACK) {
    first = last - 2;
  }
  const ends = [first, last]
    .map((place) => Math.max(0, Math.min(1, (place * step - start) / along)))
    .sort((a, b) => a - b);
  return ends[0] < ends[1] ? [ends[0], ends[1]] : null;
}

/** How far (in steps) a place may be off a multiple of the step and still count as on it. */
const STEP_SLACK = 1e-6;

/** The spans in order, those that overlap or meet made one. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const merged: Span[] = [];
  for (const span of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1] + SPAN_SLACK) {
      merged[merged.length - 1] = [last[0], Math.max(last[1], span[1])];
    } else {
      merged.push(span);
    }
  }
  return merged;
}

/** A gap between spans smaller than this (a fraction of the wall) is a rounding error. */
const SPAN_SLACK = 1e-9;

/** The stretch of a segment that a span of it is. */
export function segmentSpan(s: Segment, [from, to]: Span): Segment {
  const [x1, y1] = pointAlong(s, from);
  const [x2, y2] = pointAlong(s, to);
  return { x1, y1, x2, y2 };
}

/**
 * The stretch of the segment within reach of a step of the path, or null. All that is within reach of the step (a
 * circle around each end, and the rectangle between) is convex, so the segment is in it over a single stretch.
 */
function insideBand(s: Segment, [x1, y1, x2, y2]: readonly number[], reach: number): Span | null {
  const start = insideCircle(s, x1, y1, reach);
  if (x1 === x2 && y1 === y2) {
    return start;
  }
  const spans = [
    start,
    insideCircle(s, x2, y2, reach),
    insideRectangle(s, x1, y1, x2, y2, reach),
  ].filter((span) => span !== null);
  return spans.length
    ? [Math.min(...spans.map((span) => span[0])), Math.max(...spans.map((span) => span[1]))]
    : null;
}

function insideCircle(s: Segment, cx: number, cy: number, radius: number): Span | null {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const fx = s.x1 - cx;
  const fy = s.y1 - cy;
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  if (a === 0) {
    return c <= 0 ? [0, 1] : null;
  }
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) {
    return null;
  }
  const root = Math.sqrt(discriminant);
  const from = Math.max(0, (-b - root) / (2 * a));
  const to = Math.min(1, (-b + root) / (2 * a));
  return from > to ? null : [from, to];
}

/** The stretch of the segment beside the step, at most reach from it on either side (Liang-Barsky). */
function insideRectangle(
  s: Segment,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  reach: number,
): Span | null {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  // The segment's start and direction, along the step and across it
  const along = (s.x1 - x1) * ux + (s.y1 - y1) * uy;
  const across = (s.y1 - y1) * ux - (s.x1 - x1) * uy;
  const dAlong = (s.x2 - s.x1) * ux + (s.y2 - s.y1) * uy;
  const dAcross = (s.y2 - s.y1) * ux - (s.x2 - s.x1) * uy;
  let from = 0;
  let to = 1;
  for (const [p, q] of [
    [-dAlong, along],
    [dAlong, length - along],
    [-dAcross, across + reach],
    [dAcross, reach - across],
  ]) {
    if (p === 0) {
      if (q < 0) {
        return null;
      }
    } else if (p < 0) {
      from = Math.max(from, q / p);
    } else {
      to = Math.min(to, q / p);
    }
  }
  return from > to ? null : [from, to];
}

function pointAlong(s: Segment, t: number): [number, number] {
  return [s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t];
}

function lengthOf(points: readonly number[]): number {
  let length = 0;
  for (let i = 0; i + 3 < points.length; i += 2) {
    length += Math.hypot(points[i + 2] - points[i], points[i + 3] - points[i + 1]);
  }
  return length;
}

/** The box around the points of a flat list from index {@code from} up to {@code to}. */
function boxOf(points: readonly number[], from: number, to: number): BoardBox {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let i = from; i + 1 < to; i += 2) {
    box.left = Math.min(box.left, points[i]);
    box.right = Math.max(box.right, points[i]);
    box.top = Math.min(box.top, points[i + 1]);
    box.bottom = Math.max(box.bottom, points[i + 1]);
  }
  return box;
}

function boxesNear(a: BoardBox, b: BoardBox, reach: number): boolean {
  return (
    b.left <= a.right + reach &&
    b.right >= a.left - reach &&
    b.top <= a.bottom + reach &&
    b.bottom >= a.top - reach
  );
}

/** Two letters to show inside a token. */
export function initials(label: string): string {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return '?';
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** The nearest point on the half-square grid (square centers, corners and edge midpoints), squares starting at 0. */
export function snapToHalfSquares(x: number, y: number, square: number): { x: number; y: number } {
  const half = square / 2;
  return { x: Math.round(x / half) * half, y: Math.round(y / half) * half };
}

/** The middle of the square (x, y) lies in, squares starting at 0. */
export function snapToSquareCenters(
  x: number,
  y: number,
  square: number,
): { x: number; y: number } {
  return { x: (Math.floor(x / square) + 0.5) * square, y: (Math.floor(y / square) + 0.5) * square };
}

/**
 * Where tokens may be put down on a map: its own placement, else the campaign's (from before each map had its own),
 * else anywhere.
 */
export function tokenSnapOf(
  map: { tokenSnap?: TokenSnap | null } | null | undefined,
  settings: { tokenSnap?: TokenSnap } | null | undefined,
): TokenSnap {
  return map?.tokenSnap ?? settings?.tokenSnap ?? 'FREE';
}

/**
 * Where a token of {@code size} squares across dragged to (x, y) is put down: where the GM's {@code snap} lets it, as
 * the server does; when tokens go anywhere, on the half-square grid while Alt is held. On the grid a token an even
 * number of squares across goes on the nearest grid corner, so that it covers whole squares, as an odd one does in the
 * middle of a square. On hexes Half acts as Grid (and Alt puts it there too): in the middle of a hex, or one of even
 * size where three hexes meet.
 */
export function tokenDrop(
  x: number,
  y: number,
  snap: TokenSnap,
  alt: boolean,
  square: number,
  size = 1,
  shape: GridShape = 'SQUARES',
): { x: number; y: number } {
  if (isHexes(shape)) {
    return snap === 'FREE' && !alt ? { x, y } : hexSpot(shape, x, y, size);
  }
  if (snap === 'GRID') {
    return footprintSquares(size) % 2 === 0
      ? { x: Math.round(x / square) * square, y: Math.round(y / square) * square }
      : snapToSquareCenters(x, y, square);
  }
  return snap === 'HALF' || alt ? snapToHalfSquares(x, y, square) : { x, y };
}

/**
 * The next whole multiple of {@code step} degrees clockwise ({@code direction} 1) or counterclockwise (-1), so a turn
 * from 12° goes to 15° and then 30°, or back to 0°. Not normalized to 0..360.
 */
export function nextRotationStep(rotation: number, direction: 1 | -1, step: number): number {
  const steps = rotation / step;
  const nearest = Math.round(steps);
  const whole =
    Math.abs(steps - nearest) < 1e-6
      ? nearest
      : direction > 0
        ? Math.floor(steps)
        : Math.ceil(steps);
  return (whole + direction) * step;
}

/**
 * Where an object centered near (x, y) lands when snapped to the grid. Turned by a quarter turn or not at all, its
 * nearest edges are put on grid lines or halfway between them, so a 2 by 1 table covers whole or half squares; turned
 * any other way, its center snaps to half squares. {@code width} and {@code height} are in squares, {@code rotation}
 * in degrees.
 */
export function snapObjectCenter(
  x: number,
  y: number,
  width: number,
  height: number,
  rotation: number,
  square: number,
): { x: number; y: number } {
  const quarterTurns = rotation / 90;
  if (Math.abs(quarterTurns - Math.round(quarterTurns)) > 1e-6) {
    return snapToHalfSquares(x, y, square);
  }
  const sideways = Math.round(quarterTurns) % 2 !== 0;
  const halfWidth = ((sideways ? height : width) * square) / 2;
  const halfHeight = ((sideways ? width : height) * square) / 2;
  const step = square / 2;
  return {
    x: Math.round((x - halfWidth) / step) * step + halfWidth,
    y: Math.round((y - halfHeight) / step) * step + halfHeight,
  };
}

/** An object's place, size and form, as {@link insideObject} and the footprints (object-footprint.ts) need them. */
export interface ObjectFootprint {
  /** The center, in board pixels. */
  x: number;
  y: number;
  /** In squares, before rotation; a round object is {@code width} across. */
  width: number;
  height: number;
  /** Clockwise, in degrees. */
  rotation: number;
  round: boolean;
}

/**
 * Whether the board point (px, py) lies on an object: in its rectangle, turned about its center, or in its disc when
 * it is round. Points on the edge count. {@code square} is the size of a square in board pixels.
 */
export function insideObject(
  object: ObjectFootprint,
  px: number,
  py: number,
  square: number,
): boolean {
  const dx = px - object.x;
  const dy = py - object.y;
  const edge = 1e-9;
  if (object.round) {
    return Math.hypot(dx, dy) <= (object.width * square) / 2 + edge;
  }
  // The point turned back by the object's rotation, so the rectangle lies along the axes.
  const radians = (object.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const along = dx * cos + dy * sin;
  const across = -dx * sin + dy * cos;
  return (
    Math.abs(along) <= (object.width * square) / 2 + edge &&
    Math.abs(across) <= (object.height * square) / 2 + edge
  );
}
