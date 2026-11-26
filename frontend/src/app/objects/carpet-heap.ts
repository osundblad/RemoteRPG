import { between, random, warp } from './noise';
import { Fold, foldCorner, pastFold, turnedOver } from './carpet-fold';
import { carpetBody, CarpetBody, inside } from './carpet-shape';
import type { Carpet } from './carpets';

/**
 * A carpet thrown down in a heap: the carpet, larger than the heap, folded over itself until it lies within it, and at
 * each point which layer of it is on top.
 */

/**
 * How a carpet thrown in a heap lies: the carpet itself, half as large again as the heap's picture, folded over itself a
 * few times, each fold turning in the part reaching furthest past the picture (about the middle, its line turned a
 * little any way), until it lies within the picture; seen through a gentle bend, so no fold or edge is ruled straight.
 */
export interface Heap {
  /** The carpet as it would lie flat, in its own pixels; and where its top left lies in the heap's picture. */
  rug: Carpet;
  body: CarpetBody;
  x: number;
  y: number;
  /** The folds, in the heap's picture, the first made first: each turns over all that lies past its line. */
  folds: Fold[];
  /** Where the cloth lies with as many folds made as each one's place (with room for its uneven edge): beyond, none. */
  bounds: { left: number; top: number; right: number; bottom: number }[];
}

/** How much larger than its heap a carpet is, across and down: as much as its folds can bring within the heap. */
const HEAP_GROWN = [1.5, 1.4, 1.3, 1.2];

/** The heap a carpet thrown down makes: its folds, by its seed. */
export function heapOf(c: Carpet): Heap {
  for (const grown of HEAP_GROWN) {
    const heap = heapFolded(c, grown);
    if (heap) {
      return heap;
    }
  }
  return heapFolded(c, 1, true)!;
}

/**
 * The carpet, {@code grown} times as large as its heap, folded to lie within it: each fold across the part reaching
 * past the heap's side, its line nearly square to that side and as far in as brings the cloth furthest within (of a few
 * tried, by the seed). Null when six folds do not bring it all within, unless {@code anyway}.
 */
function heapFolded(c: Carpet, grown: number, anyway = false): Heap | null {
  const rand = random(c.seed ^ 0x51ed270b);
  const W = c.width;
  const H = c.height;
  const rug: Carpet = {
    ...c,
    width: W * grown,
    height: H * grown,
    heap: undefined,
    fold: undefined,
    crumple: Math.max(0.45, c.crumple ?? 0),
  };
  const body = carpetBody(rug);
  const x = -(rug.width - W) / 2;
  const y = -(rug.height - H) / 2;
  // Points round the flat carpet's edge and all over it, in the picture, folded as it is (where two folds' lines cross,
  // the folded cloth has a corner away from its edge).
  let points: { x: number; y: number }[] = [];
  const grid = 24;
  for (let j = 0; j <= grid; j++) {
    for (let i = 0; i <= grid; i++) {
      points.push({
        x: x + body.cx - body.hw + (i / grid) * body.hw * 2,
        y: y + body.cy - body.hh + (j / grid) * body.hh * 2,
      });
    }
  }
  for (let i = 0; i <= 48; i++) {
    const t = i / 48;
    const across = x + body.cx - body.hw + t * body.hw * 2;
    const down = y + body.cy - body.hh + t * body.hh * 2;
    points.push(
      { x: across, y: y + body.cy - body.hh },
      { x: across, y: y + body.cy + body.hh },
      { x: x + body.cx - body.hw, y: down },
      { x: x + body.cx + body.hw, y: down },
    );
  }
  // Within the picture, room left for the bend and the edge's wobble.
  const margin = Math.min(W, H) * 0.11;
  const outside = (p: { x: number; y: number }) =>
    Math.max(margin - p.x, p.x - (W - margin), margin - p.y, p.y - (H - margin));
  const outermost = (ps: { x: number; y: number }[]) => Math.max(...ps.map(outside));
  // How much of its edge lies outside, all told (its edge's points come after the grid's).
  const edgeFrom = (grid + 1) * (grid + 1);
  const overall = (ps: { x: number; y: number }[]) =>
    ps.reduce((sum, p, i) => (i < edgeFrom ? sum : sum + Math.max(0, outside(p))), 0);
  const folded = (ps: { x: number; y: number }[], fold: Fold) =>
    ps.map((p) => (pastFold(fold, p.x, p.y) > 0 ? turnedOver(fold, p.x, p.y) : p));
  const folds: Fold[] = [];
  // Where the cloth lies so far: round its points, with room for its wobble and gathered folds, and between points.
  const room =
    body.wobble * 1.6 +
    2 +
    Math.min(body.hw, body.hh) * 0.08 +
    (Math.max(body.hw, body.hh) * 2) / grid;
  const bounds = [boundsOf(points, room)];
  for (let k = 0; k < 6 && outermost(points) > 0; k++) {
    // Across the side the cloth reaches furthest past: a few lines nearly square to it, at a few depths (from turning
    // the part past the heap's edge just within, to folding it about the middle); the one bringing it furthest in.
    const furthest = points.reduce((a, b) => (outside(b) > outside(a) ? b : a));
    const side =
      furthest.x > W - margin
        ? 0
        : furthest.x < margin
          ? Math.PI
          : furthest.y > H - margin
            ? Math.PI / 2
            : -Math.PI / 2;
    let best: Fold | null = null;
    let bestOut = Infinity;
    for (let a = 0; a < 4; a++) {
      const angle = side + (a === 0 ? 0 : between(rand, -0.35, 0.35));
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const reach = Math.max(...points.map((p) => (p.x - W / 2) * cos + (p.y - H / 2) * sin));
      for (let t = 0; t < 8; t++) {
        const at = reach * between(rand, 0.4, 0.95);
        const fold = { x: W / 2 + cos * at, y: H / 2 + sin * at, angle };
        const out = overall(folded(points, fold));
        if (out < bestOut) {
          bestOut = out;
          best = fold;
        }
      }
    }
    folds.push(best!);
    points = folded(points, best!);
    bounds.push(boundsOf(points, room));
  }
  if (outermost(points) > 0 && !anyway) {
    return null;
  }
  // A corner or two tucked under, across it, so the heap is no box.
  const tucks = 1 + Math.floor(rand() * 2);
  for (let k = 0; k < tucks; k++) {
    const left = Math.min(...points.map((p) => p.x));
    const right = Math.max(...points.map((p) => p.x));
    const top = Math.min(...points.map((p) => p.y));
    const bottom = Math.max(...points.map((p) => p.y));
    const corner = Math.floor(rand() * 4);
    const tuck = foldCorner(
      corner,
      Math.min(right - left, bottom - top) * between(rand, 0.15, 0.3),
      between(rand, -0.35, 0.35),
      right - left,
      bottom - top,
    );
    const fold = { ...tuck, x: tuck.x + left, y: tuck.y + top };
    const tucked = folded(points, fold);
    if (outermost(tucked) <= Math.max(0, outermost(points))) {
      folds.push(fold);
      points = tucked;
      bounds.push(boundsOf(points, room));
    }
  }
  return { rug, body, x, y, folds, bounds };
}

/** The box round some points, {@code room} wider each way. */
function boundsOf(points: { x: number; y: number }[], room: number) {
  return {
    left: Math.min(...points.map((p) => p.x)) - room,
    top: Math.min(...points.map((p) => p.y)) - room,
    right: Math.max(...points.map((p) => p.x)) + room,
    bottom: Math.max(...points.map((p) => p.y)) + room,
  };
}

/** Whether a heap may have cloth at (x, y) with {@code done} of its folds made. */
function inBounds(heap: Heap, done: number, x: number, y: number): boolean {
  const b = heap.bounds[done];
  return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
}

/** Where a heap's picture shows its folded cloth: each point moved a little by noise, so its lines bend. */
export function heapBend(c: Carpet, x: number, y: number): { x: number; y: number } {
  const short = Math.min(c.width, c.height);
  return warp(x, y, short * 0.45, short * 0.09, c.seed + 95);
}

/** The cloth on top somewhere in a heap: where on the flat carpet, how far in from its edge, which way up, which layer. */
export interface HeapHit {
  x: number;
  y: number;
  d: number;
  up: boolean;
  /** A number of its own for each layer, the same all over it. */
  layer: number;
}

/**
 * The cloth on top at (x, y) in a heap (after its bend), with {@code done} of its folds made; null where there is none.
 * A fold's flap lies on top where it reaches (its bottom layer up, turned over), what lay there before under it.
 */
export function heapTop(
  heap: Heap,
  x: number,
  y: number,
  done = heap.folds.length,
  layer = 1,
): HeapHit | null {
  if (!inBounds(heap, done, x, y)) {
    return null;
  }
  if (done === 0) {
    const d = inside(heap.rug, heap.body, x - heap.x, y - heap.y);
    return d > 0 ? { x: x - heap.x, y: y - heap.y, d, up: true, layer } : null;
  }
  const fold = heap.folds[done - 1];
  const s = pastFold(fold, x, y);
  if (s > 0) {
    return null;
  }
  const q = turnedOver(fold, x, y);
  const flap = heapBottom(heap, q.x, q.y, done - 1, layer * 2 + 1);
  return flap ? { ...flap, up: !flap.up } : heapTop(heap, x, y, done - 1, layer * 2);
}

/** The cloth at the bottom at (x, y) of a heap with {@code done} of its folds made, as {@link heapTop}. */
function heapBottom(heap: Heap, x: number, y: number, done: number, layer: number): HeapHit | null {
  if (!inBounds(heap, done, x, y)) {
    return null;
  }
  if (done === 0) {
    return heapTop(heap, x, y, 0, layer);
  }
  const fold = heap.folds[done - 1];
  const s = pastFold(fold, x, y);
  if (s > 0) {
    return null;
  }
  const under = heapBottom(heap, x, y, done - 1, layer * 2);
  if (under) {
    return under;
  }
  const q = turnedOver(fold, x, y);
  const flap = heapTop(heap, q.x, q.y, done - 1, layer * 2 + 1);
  return flap ? { ...flap, up: !flap.up } : null;
}

/** How many layers of cloth lie at (x, y) of a heap (after its bend), the carpet's outline taken as its plain box. */
export function heapLayers(heap: Heap, x: number, y: number, done = heap.folds.length): number {
  if (!inBounds(heap, done, x, y)) {
    return 0;
  }
  if (done === 0) {
    const b = heap.body;
    return Math.abs(x - heap.x - b.cx) < b.hw && Math.abs(y - heap.y - b.cy) < b.hh ? 1 : 0;
  }
  const fold = heap.folds[done - 1];
  const s = pastFold(fold, x, y);
  if (s > 0) {
    return 0;
  }
  const q = turnedOver(fold, x, y);
  return heapLayers(heap, x, y, done - 1) + heapLayers(heap, q.x, q.y, done - 1);
}
