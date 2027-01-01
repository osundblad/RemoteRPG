import type { Wall, WallSegment } from '../core/models';
import type { Point } from '../core/point';
import { straightWalls, wallPoints } from '../core/walls';
import type { Segment } from './geometry';
import { newWallPieces } from './pixi/wall-shapes';

/**
 * What becomes of a wall drawn freehand as it is let go of: its shaking evened out, its loops taken away and its points
 * thinned, so that it is one wall of a few straight lines that looks as it was drawn.
 */

/** What an end of a line drawn is put on. */
export interface Anchor {
  point: Point;
  /** Whether that is somewhere along a wall, rather than a wall's end or the line's own start. */
  along: boolean;
  /**
   * How near it the line is taken to have arrived, in board pixels: what is drawn there goes, as the pointer may have gone
   * past it and back.
   */
  reach: number;
}

/** The most points a finished line has: the server takes 500 between a wall's ends. */
export const MAX_LINE_POINTS = 502;
/** A loop counts as a ring drawn on purpose when the line goes on past the crossing, either way, no more than this part of it. */
const RING_ENDS = 1 / 4;
/**
 * How far past a wall a line that ends along it goes, in board pixels. Right on it, rounding could leave a gap to see
 * through; a whole pixel would be seen from the wall's other side.
 */
const PAST_WALL = 0.5;
/** How often the shaking of the hand is evened out. */
const SMOOTHINGS = 2;

/**
 * The line to make a wall of: {@code stroke} as it was drawn, from {@code start} and to {@code end} where those are
 * given. It stays within about {@code tolerance} (board pixels) of what was drawn; a line of very many points is
 * thinned more, rather than refused. Loops are taken away ({@link withoutLoops}). Empty when it is no line at all.
 */
export function finishedLine(
  stroke: readonly Point[],
  start: Anchor | null,
  end: Anchor | null,
  tolerance: number,
): Point[] {
  let drawn = [...stroke];
  if (start) {
    drawn = [start.point, ...afterLeaving(drawn, start)];
  }
  if (end) {
    drawn = [...afterLeaving(drawn.reverse(), end).reverse(), end.point];
  }
  if (drawn.length < 2) {
    return [];
  }
  const closes = drawn.length > 3 && same(drawn[0], drawn[drawn.length - 1]);
  const even = thinned(evened(drawn, tolerance), tolerance / 4);
  const loopless = withoutLoops(even);
  const closed = closes || same(loopless[0], loopless[loopless.length - 1]);
  let line = thinned(loopless, tolerance);
  for (let t = tolerance * 1.5; line.length > MAX_LINE_POINTS; t *= 1.5) {
    line = thinned(loopless, t);
  }
  // Thinned, two stretches that ran close to each other may cross
  line = closed ? ringWithoutLoops(line.slice(0, -1)) : lineWithoutLoops(line);
  if (!closed) {
    line = pastWalls(line, start, end);
  }
  line = line.map(({ x, y }) => ({ x: round(x), y: round(y) }));
  line = line.filter((p, i) => i === 0 || !same(p, line[i - 1]));
  return line.length < 2 ? [] : line;
}

/** How long a line is. */
export function lengthOf(line: readonly Point[]): number {
  return line.reduce((sum, p, i) => (i ? sum + distance(line[i - 1], p) : 0), 0);
}

/**
 * A line without its loops. Where it crosses itself and runs on, the loop goes and it runs on through the crossing. A
 * line that is one ring, with only short ends past the crossing, is that ring: closed there, its ends cut off. Such a
 * ring ends on the point it starts from, as does one given that way.
 */
export function withoutLoops(line: readonly Point[]): Point[] {
  const ring = ringOf(line);
  return ring ? ringWithoutLoops(ring) : lineWithoutLoops(line);
}

/** The corners of the ring the line is, each once; null when it is none. */
function ringOf(line: readonly Point[]): Point[] | null {
  const last = line.length - 1;
  if (last < 3) {
    return null;
  }
  if (same(line[0], line[last])) {
    return line.slice(0, -1);
  }
  const at = [0];
  line.forEach((p, i) => i && at.push(at[i - 1] + distance(line[i - 1], p)));
  const whole = at[last];
  // Neither end is longer than this part of the whole line, when neither is longer than RING_ENDS of the ring
  const most = (whole * RING_ENDS) / (1 + RING_ENDS);
  let ring: Point[] | null = null;
  let longest = 0;
  for (let i = 0; i < last && at[i] <= most; i++) {
    for (let j = last - 1; j > i + 1 && whole - at[j + 1] <= most; j--) {
      const crossing = crossingOf(line[i], line[i + 1], line[j], line[j + 1]);
      if (!crossing) {
        continue;
      }
      const from = at[i] + distance(line[i], crossing.point);
      const to = at[j] + distance(line[j], crossing.point);
      const length = to - from;
      if (length > longest && Math.max(from, whole - to) <= length * RING_ENDS) {
        longest = length;
        ring = distinct([crossing.point, ...line.slice(i + 1, j + 1)]);
      }
    }
  }
  return ring && ring.length >= 3 ? ring : null;
}

/** An open line, cut back to each place where it crosses itself as it gets there, and going on from it. */
function lineWithoutLoops(line: readonly Point[]): Point[] {
  const kept: Point[] = [line[0]];
  for (const p of line.slice(1)) {
    for (;;) {
      const from = kept[kept.length - 1];
      let first: { t: number; point: Point; line: number } | null = null;
      for (let k = 0; k + 2 < kept.length; k++) {
        const crossing = crossingOf(from, p, kept[k], kept[k + 1]);
        if (crossing && crossing.t > 1e-9 && (!first || crossing.t < first.t)) {
          first = { ...crossing, line: k };
        }
      }
      if (!first) {
        break;
      }
      kept.length = first.line + 1;
      if (!same(kept[first.line], first.point)) {
        kept.push(first.point);
      }
    }
    if (!same(kept[kept.length - 1], p)) {
      kept.push(p);
    }
  }
  return kept;
}

/**
 * A ring (each corner once) without what crosses over: of the two ways round from a crossing back to it, the shorter
 * goes. Ends on the point it starts from.
 */
function ringWithoutLoops(ring: readonly Point[]): Point[] {
  let corners = [...ring];
  for (let crossing = ringCrossing(corners); crossing; crossing = ringCrossing(corners)) {
    const { i, j, point } = crossing;
    const inner = [point, ...corners.slice(i + 1, j + 1)];
    const outer = [point, ...corners.slice(j + 1), ...corners.slice(0, i + 1)];
    corners = lengthOf([...inner, point]) > lengthOf([...outer, point]) ? inner : outer;
  }
  return corners.length ? [...corners, corners[0]] : [];
}

/** Two sides of a ring that meet without being neighbors, each by its first corner, and where they do. */
function ringCrossing(ring: readonly Point[]): { i: number; j: number; point: Point } | null {
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) {
        continue;
      }
      const crossing = crossingOf(ring[i], ring[i + 1], ring[j], ring[(j + 1) % n]);
      if (crossing) {
        return { i, j, point: crossing.point };
      }
    }
  }
  return null;
}

/** Where the lines a-b and c-d cross, and how far along a-b (0 to 1); null if nowhere, or when they run the same way. */
function crossingOf(a: Point, b: Point, c: Point, d: Point): { t: number; point: Point } | null {
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  ) {
    return null;
  }
  const [abx, aby, cdx, cdy] = [b.x - a.x, b.y - a.y, d.x - c.x, d.y - c.y];
  const turn = abx * cdy - aby * cdx;
  if (Math.abs(turn) < 1e-9) {
    return null;
  }
  const t = ((c.x - a.x) * cdy - (c.y - a.y) * cdx) / turn;
  const u = ((c.x - a.x) * aby - (c.y - a.y) * abx) / turn;
  return t < 0 || t > 1 || u < 0 || u > 1
    ? null
    : { t, point: { x: a.x + abx * t, y: a.y + aby * t } };
}

/** The line from where it has left the anchor it starts on. */
function afterLeaving(line: readonly Point[], { point, reach }: Anchor): Point[] {
  const first = line.findIndex((p) => distance(point, p) > reach);
  return first < 0 ? [] : line.slice(first);
}

/** The line with each point between its ends moved toward the middle of its neighbors, at most {@code most} in all. */
function evened(line: readonly Point[], most: number): Point[] {
  let points = [...line];
  for (let round = 0; round < SMOOTHINGS; round++) {
    points = points.map((p, i) => {
      if (i === 0 || i === points.length - 1) {
        return p;
      }
      const [before, after] = [points[i - 1], points[i + 1]];
      const dx = (before.x + after.x - 2 * p.x) / 4;
      const dy = (before.y + after.y - 2 * p.y) / 4;
      const part = Math.min(1, most / SMOOTHINGS / (Math.hypot(dx, dy) || 1));
      return { x: p.x + dx * part, y: p.y + dy * part };
    });
  }
  return points;
}

/** The fewest of the line's points that keep it within {@code tolerance} of it (Ramer, Douglas and Peucker's way). */
function thinned(line: readonly Point[], tolerance: number): Point[] {
  const keep = new Set([0, line.length - 1]);
  const stretches: [number, number][] = [[0, line.length - 1]];
  for (let stretch = stretches.pop(); stretch; stretch = stretches.pop()) {
    const [from, to] = stretch;
    let farthest = -1;
    let off = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distance(line[i], nearestOn(line[from], line[to], line[i]));
      if (d > off) {
        farthest = i;
        off = d;
      }
    }
    if (farthest >= 0) {
      keep.add(farthest);
      stretches.push([from, farthest], [farthest, to]);
    }
  }
  return line.filter((_, i) => keep.has(i));
}

/** The line with an end that is somewhere along a wall taken a hair past it, the way the line goes. */
function pastWalls(line: readonly Point[], start: Anchor | null, end: Anchor | null): Point[] {
  const longer = [...line];
  const past = (at: number, from: number) => {
    const [p, q] = [longer[at], longer[from]];
    const length = distance(p, q);
    if (length > 0) {
      const part = PAST_WALL / length;
      longer[at] = { x: p.x + (p.x - q.x) * part, y: p.y + (p.y - q.y) * part };
    }
  };
  if (longer.length > 1 && start?.along) {
    past(0, 1);
  }
  if (longer.length > 1 && end?.along) {
    past(longer.length - 1, longer.length - 2);
  }
  return longer;
}

/**
 * The line as the walls to make: one, or, where it runs along doors, windows or secret doors already there, one on each
 * side of them, as any wall drawn across them (see {@link newWallPieces}).
 */
export function wallsOfLine(line: readonly Point[], walls: readonly Wall[]): WallSegment[] {
  const lines: Segment[] = line
    .slice(1)
    .map((p, i) => ({ x1: line[i].x, y1: line[i].y, x2: p.x, y2: p.y }));
  const runs: number[][] = [];
  for (const { x1, y1, x2, y2 } of newWallPieces(lines, walls)) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 2] === x1 && run[run.length - 1] === y1) {
      run.push(x2, y2);
    } else {
      runs.push([x1, y1, x2, y2]);
    }
  }
  // A ring cut open by a door goes on over the point it was drawn from
  const [first, last] = [runs[0], runs[runs.length - 1]];
  if (runs.length > 1 && last[last.length - 2] === first[0] && last[last.length - 1] === first[1]) {
    runs[0] = [...last, ...first.slice(2)];
    runs.pop();
  }
  return runs.map((run) => {
    const bends = run.slice(2, -2);
    const [x2, y2] = run.slice(-2);
    return { x1: run[0], y1: run[1], x2, y2, ...(bends.length && { bends }) };
  });
}

/** The point of the line a-b nearest to {@code p}. */
function nearestOn(a: Point, b: Point, p: Point): Point {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const squared = dx * dx + dy * dy;
  const t = squared ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared : 0;
  const along = Math.min(1, Math.max(0, t));
  return { x: a.x + dx * along, y: a.y + dy * along };
}

/** The point on a wall nearest to {@code p}, within {@code reach} of it; null when there is none. */
export function nearestOnWall(walls: readonly Wall[], p: Point, reach: number): Point | null {
  let nearest: Point | null = null;
  let away = reach;
  for (const w of straightWalls(walls)) {
    const point = nearestOn({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }, p);
    const d = distance(point, p);
    if (d <= away) {
      nearest = point;
      away = d;
    }
  }
  return nearest;
}

/** How near a wall (board pixels) another's end is taken to be on it. */
const ON_WALL = 1.5;

/** The ends of walls, doors and windows that are on no other wall, and on no other part of their own. */
export function looseEnds(walls: readonly Wall[]): Point[] {
  const lines = straightWalls(walls);
  return walls.flatMap((wall) => {
    const points = wallPoints(wall);
    const n = points.length;
    const start = { x: points[0], y: points[1] };
    const end = { x: points[n - 2], y: points[n - 1] };
    if (same(start, end)) {
      return [];
    }
    return [start, end].filter(
      (p) =>
        !lines.some((l) => {
          const own = l.id === wall.id && (isEnd(l.x1, l.y1, p) || isEnd(l.x2, l.y2, p));
          return !own && isNear(l, p);
        }),
    );
  });
}

function isEnd(x: number, y: number, p: Point): boolean {
  return x === p.x && y === p.y;
}

function isNear(l: Segment, p: Point): boolean {
  return (
    p.x >= Math.min(l.x1, l.x2) - ON_WALL &&
    p.x <= Math.max(l.x1, l.x2) + ON_WALL &&
    p.y >= Math.min(l.y1, l.y2) - ON_WALL &&
    p.y <= Math.max(l.y1, l.y2) + ON_WALL &&
    distance(p, nearestOn({ x: l.x1, y: l.y1 }, { x: l.x2, y: l.y2 }, p)) <= ON_WALL
  );
}

function distinct(points: readonly Point[]): Point[] {
  return points.filter((p, i) => i === 0 || !same(p, points[i - 1]));
}

/** Two decimals, as the server keeps a wall's points. */
function round(v: number): number {
  return Math.round(v * 100) / 100;
}

function same(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
