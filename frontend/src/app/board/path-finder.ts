import { HEX_ROW, HEX_WIDTH, isHexes } from '../core/hexes';
import type { Wall } from '../core/models';
import type { Diagonals } from '../core/models/distances';
import type { GridShape } from '../core/models/session';
import { type BoardPoint, pathSquares } from './distances';
import type { Segment } from './geometry';
import { firstWallHit } from './wall-stop';

/**
 * The shortest way for a dragged token round the walls the player knows of, found with A*. It goes from the token's
 * spot by whole steps of the grid (the 8 squares around on a square grid, the 6 hexes around on hexes), so every spot
 * on the way is one the token may land on, whatever its size; a step is open when the server's wall rule
 * ({@link firstWallHit}) lets a token go straight along it, so the server, which checks the way against every wall,
 * agrees with each step unless a wall the player does not know of is in it.
 */

/** A rectangle of the board, in board pixels. */
export interface BoardBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the way is found on. */
export interface WayOptions {
  /** Whether the grid is squares or hexes. */
  shape: GridShape;
  /** How the campaign counts diagonal steps: the way is the shortest as they count. */
  diagonals: Diagonals;
  /** A square's (or hex's) width in board pixels. */
  square: number;
  /** The token's size in squares across, for counting its way as the distance shown does. */
  size: number;
  /** The board: the way stays on it. */
  bounds: BoardBounds;
  /**
   * Where the token lands put down at a point: the map's placement, kept on the board. Each spot of the way is one it
   * gives, as the server puts each waypoint where the placement says.
   */
  place: (x: number, y: number) => BoardPoint;
  /** How many spots it looks at before it gives up and goes as near as it got (default {@link MAX_SPOTS}). */
  maxSpots?: number;
  /** At most how many spots the way may go by between its ends (default no limit). */
  maxVia?: number;
  /**
   * Whether the way goes by half squares (half hexes), from the one nearest the start, with the bits from the start to
   * it and from the last to the goal straight: where tokens land anywhere, or on half squares.
   */
  halfSteps?: boolean;
}

/** A way found. */
export interface Way {
  /** The spots it goes by, in order, without where it starts and where it ends. */
  via: BoardPoint[];
  /** Where it ends: where the token was meant to go, or, when it cannot get there, the spot nearest it can reach. */
  end: BoardPoint;
  /** Whether it gets to where the token was meant to go. */
  reached: boolean;
}

/** How many spots a search looks at, at most, so a drag stays smooth on a big map. */
export const MAX_SPOTS = 12000;

/** How much the straight length adds to a step's cost: among ways equally long as the game counts, the straightest. */
const STRAIGHTNESS = 1e-4;

/** How near two costs must be to count as the same. */
const SAME = 1e-9;

/**
 * The first of {@code walls} a token going straight from {@code from} to {@code to} meets, by the server's rule
 * ({@link firstWallHit}); null when it meets none.
 */
export function firstWallOnWay(
  from: BoardPoint,
  to: BoardPoint,
  walls: readonly Wall[],
): Wall | null {
  let first: Wall | null = null;
  let at = Infinity;
  for (const wall of walls) {
    const t = firstWallHit(from, to, [wall]);
    if (t >= 0 && t < at) {
      at = t;
      first = wall;
    }
  }
  return first;
}

/**
 * Whether a wall is one a player means to stop at rather than go round: a closed door, or a secret door found and
 * closed. A token dragged at it stops there, so it can be opened.
 */
export function isClosedDoor(wall: Wall): boolean {
  return (
    (wall.kind === 'DOOR' || (wall.kind === 'SECRET_DOOR' && !!wall.revealed)) && !wall.doorOpen
  );
}

/**
 * The shortest way from {@code from} to {@code to} (both spots the token may land on) that meets none of
 * {@code walls}, as the campaign counts the distance; when there is none, or the search gives up, the way to the spot
 * nearest {@code to} that it can reach. Straight stretches are drawn as one, and a corner is cut where that is no
 * longer, so the way goes by as few spots as it can.
 */
export function findWay(
  from: BoardPoint,
  to: BoardPoint,
  walls: readonly Segment[],
  options: WayOptions,
): Way {
  const grid = new WallGrid(walls, options.square * 2);
  const steps = stepsOf(options.shape, options.halfSteps ? options.square / 2 : options.square);
  const longest = Math.max(...steps.map(([, , d]) => Math.hypot(d.x, d.y)));
  const anchor = options.halfSteps ? halfSquare(from, options) : options.place(from.x, from.y);
  const cost = costOf(options);
  const open = (a: BoardPoint, b: BoardPoint) => firstWallHit(a, b, grid.near(a, b)) < 0;
  const onBoard = (p: BoardPoint) =>
    p.x >= options.bounds.x &&
    p.y >= options.bounds.y &&
    p.x <= options.bounds.x + options.bounds.width &&
    p.y <= options.bounds.y + options.bounds.height;

  // Spots are named by how many steps of each kind they are from the anchor; "S" is where it starts and "G" the goal.
  const spots = new Map<string, Spot>();
  const start: Spot = { key: 'S', at: from, g: 0, h: cost(from, to), previous: null, done: false };
  spots.set('S', start);
  const heap = new MinHeap<Spot>();
  heap.push(start, start.h);
  let best = start;
  let looked = 0;
  const maxSpots = options.maxSpots ?? MAX_SPOTS;

  const offer = (key: string, at: BoardPoint, from: Spot) => {
    const g = from.g + cost(from.at, at);
    let spot = spots.get(key);
    if (spot && (spot.done || spot.g <= g + SAME)) {
      return;
    }
    if (!spot) {
      spot = { key, at, g, h: key === 'G' ? 0 : cost(at, to), previous: from, done: false };
      spots.set(key, spot);
    } else {
      spot.g = g;
      spot.previous = from;
    }
    heap.push(spot, spot.g + spot.h);
  };

  while (heap.size > 0 && looked < maxSpots) {
    const spot = heap.pop()!;
    if (spot.done) {
      continue; // an older, dearer entry of a spot already settled
    }
    spot.done = true;
    looked++;
    if (spot.key === 'G') {
      return simplified(path(spot), true, grid, options);
    }
    if (spot.h < best.h - SAME || (Math.abs(spot.h - best.h) <= SAME && spot.g < best.g)) {
      best = spot;
    }
    if (Math.hypot(to.x - spot.at.x, to.y - spot.at.y) <= longest + 1 && open(spot.at, to)) {
      offer('G', to, spot);
    }
    const [i0, j0] = spot.key === 'S' ? [0, 0] : spot.key.split(',').map(Number);
    if (spot.key === 'S' && (anchor.x !== from.x || anchor.y !== from.y) && open(from, anchor)) {
      offer('0,0', anchor, spot); // a token off its placement's spots starts on the nearest
    }
    for (const [di, dj] of steps) {
      const i = i0 + di;
      const j = j0 + dj;
      const raw = {
        x: anchor.x + i * steps[0][2].x + j * steps[1][2].x,
        y: anchor.y + i * steps[0][2].y + j * steps[1][2].y,
      };
      const at = options.place(raw.x, raw.y);
      if (!onBoard(raw) || Math.hypot(at.x - raw.x, at.y - raw.y) > 1 || !open(spot.at, at)) {
        continue; // off the board (the placement kept it on), or a wall in the way
      }
      offer(`${i},${j}`, at, spot);
    }
  }
  return simplified(path(best), false, grid, options);
}

/**
 * The half square nearest {@code p} where tokens land anywhere (on hexes, where it starts: half hexes are a lattice from
 * any point), as the placement keeps it on the board.
 */
function halfSquare(p: BoardPoint, options: WayOptions): BoardPoint {
  if (isHexes(options.shape)) {
    return options.place(p.x, p.y);
  }
  const half = options.square / 2;
  return options.place(Math.round(p.x / half) * half, Math.round(p.y / half) * half);
}

/** A spot the search reached: where, how far it is from the start ({@code g}) and at least to the goal ({@code h}). */
interface Spot {
  key: string;
  at: BoardPoint;
  g: number;
  h: number;
  previous: Spot | null;
  done: boolean;
}

/** The spots from the start to {@code end}, in order. */
function path(end: Spot): BoardPoint[] {
  const points: BoardPoint[] = [];
  for (let s: Spot | null = end; s; s = s.previous) {
    points.push(s.at);
  }
  return points.reverse();
}

/**
 * The steps of the grid: how many of the first two kinds each is ({@code [di, dj]}), and how far it goes. The first
 * two are the lattice's axes, so a spot {@code (i, j)} lies at the anchor plus i of the first and j of the second.
 */
function stepsOf(shape: GridShape, square: number): [number, number, BoardPoint][] {
  if (isHexes(shape)) {
    const flat = shape === 'HEX_FLAT';
    const scale = square / HEX_WIDTH;
    const xy = (x: number, y: number): BoardPoint =>
      flat ? { x: y * scale, y: x * scale } : { x: x * scale, y: y * scale };
    const u = xy(HEX_WIDTH, 0);
    const v = xy(HEX_WIDTH / 2, HEX_ROW);
    return [
      [1, 0, u],
      [0, 1, v],
      [-1, 0, { x: -u.x, y: -u.y }],
      [0, -1, { x: -v.x, y: -v.y }],
      [1, -1, { x: u.x - v.x, y: u.y - v.y }],
      [-1, 1, { x: v.x - u.x, y: v.y - u.y }],
    ];
  }
  const steps: [number, number, BoardPoint][] = [
    [1, 0, { x: square, y: 0 }],
    [0, 1, { x: 0, y: square }],
  ];
  for (const [di, dj] of [
    [-1, 0],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    steps.push([di, dj, { x: di * square, y: dj * square }]);
  }
  return steps;
}

/**
 * The cost of going straight between two points, as the campaign counts it, plus a little for the straight length:
 * squares, with diagonals as the rule counts them on average (1, 1.5 or the real length); hexes by their width. It is
 * a distance (it never makes a detour cheaper), so it also serves as A*'s estimate of what is left.
 */
function costOf(options: WayOptions): (a: BoardPoint, b: BoardPoint) => number {
  const { square, diagonals, shape } = options;
  return (a, b) => {
    const dx = Math.abs(b.x - a.x) / square;
    const dy = Math.abs(b.y - a.y) / square;
    const straight = Math.hypot(dx, dy);
    if (isHexes(shape)) {
      return straight * (1 + STRAIGHTNESS);
    }
    const long = Math.max(dx, dy);
    const short = Math.min(dx, dy);
    const game =
      diagonals === 'TRUE_DISTANCE'
        ? straight
        : diagonals === 'ALTERNATE'
          ? long + short / 2
          : long;
    return game + straight * STRAIGHTNESS;
  };
}

/**
 * The way through {@code points} with as few spots as it can: a spot in a straight stretch goes, and so does a corner
 * that can be cut, the token going straight past it without meeting a wall and the way not counting longer for it.
 * With {@link WayOptions.maxVia} set and the way still going by more spots, corners are cut however long that counts,
 * and what is still too many ends the way where the limit is.
 */
function simplified(
  points: BoardPoint[],
  reached: boolean,
  walls: WallGrid,
  options: WayOptions,
): Way {
  const counted = (way: readonly BoardPoint[]) =>
    pathSquares(way, options.diagonals, options.square, options.shape, options.size).at(-1) ?? 0;
  const clear = (a: BoardPoint, b: BoardPoint) => firstWallHit(a, b, walls.near(a, b)) < 0;
  const pulled = (way: BoardPoint[], keepLength: boolean): BoardPoint[] => {
    const out = [way[0]];
    let i = 0;
    while (i < way.length - 1) {
      let j = way.length - 1;
      for (; j > i + 1; j--) {
        if (
          clear(way[i], way[j]) &&
          (!keepLength || counted([way[i], way[j]]) <= counted(way.slice(i, j + 1)) + SAME)
        ) {
          break;
        }
      }
      out.push(way[j]);
      i = j;
    }
    return out;
  };
  let way = pulled(withoutStraights(points), true);
  const limit = options.maxVia;
  if (limit !== undefined && way.length - 2 > limit) {
    way = pulled(way, false);
    if (way.length - 2 > limit) {
      way = way.slice(0, limit + 2);
      reached = false;
    }
  }
  const end = way[way.length - 1];
  return { via: way.slice(1, -1), end, reached };
}

/** The points without those in the middle of a straight stretch. */
function withoutStraights(points: readonly BoardPoint[]): BoardPoint[] {
  const out: BoardPoint[] = [];
  for (const p of points) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (a && b && Math.abs((b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x)) < SAME) {
      out[out.length - 1] = p; // b lies on the straight line from a to p
    } else {
      out.push(p);
    }
  }
  return out;
}

/**
 * The walls in cells of the board, so a step looks only at the walls near it: a wall is in every cell its bounding box
 * touches, and a step (shorter than a cell) at those of the cells its own box touches.
 */
class WallGrid {
  private readonly cells = new Map<string, Segment[]>();

  constructor(
    walls: readonly Segment[],
    private readonly cell: number,
  ) {
    for (const wall of walls) {
      this.each(wall.x1, wall.y1, wall.x2, wall.y2, (key) => {
        const list = this.cells.get(key);
        if (list) {
          list.push(wall);
        } else {
          this.cells.set(key, [wall]);
        }
      });
    }
  }

  /** The walls that may meet the way from {@code a} to {@code b}. */
  near(a: BoardPoint, b: BoardPoint): Segment[] {
    const found = new Set<Segment>();
    this.each(a.x, a.y, b.x, b.y, (key) => this.cells.get(key)?.forEach((w) => found.add(w)));
    return [...found];
  }

  private each(x1: number, y1: number, x2: number, y2: number, visit: (key: string) => void): void {
    // One pixel more on each side, for walls that only come within touching distance.
    const c0 = Math.floor((Math.min(x1, x2) - 1) / this.cell);
    const c1 = Math.floor((Math.max(x1, x2) + 1) / this.cell);
    const r0 = Math.floor((Math.min(y1, y2) - 1) / this.cell);
    const r1 = Math.floor((Math.max(y1, y2) + 1) / this.cell);
    for (let c = c0; c <= c1; c++) {
      for (let r = r0; r <= r1; r++) {
        visit(`${c},${r}`);
      }
    }
  }
}

/** A binary heap that gives back the item of the lowest priority first. */
export class MinHeap<T> {
  private readonly items: { item: T; priority: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: T, priority: number): void {
    const items = this.items;
    const node = { item, priority };
    let i = items.length;
    items.push(node);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].priority <= priority) {
        break;
      }
      items[i] = items[parent];
      i = parent;
    }
    items[i] = node;
  }

  /** The item of the lowest priority, taken out; undefined when there is none. */
  pop(): T | undefined {
    const items = this.items;
    if (!items.length) {
      return undefined;
    }
    const top = items[0].item;
    const last = items.pop()!;
    if (items.length) {
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let least = i;
        const at = (k: number) => (k === i ? last.priority : items[k].priority);
        if (left < items.length && items[left].priority < at(least)) {
          least = left;
        }
        if (right < items.length && items[right].priority < at(least)) {
          least = right;
        }
        if (least === i) {
          break;
        }
        items[i] = items[least];
        i = least;
      }
      items[i] = last;
    }
    return top;
  }
}
