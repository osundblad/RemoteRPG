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
 * How many spots further along the way the straightening tries to go to straight from a spot, at most: far more than an
 * ordinary way has bends, so it only matters in a maze.
 */
export const CUT_REACH = 64;

/**
 * How many shortcuts the straightening checks against the walls, at most, each time it goes over the way: the rest of a
 * way through a big maze stays as found, which still meets no wall, so a drag stays smooth however many bends it has.
 */
export const MAX_CUT_CHECKS = 3000;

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
  const grid = wallGridOf(walls, options.square * 2, options.bounds);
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
 * and what is still too many ends the way where the limit is. A corner is cut only to a spot at most
 * {@link CUT_REACH} further on, and each going over the way checks at most {@link MAX_CUT_CHECKS} cuts.
 */
export function simplified(
  points: BoardPoint[],
  reached: boolean,
  walls: Pick<WallGrid, 'near'>,
  options: WayOptions,
): Way {
  const counted = (way: readonly BoardPoint[]) =>
    pathSquares(way, options.diagonals, options.square, options.shape, options.size).at(-1) ?? 0;
  const clear = (a: BoardPoint, b: BoardPoint) => firstWallHit(a, b, walls.near(a, b)) < 0;
  const pulled = (way: BoardPoint[], keepLength: boolean): BoardPoint[] => {
    const out = [way[0]];
    let checks = 0;
    let i = 0;
    while (i < way.length - 1) {
      // The farthest spot within reach it can go to straight; the next one when none is, or the checks are used up.
      let next = i + 1;
      for (
        let j = Math.min(way.length - 1, i + CUT_REACH);
        j > i + 1 && checks < MAX_CUT_CHECKS;
        j--
      ) {
        checks++;
        if (
          clear(way[i], way[j]) &&
          (!keepLength || counted([way[i], way[j]]) <= counted(way.slice(i, j + 1)) + SAME)
        ) {
          next = j;
          break;
        }
      }
      out.push(way[next]);
      i = next;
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

/** The grids made of each array of walls, so a drag does not make one again on every move while the walls stay. */
const grids = new WeakMap<readonly Segment[], WallGrid>();

/**
 * The walls in cells of {@code cell} board pixels over {@code bounds}: the grid made of this very array of walls when
 * its cells and board are the same, otherwise a new one. The walls are taken as they are, so an array changed in place
 * after a grid was made of it is not seen; the board's state gives a new array whenever its walls change.
 */
export function wallGridOf(walls: readonly Segment[], cell: number, bounds: BoardBounds): WallGrid {
  const made = grids.get(walls);
  if (made?.fits(cell, bounds)) {
    return made;
  }
  const grid = new WallGrid(walls, cell, bounds);
  grids.set(walls, grid);
  return grid;
}

/**
 * The walls in cells of the board, so a step looks only at the walls near it. A wall is in each cell its segment comes
 * within a pixel of (found column by column along it), only as far as the board and a cell round it go, so a wall
 * reaching far off the board costs no more than one across it. A way is checked against the walls of the cells it comes
 * within a pixel of in turn, or against all of them when it leaves the board and the cell round it.
 */
export class WallGrid {
  /** How many walls the cells hold, a wall counted once for each cell it is in. */
  readonly entries: number;
  /** The walls of each cell, by its column plus its row times {@link columns}. */
  private readonly cells = new Map<number, Segment[]>();
  /** The cells a way asks for, kept from one way to the next. */
  private readonly keys: number[] = [];
  private readonly minX: number;
  private readonly minY: number;
  private readonly maxX: number;
  private readonly maxY: number;
  private readonly columns: number;
  private readonly rows: number;

  /**
   * @param walls the walls
   * @param cell a cell's width and height, in board pixels
   * @param bounds the board: the cells cover it and a cell round it
   */
  constructor(
    private readonly walls: readonly Segment[],
    private readonly cell: number,
    private readonly bounds: BoardBounds,
  ) {
    this.minX = bounds.x - cell;
    this.minY = bounds.y - cell;
    this.maxX = bounds.x + bounds.width + cell;
    this.maxY = bounds.y + bounds.height + cell;
    this.columns = Math.max(1, Math.ceil((this.maxX - this.minX) / cell));
    this.rows = Math.max(1, Math.ceil((this.maxY - this.minY) / cell));
    let entries = 0;
    const keys: number[] = [];
    for (const wall of walls) {
      const part = clip(wall, this.minX, this.minY, this.maxX, this.maxY);
      if (!part) {
        continue; // off the board and the cell round it
      }
      keys.length = 0;
      this.cellsAlong(part[0], part[1], part[2], part[3], keys);
      for (const key of keys) {
        const list = this.cells.get(key);
        if (list) {
          list.push(wall);
        } else {
          this.cells.set(key, [wall]);
        }
      }
      entries += keys.length;
    }
    this.entries = entries;
  }

  /** Whether this grid has cells of {@code cell} board pixels over {@code bounds}. */
  fits(cell: number, bounds: BoardBounds): boolean {
    const b = this.bounds;
    return (
      cell === this.cell &&
      bounds.x === b.x &&
      bounds.y === b.y &&
      bounds.width === b.width &&
      bounds.height === b.height
    );
  }

  /** The walls that may meet the way from {@code a} to {@code b}. */
  near(a: BoardPoint, b: BoardPoint): readonly Segment[] {
    if (
      Math.min(a.x, b.x) - 1 < this.minX ||
      Math.min(a.y, b.y) - 1 < this.minY ||
      Math.max(a.x, b.x) + 1 > this.maxX ||
      Math.max(a.y, b.y) + 1 > this.maxY
    ) {
      return this.walls; // off the cells, where the parts of walls left out of them may be
    }
    const keys = this.keys;
    keys.length = 0;
    const c0 = this.column(Math.min(a.x, b.x) - 1);
    const c1 = this.column(Math.max(a.x, b.x) + 1);
    const r0 = this.row(Math.min(a.y, b.y) - 1);
    const r1 = this.row(Math.max(a.y, b.y) + 1);
    if ((c1 - c0 + 1) * (r1 - r0 + 1) <= 4) {
      // A step of the search: the few cells of its box, without walking along it.
      for (let c = c0; c <= c1; c++) {
        for (let r = r0; r <= r1; r++) {
          keys.push(c + r * this.columns);
        }
      }
    } else {
      this.cellsAlong(a.x, a.y, b.x, b.y, keys);
    }
    // Most ways come near the walls of one cell only: those are given as they are, without going through a set.
    let only: Segment[] | undefined;
    let found: Set<Segment> | undefined;
    for (const key of keys) {
      const list = this.cells.get(key);
      if (!list || list === only) {
        continue;
      }
      if (!only) {
        only = list;
        continue;
      }
      found ??= new Set(only);
      for (const w of list) {
        found.add(w);
      }
    }
    return found ? [...found] : (only ?? NO_SEGMENTS);
  }

  /**
   * Adds to {@code keys} each cell the segment, inside the cells, comes within a pixel of: column by column, the rows
   * its part in the column (and a pixel on either side) spans, with a pixel more above and below.
   */
  private cellsAlong(ax: number, ay: number, bx: number, by: number, keys: number[]): void {
    if (ax > bx) {
      [ax, ay, bx, by] = [bx, by, ax, ay];
    }
    const { cell, minX } = this;
    const slope = bx === ax ? 0 : (by - ay) / (bx - ax);
    for (let c = this.column(ax - 1), last = this.column(bx + 1); c <= last; c++) {
      const lo = Math.max(ax, minX + c * cell - 1);
      const hi = Math.max(lo, Math.min(bx, minX + (c + 1) * cell + 1));
      // Where the segment is at both sides of its part in the column; a segment straight down is all in one.
      const y1 = bx === ax ? ay : ay + slope * (lo - ax);
      const y2 = bx === ax ? by : ay + slope * (hi - ax);
      for (
        let r = this.row(Math.min(y1, y2) - 1), end = this.row(Math.max(y1, y2) + 1);
        r <= end;
        r++
      ) {
        keys.push(c + r * this.columns);
      }
    }
  }

  /** The column of the cells at {@code x}, the first or the last for one off them. */
  private column(x: number): number {
    return Math.min(this.columns - 1, Math.max(0, Math.floor((x - this.minX) / this.cell)));
  }

  /** The row of the cells at {@code y}, the first or the last for one off them. */
  private row(y: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.minY) / this.cell)));
  }
}

/** No walls. */
const NO_SEGMENTS: readonly Segment[] = [];

/**
 * The part of the segment inside the rectangle, as {@code [x1, y1, x2, y2]}; null when none of it is (Liang and
 * Barsky's clipping).
 */
function clip(
  { x1, y1, x2, y2 }: Segment,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ]) {
    if (p === 0) {
      if (q < 0) {
        return null; // alongside the rectangle, outside it
      }
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) {
        return null;
      }
      t0 = Math.max(t0, t);
    } else {
      if (t < t0) {
        return null;
      }
      t1 = Math.min(t1, t);
    }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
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
