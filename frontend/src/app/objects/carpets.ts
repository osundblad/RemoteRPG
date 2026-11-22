import { between, hash, perlin, random, warp } from './noise';
import { channels, rgba, shade as shadeColor } from './object-generator';
import { withCastShadow } from './realism';
import { voronoi } from './voronoi';

/**
 * Carpets seen from above, and cloth drawn like them (a table's cloth, a chair's cushions). A carpet is matte cloth,
 * rectangular or round, its outline and surface uneven by Perlin noise (no carpet lies perfectly flat or square); one
 * color, or with a border at its edge and/or a band a little inside it, both following its shape; a rectangular one
 * may have a fringe on its two short ends. It is drawn pixel by pixel: a height field of folds and weave, lit from the
 * top left by its slope, as the trees' foliage and the stones are. Leather is drawn as cloth is, but pebbled and
 * creased rather than woven, and with a soft sheen (see {@link Carpet.leather}).
 */

/** Leather's colors: tanned hides, from pale tan to black. */
export const LEATHERS: Record<string, { label: string; color: string }> = {
  tan: { label: 'Tan', color: '#a8774a' },
  saddle: { label: 'Saddle', color: '#86552f' },
  brown: { label: 'Brown', color: '#5f3f27' },
  dark: { label: 'Dark brown', color: '#3e2a1d' },
  oxblood: { label: 'Oxblood', color: '#5c2420' },
  black: { label: 'Black', color: '#2a2422' },
};

/** Matte cloth colors: dyed wool and linen, never bright or shiny. */
export const CLOTH: Record<string, { label: string; color: string }> = {
  red: { label: 'Red', color: '#9a3a31' },
  wine: { label: 'Wine', color: '#6b2a34' },
  rust: { label: 'Rust', color: '#985131' },
  ochre: { label: 'Ochre', color: '#ad893f' },
  gold: { label: 'Gold', color: '#b8933f' },
  olive: { label: 'Olive', color: '#6a6a3b' },
  green: { label: 'Green', color: '#3f5d3c' },
  teal: { label: 'Teal', color: '#2f5d60' },
  blue: { label: 'Blue', color: '#3e5878' },
  navy: { label: 'Navy', color: '#2c3955' },
  purple: { label: 'Purple', color: '#573e60' },
  brown: { label: 'Brown', color: '#6a4a33' },
  grey: { label: 'Grey', color: '#6d6862' },
  cream: { label: 'Cream', color: '#d4c8ab' },
  black: { label: 'Black', color: '#2b2826' },
};

/** The patterns a carpet can have: none, a border at its edge, a band a little inside it, or both. */
export type CarpetPattern = 'plain' | 'border' | 'band' | 'both';

/** A carpet as drawn: its outline and size in pixels, its colors, pattern and how uneven it is. */
export interface Carpet {
  round: boolean;
  /**
   * An outline other than a rectangle or a circle: an animal's pelt (a body, four legs and a neck), or a pillow (its
   * sides drawn in, its corners pulled out into points). Left out, {@link round} chooses.
   */
  shape?: 'pelt' | 'pillow';
  /** The picture's size, in pixels. */
  width: number;
  height: number;
  main: string;
  pattern: CarpetPattern;
  patternColor: string;
  /** The border's width and the band's inset and width, as shares of the carpet's shorter side. */
  borderWidth: number;
  bandInset: number;
  bandWidth: number;
  fringe: boolean;
  fringeColor: string;
  /** How rumpled the cloth is, from 0 (flat) to 1. */
  unevenness: number;
  /** How ragged the outline is, from 0 (neat) to 1. */
  ragged: number;
  /**
   * How grainy the cloth's surface is, from 0 (smooth) to 1 (coarse): the strength of the weave's fine noise and its
   * speckle, the weave's noise also a little wider the coarser; 0.5 is a woollen carpet's.
   */
  grain: number;
  /** How rounded a rectangular one's corners are, in pixels; a little, when left out. */
  corner?: number;
  /**
   * Leather rather than cloth: pebbled (small raised cells with fine creases between them, larger the grainier) rather
   * than woven, wrinkled in long creases (more the more ragged, that is the more worn), mottled, with a soft sheen
   * where it faces the light, dulled and scuffed paler the more worn.
   */
  leather?: boolean;
  /**
   * How much the cloth swells up from its edge, as a cushion's does (0 to 1): lit along its top left rim, shaded along
   * the other; flat, as a carpet lies, when left out.
   */
  puff?: number;
  /**
   * How crumpled the cloth is, from 0 (lying as {@link unevenness} has it) to 1: deep folds flowing one way and
   * another, rounded on top with sharp creases between and shaded in their hollows, its outline gathered in where the
   * creases reach it.
   */
  crumple?: number;
  /** Turned back along a line, a part of it lying over the rest, upside down (see {@link Fold}). */
  fold?: Fold;
  /**
   * Thrown down in a heap filling its picture: a lumpy mound, rounder than the carpet, of the cloth lying over itself
   * in layers, their edges showing here and there (some the carpet's own edges, with its border), each shading the one
   * below; crumpled at least half way, and casting a longer shadow.
   */
  heap?: boolean;
  /**
   * How thick and fluffy its pile is, from 0 (a flat weave) to 1 (thick wool): its folds and creases softer, its weave
   * a soft fluff, the light on it gentler with a faint sheen on its slopes, and its edge fraying into fibres.
   */
  pile?: number;
  seed: number;
}

/**
 * A cloth turned back along a line through (x, y), in its picture's pixels: the cloth on the side the {@code angle}
 * points to lies turned over onto the other side, its underside up (the color {@code underside}, plain; or the cloth's
 * own a little darker, its pattern showing through), rounded along the fold and casting a shadow by its edge. A
 * {@code hidden} one is turned under another cloth's flap: only cut along the line.
 */
export interface Fold {
  x: number;
  y: number;
  angle: number;
  underside?: string;
  hidden?: boolean;
}

/**
 * A corner of a carpet turned over, as a foot catches it: a rectangular one's corner (which, by the seed) folded along a
 * line across it at about 45° (give or take 15°), a third to three fifths of the shorter side in from the corner; a round
 * one's edge folded along a chord, as much of it. Kept within the picture ({@link foldWithin}).
 */
export function cornerFold(round: boolean, width: number, height: number, seed: number): Fold {
  const rand = random(seed ^ 0x2545f491);
  const short = Math.min(width, height);
  const reach = between(rand, 0.35, 0.6) * short;
  const tilt = between(rand, -0.26, 0.26);
  if (round) {
    // Towards any point of the edge, a chord as far in from it as a corner's fold would be.
    const straight = rand() * Math.PI * 2;
    const r = short / 2;
    const fold = {
      x: width / 2 + Math.cos(straight) * (r - reach * 0.6),
      y: height / 2 + Math.sin(straight) * (r - reach * 0.6),
      angle: straight,
    };
    return foldWithin(fold, width, height);
  }
  return foldCorner(Math.floor(rand() * 4), reach, tilt, width, height);
}

/**
 * A corner of a picture {@code width} × {@code height} turned over (0 its top left, 1 top right, 2 bottom left, 3 bottom
 * right): along a line across it, at 45° turned by {@code tilt}, cutting the sides about {@code reach} in from the
 * corner; kept within the picture ({@link foldWithin}).
 */
export function foldCorner(
  corner: number,
  reach: number,
  tilt: number,
  width: number,
  height: number,
): Fold {
  const cx = corner % 2 ? width : 0;
  const cy = corner >= 2 ? height : 0;
  // Out towards the corner, along its diagonal; the line as far in from the corner as it cuts the sides at.
  const straight = Math.atan2(cy ? 1 : -1, cx ? 1 : -1);
  const fold = {
    x: cx - Math.cos(straight) * reach * Math.SQRT1_2,
    y: cy - Math.sin(straight) * reach * Math.SQRT1_2,
    angle: straight + tilt,
  };
  return foldWithin(fold, width, height, straight);
}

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

/** How far past a fold's line a point lies, towards the part turned over (negative on the other side). */
export function pastFold(fold: Fold, x: number, y: number): number {
  return (x - fold.x) * Math.cos(fold.angle) + (y - fold.y) * Math.sin(fold.angle);
}

/** A point turned over a fold's line: as far on its other side. */
export function turnedOver(fold: Fold, x: number, y: number): { x: number; y: number } {
  const s = pastFold(fold, x, y);
  return { x: x - 2 * s * Math.cos(fold.angle), y: y - 2 * s * Math.sin(fold.angle) };
}

/**
 * The fold, made to keep what it turns over within a picture {@code width} × {@code height}: turned less towards the
 * {@code straight} way where its corners, turned over, would reach past the picture's edge, and then turning less of the
 * cloth over (its line moved towards the part turned) until they do not.
 */
export function foldWithin(fold: Fold, width: number, height: number, straight = fold.angle): Fold {
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ];
  const fits = (f: Fold) =>
    corners.every(([x, y]) => {
      if (pastFold(f, x, y) <= 0) {
        return true;
      }
      const p = turnedOver(f, x, y);
      return p.x >= -0.5 && p.y >= -0.5 && p.x <= width + 0.5 && p.y <= height + 0.5;
    });
  let f = fold;
  for (let i = 0; i < 8 && !fits(f); i++) {
    f = { ...f, angle: straight + (f.angle - straight) / 2 };
  }
  if (fits(f)) {
    return f;
  }
  // As much turned over as fits: the line moved towards the part turned, found by halving the way between turning it
  // all (too much) and nothing (which fits).
  const deepest = Math.max(...corners.map(([x, y]) => pastFold(f, x, y)));
  const moved = (by: number) => ({
    ...f,
    x: f.x + Math.cos(f.angle) * by,
    y: f.y + Math.sin(f.angle) * by,
  });
  let low = 0;
  let high = deepest;
  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;
    if (fits(moved(mid))) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return moved(high);
}

/** The fold with less of the cloth turned over: its line moved towards the part turned, by {@code by} pixels. */
export function foldBack(fold: Fold, by: number): Fold {
  return {
    ...fold,
    x: fold.x + Math.cos(fold.angle) * by,
    y: fold.y + Math.sin(fold.angle) * by,
  };
}

/**
 * Draws a carpet (or a cloth like one, such as a tablecloth) with its picture's top left at (x, y): its fringe, then
 * the cloth over the fringe's roots, with hardly a shadow, as cloth lies flat.
 */
export function drawCarpet(
  ctx: CanvasRenderingContext2D,
  carpet: Carpet,
  x: number,
  y: number,
): void {
  const picture = carpetCanvas(carpet);
  // Turned back, the fringe on the part turned over lies turned over too, on top of the cloth (or, hidden, under
  // whatever it is turned under).
  const fold = carpet.fold;
  // A heap's fringe lies wherever its ends are folded to, over the heap where they are on top.
  const strands = carpet.heap ? [] : fringeStrands(carpet, carpetBody(carpet));
  const lying = fold ? strands.filter((s) => pastFold(fold, s.from.x, s.from.y) <= 0) : strands;
  const heaped = carpet.heap ? heapStrands(carpet) : [];
  const turned =
    fold && !fold.hidden
      ? strands
          .filter((s) => pastFold(fold, s.from.x, s.from.y) > 0)
          .map((s) => ({
            ...s,
            from: turnedOver(fold, s.from.x, s.from.y),
            control: turnedOver(fold, s.control.x, s.control.y),
            to: turnedOver(fold, s.to.x, s.to.y),
          }))
      : [];
  ctx.save();
  ctx.translate(x, y);
  // A heap stands higher than a carpet lying flat: its shadow longer, and full.
  withCastShadow(
    ctx,
    Math.min(carpet.width, carpet.height) * 0.012 * (carpet.heap ? 4 : 1),
    () => {
      drawFringe(ctx, carpet, lying);
      if (picture) {
        ctx.drawImage(picture, 0, 0, carpet.width, carpet.height);
      } else {
        drawCarpetShape(ctx, carpet);
      }
      if (turned.length || heaped.length) {
        drawFringe(ctx, carpet, [...turned, ...heaped]);
      }
    },
    carpet.heap ? 1 : 0.6,
  );
  ctx.restore();
}

/** Where a carpet's cloth lies within its picture: its middle, half sizes, and the fringe's length on its ends. */
export interface CarpetBody {
  cx: number;
  cy: number;
  /** Half the cloth's size, across and down. */
  hw: number;
  hh: number;
  /** The fringe's length beyond the cloth, and whether it hangs off the left and right ends (else top and bottom). */
  fringe: number;
  fringeAcross: boolean;
  /** How far the noise moves the outline, at most. */
  wobble: number;
}

/** The cloth's place in the picture: inset from its edges by the wobble of its outline, and on its short ends the fringe. */
export function carpetBody(c: Carpet): CarpetBody {
  const short = Math.min(c.width, c.height);
  const wobble = short * (0.006 + 0.026 * c.ragged);
  const fringe = c.fringe ? short * 0.075 : 0;
  const fringeAcross = c.width >= c.height;
  // Room for the outline's wobble, and for a crumpled cloth's edge pushed out at its folds.
  const margin = wobble * 1.6 + 1 + crumpleOf(c) * short * 0.035 + (c.pile ?? 0) * 4;
  return {
    cx: c.width / 2,
    cy: c.height / 2,
    hw: c.width / 2 - margin - (fringeAcross ? fringe : 0),
    hh: c.height / 2 - margin - (fringeAcross ? 0 : fringe),
    fringe,
    fringeAcross,
    wobble,
  };
}

/**
 * How far inside the cloth's outline a point lies (negative outside), in pixels: a rounded rectangle or a circle, its
 * whole shape bent a little and its outline made uneven by noise.
 */
export function inside(c: Carpet, body: CarpetBody, x: number, y: number): number {
  const short = Math.min(body.hw, body.hh) * 2;
  return insideWith(c, body, x, y, crumpleOf(c) > 0 ? foldsAt(c, x, y, short) : 0);
}

/** How crumpled the cloth is: as it says, a heap at least half way. */
function crumpleOf(c: Carpet): number {
  return c.heap ? Math.max(0.5, c.crumple ?? 0) : (c.crumple ?? 0);
}

/**
 * A crumpled cloth's folds at (x, y), from 0 where it lies flat to about 1 on a fold's top: rounded ridges, like tubes,
 * along the lines where noise crosses nought, large ones and smaller wrinkles; stretched along one way for the cloth and
 * bent by a warp, so they flow one way here and another there; and bunched where the cloth is pushed together, flatter
 * between.
 */
export function foldsAt(c: Carpet, x: number, y: number, short: number): number {
  const angle = (hash(0, 0, c.seed + 61) / 4294967296) * Math.PI;
  const p = warp(x, y, short * 0.5, short * 0.15, c.seed + 63);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const u = (p.x * cos + p.y * sin) / 2.2;
  const v = -p.x * sin + p.y * cos;
  // A ridge's cross-section: highest on the line, rounded on top, meeting the flat cloth smoothly.
  const ridge = (noise: number, width: number) => smooth(1 - width, 1, 1 - Math.abs(noise));
  const large = ridge(perlin(u, v, short * 0.6, c.seed + 67), 0.35);
  const small = ridge(perlin(u, v, short * 0.24, c.seed + 71), 0.3);
  const bunched = smooth(-0.3, 0.5, perlin(x, y, short * 0.8, c.seed + 73));
  return large * (0.45 + 0.55 * bunched) * 0.75 + small * bunched * 0.35;
}

/** {@link inside}, with the cloth's folds at the point already found (0 for a cloth not crumpled). */
function insideWith(c: Carpet, body: CarpetBody, x: number, y: number, folds: number): number {
  const short = Math.min(body.hw, body.hh) * 2;
  // The whole carpet bent a little, as cloth lies.
  const p = warp(x - body.cx, y - body.cy, short * 0.6, body.wobble * 0.8, c.seed + 3);
  let distance: number;
  if (c.shape === 'pelt') {
    distance = peltInside(p.x, p.y, body.hw, body.hh);
  } else if (c.shape === 'pillow') {
    // A rectangle whose sides are drawn in towards their middles, so its corners stand out as points.
    const draw = Math.min(body.hw, body.hh) * 0.16;
    const inX = body.hw - Math.abs(p.x) - draw * (1 - (p.y / body.hh) ** 2);
    const inY = body.hh - Math.abs(p.y) - draw * (1 - (p.x / body.hw) ** 2);
    distance = Math.min(inX, inY);
  } else if (c.round) {
    distance = Math.min(body.hw, body.hh) - Math.hypot(p.x, p.y);
  } else {
    const r = Math.min(Math.min(body.hw, body.hh), Math.max(short * 0.025, c.corner ?? 0));
    const qx = Math.abs(p.x) - (body.hw - r);
    const qy = Math.abs(p.y) - (body.hh - r);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    distance = -(outside + Math.min(Math.max(qx, qy), 0) - r);
  }
  // The outline: broad waves and finer fraying.
  const edge =
    perlin(x, y, short * 0.14, c.seed + 5) * body.wobble +
    perlin(x, y, Math.max(3, short * 0.035), c.seed + 7) * body.wobble * 0.35;
  const crumple = crumpleOf(c);
  if (crumple > 0) {
    // Gathered: pushed out where a fold reaches the edge, drawn in a little between.
    return distance + edge + (folds - 0.25) * crumple * short * 0.05;
  }
  return distance + edge;
}

/** How far inside an ellipse of half sizes a and b round (cx, cy), turned {@code turn}, a point lies, roughly. */
function inEllipse(
  x: number,
  y: number,
  cx: number,
  cy: number,
  a: number,
  b: number,
  turn = 0,
): number {
  const dx = x - cx;
  const dy = y - cy;
  const u = dx * Math.cos(turn) + dy * Math.sin(turn);
  const v = -dx * Math.sin(turn) + dy * Math.cos(turn);
  return (1 - Math.hypot(u / a, v / b)) * Math.min(a, b);
}

/** The larger of two, blended where they are close, so lobes join in smooth curves. */
function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(0, Math.min(1, 0.5 + (a - b) / (2 * k)));
  return b + (a - b) * h + k * h * (1 - h);
}

/**
 * How far inside an animal's pelt laid flat a point lies, in a box of half sizes hw and hh round the middle: a broad
 * body, a neck at the top, two forelegs and two hind legs reaching out to the sides, the lobes joined smoothly.
 */
export function peltInside(x: number, y: number, hw: number, hh: number): number {
  // Broad, smoothly joined lobes: a sheepskin, not a lizard.
  const k = Math.min(hw, hh) * 0.32;
  const lobes = [
    inEllipse(x, y, 0, 0.02 * hh, 0.7 * hw, 0.82 * hh),
    inEllipse(x, y, 0, -0.8 * hh, 0.3 * hw, 0.18 * hh),
    inEllipse(x, y, -0.62 * hw, -0.46 * hh, 0.32 * hw, 0.2 * hh, -0.35),
    inEllipse(x, y, 0.62 * hw, -0.46 * hh, 0.32 * hw, 0.2 * hh, 0.35),
    inEllipse(x, y, -0.6 * hw, 0.6 * hh, 0.36 * hw, 0.22 * hh, 0.4),
    inEllipse(x, y, 0.6 * hw, 0.6 * hh, 0.36 * hw, 0.22 * hh, -0.4),
  ];
  return lobes.reduce((a, b) => smoothMax(a, b, k));
}

/** The light: from the top left and above, as for every object. */
const LIGHT = (() => {
  const l = [-0.55, -0.65, 0.55];
  const n = Math.hypot(l[0], l[1], l[2]);
  return l.map((v) => v / n) as [number, number, number];
})();

/** Half way between the light and the eye (straight above): where a surface facing it shines. */
const HALF = (() => {
  const h = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
  const n = Math.hypot(h[0], h[1], h[2]);
  return h.map((v) => v / n) as [number, number, number];
})();

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (edge0: number, edge1: number, t: number) => {
  const u = clamp01((t - edge0) / (edge1 - edge0));
  return u * u * (3 - 2 * u);
};

/** The largest picture made, in pixels on its longer side; larger carpets are drawn from it scaled up. */
const MAX_PIXELS = 900;

/** The cloth at a point: how far inside its outline, how high, how high without its fine grain, how creased. */
interface Surface {
  d: number;
  height: number;
  /** Its shape without the weave's or the pebbles' fine relief (for leather's sheen). */
  broad: number;
  /** How deep leather's creases are here, from 0 to 1 (0 for cloth). */
  creased: number;
}

/**
 * The cloth at (x, y), in the carpet's own pixels, written into {@code out}: a cushion's swell from its edge, soft
 * swells and creases as it lies, a crumpled cloth's deep folds, and the weave's grain over all (or leather's pebbles
 * and wrinkles).
 */
function surfaceAt(c: Carpet, body: CarpetBody, x: number, y: number, out: Surface): void {
  const short = Math.min(body.hw, body.hh) * 2;
  const crumple = crumpleOf(c);
  const folds = crumple > 0 ? foldsAt(c, x, y, short) : 0;
  const d = insideWith(c, body, x, y, folds);
  // A cushion's swell: rising from its edge to a plateau a third of the way in.
  const swollen = c.puff ? c.puff * short * 0.06 * smooth(0, short * 0.3, Math.max(0, d)) : 0;
  // Folds: broad soft swells, and creases running across the carpet; the weave's grain over all.
  const swell =
    perlin(x, y, short * 0.45, c.seed + 11) * 0.6 + perlin(x, y, short * 0.2, c.seed + 13) * 0.25;
  const crease = Math.abs(perlin(x * 0.5, y, short * 0.22, c.seed + 17)) ** 0.5;
  let fine: number;
  let creased = 0;
  if (c.leather) {
    // Pebbled: each cell raised, a little each its own height, with a fine crease round it (the cells the larger the
    // grainier); and long wrinkles across, deeper the more worn.
    const pebble = 2.6 + 2.2 * c.grain;
    const cell = voronoi(x / pebble, y / pebble, c.seed + 41);
    const wrinkle = voronoi(x / (short * 0.3), y / (short * 0.08), c.seed + 43);
    const groove = 1 - smooth(0, 0.18, cell.border);
    const fold = (1 - smooth(0, 0.045, wrinkle.border)) * (0.15 + 0.85 * c.ragged);
    creased = Math.min(1, groove * 0.35 + fold);
    fine = (cell.cell * 0.08 - groove * 0.16) * (0.5 + c.grain) - fold * 0.35;
  } else {
    // The weave's grain: its strength (1 at 0.5) and its noise's wavelength, in pixels, wider the coarser.
    fine =
      (perlin(x, y, 1.4 + 1.6 * c.grain, c.seed + 19) * 0.25 +
        (hash(Math.floor(x), Math.floor(y), c.seed + 23) / 4294967296 - 0.5) * 0.18) *
      (c.grain * 2);
    const pile = c.pile ?? 0;
    if (pile > 0) {
      // A thick pile: the weave lost in a soft fluff.
      fine = fine * (1 - 0.8 * pile) + pile * 0.35 * perlin(x, y, 1.6, c.seed + 97);
    }
  }
  let shape = swollen + (swell - crease * 0.18) * c.unevenness * short * 0.012;
  if (crumple > 0) {
    shape += crumple * short * 0.07 * folds;
  }
  out.d = d;
  out.height = shape + fine;
  out.broad = shape;
  out.creased = creased;
}

/**
 * The light's change on a deeply folded cloth, softened at its ends: a fold's steep sides would otherwise go black on
 * the shadow side and glare on the lit one.
 */
function softLight(t: number): number {
  return t < 0 ? -0.55 * Math.tanh(-t / 0.55) : 0.3 * Math.tanh(t / 0.3);
}

/** How far each point of a height field lies below its blurred self (0 where above): hollows the light reaches less. */
function hollowsOf(height: Float32Array, blurred: Float32Array): Float32Array {
  return blurred.map((b, at) => Math.max(0, b - height[at]));
}

/** The values blurred: each the mean of the square round it, {@code r} pixels each way, the edges repeated. */
function blurOf(height: Float32Array, w: number, h: number, r: number): Float32Array {
  const across = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const span = 2 * r + 1;
  const clampTo = (v: number, top: number) => (v < 0 ? 0 : v > top ? top : v);
  for (let j = 0; j < h; j++) {
    const row = j * w;
    let sum = 0;
    for (let i = -r; i <= r; i++) {
      sum += height[row + clampTo(i, w - 1)];
    }
    for (let i = 0; i < w; i++) {
      across[row + i] = sum / span;
      sum += height[row + clampTo(i + r + 1, w - 1)] - height[row + clampTo(i - r, w - 1)];
    }
  }
  for (let i = 0; i < w; i++) {
    let sum = 0;
    for (let j = -r; j <= r; j++) {
      sum += across[clampTo(j, h - 1) * w + i];
    }
    for (let j = 0; j < h; j++) {
      const at = j * w + i;
      out[at] = sum / span;
      sum += across[clampTo(j + r + 1, h - 1) * w + i] - across[clampTo(j - r, h - 1) * w + i];
    }
  }
  return out;
}

/**
 * The carpet's pixels, RGBA, {@code w} × {@code h} (its picture scaled to that size): a height field of soft folds and
 * the weave's fine grain, lit by its slope; the cloth's color, the pattern's where the pattern lies (measured in from
 * the uneven outline, so it follows the shape), faded a little in patches; and a darker hem along the edge. (A
 * rectangular one's fringe is drawn under it as strands, see {@link fringeStrands}.)
 */
export function carpetPixels(c: Carpet, w: number, h: number): Uint8ClampedArray {
  const k = w / c.width;
  // Thrown in a heap: the carpet folded over itself (see Heap).
  const heap = c.heap ? heapOf(c) : null;
  // Everything measured in the carpet's own pixels, sampled at the picture's; a heap's pattern, grain and folds by the
  // carpet as it would lie flat.
  const body = carpetBody(c);
  const outline = heap ? heap.body : body;
  const short = Math.min(outline.hw, outline.hh) * 2;
  const n = w * h;
  const height = new Float32Array(n);
  const depth = new Float32Array(n);
  // How deep leather's creases are here.
  const creased = c.leather ? new Float32Array(n) : null;
  // Leather's shape without its pebbles, for its sheen: a broad highlight, not a glitter on every pebble.
  const broad = c.leather ? new Float32Array(n) : null;
  // A cloth turned back: how far inside its outline each point lies, cut at the fold (whether the cloth is still
  // there), and how far inside its outline the flap turned over onto it lies (where the flap is on top).
  const fold = c.fold;
  const cut = fold ? new Float32Array(n) : null;
  const flaps = fold && !fold.hidden ? new Float32Array(n).fill(-short) : null;
  const towards = fold ? { x: Math.cos(fold.angle), y: Math.sin(fold.angle) } : { x: 0, y: 0 };
  // The cloth's thickness, a flap lying that much above what it lies on; and its fold's round, past the line.
  const thick = short * 0.015;
  const roll = flaps ? thick * 1.2 : 0;
  // How far the flap (or the fold's round) stands above the cloth under it, and how much of it is there.
  const lifts = flaps ? new Float32Array(n) : null;
  const lying = flaps ? new Float32Array(n) : null;
  const point: Surface = { d: 0, height: 0, broad: 0, creased: 0 };
  const turned: Surface = { d: 0, height: 0, broad: 0, creased: 0 };
  // A heap: which way up the cloth on top is, which of its layers it is, where it lies on the flat carpet, and how many
  // layers lie there.
  const faces = heap ? new Uint8Array(n) : null;
  const layers = heap ? new Int32Array(n) : null;
  const origins = heap ? new Float32Array(n * 2) : null;
  const stacks = heap ? new Float32Array(n) : null;
  const layerThick = short * 0.03;
  if (heap && faces && layers && origins && stacks) {
    // How many layers, on a coarse grid (it is softened anyway), then softened, so the edges of layers hidden under
    // others show as soft bumps, and those on top as rounded.
    const step = 3;
    const gw = Math.ceil(w / step) + 1;
    const gh = Math.ceil(h / step) + 1;
    const grid = new Float32Array(gw * gh);
    for (let gj = 0; gj < gh; gj++) {
      for (let gi = 0; gi < gw; gi++) {
        const p = heapBend(c, (gi * step + 0.5) / k, (gj * step + 0.5) / k);
        grid[gj * gw + gi] = heapLayers(heap, p.x, p.y);
      }
    }
    const soft = blurOf(blurOf(grid, gw, gh, 1), gw, gh, 1);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const at = j * w + i;
        const fi = i / step;
        const fj = j / step;
        const gi = Math.min(gw - 2, Math.floor(fi));
        const gj = Math.min(gh - 2, Math.floor(fj));
        const u = fi - gi;
        const v = fj - gj;
        stacks[at] =
          (soft[gj * gw + gi] * (1 - u) + soft[gj * gw + gi + 1] * u) * (1 - v) +
          (soft[(gj + 1) * gw + gi] * (1 - u) + soft[(gj + 1) * gw + gi + 1] * u) * v;
        const p = heapBend(c, (i + 0.5) / k, (j + 0.5) / k);
        const hit = heapTop(heap, p.x, p.y);
        if (hit) {
          // The cloth's own folds and grain, where it lies on the flat carpet.
          surfaceAt(heap.rug, heap.body, hit.x, hit.y, point);
          depth[at] = hit.d;
          faces[at] = hit.up ? 1 : 0;
          layers[at] = hit.layer;
          origins[at * 2] = hit.x;
          origins[at * 2 + 1] = hit.y;
          height[at] = stacks[at] * layerThick + point.height;
        } else {
          depth[at] = -short;
          height[at] = stacks[at] * layerThick;
        }
      }
    }
  }
  for (let j = 0; j < h && !heap; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      const x = (i + 0.5) / k;
      const y = (j + 0.5) / k;
      surfaceAt(c, body, x, y, point);
      depth[at] = point.d;
      height[at] = point.height;
      if (creased && broad) {
        creased[at] = point.creased;
        broad[at] = point.broad;
      }
      if (fold && cut) {
        // How far past the fold's line the point lies, towards the part turned over.
        const s = (x - fold.x) * towards.x + (y - fold.y) * towards.y;
        cut[at] = Math.min(point.d, roll - s);
        if (lifts && lying && s > 0 && s < roll) {
          // The fold's round, falling away past the line.
          lifts[at] = thick * 1.8 * Math.sqrt(1 - (s / roll) ** 2);
          lying[at] = 1;
        } else if (flaps && lifts && lying && s <= 0) {
          // The flap: the cloth from as far beyond the line, turned over onto this side, a layer up, rounded along
          // the fold and at its edge.
          surfaceAt(c, body, x - 2 * s * towards.x, y - 2 * s * towards.y, turned);
          flaps[at] = turned.d;
          lifts[at] = thick * (1 + 0.8 * Math.max(0, 1 - (s / (2.5 * thick)) ** 2));
          lying[at] = smooth(0, thick * 1.5, turned.d);
        }
      }
    }
  }
  const around = Math.max(1, Math.round(short * 0.08 * k));
  if (lifts && lying) {
    // A flap drapes over the cloth it lies on, its folds softened, a layer above it (never below it).
    const under = blurOf(height, w, h, around);
    for (let at = 0; at < n; at++) {
      if (lying[at] > 0) {
        const below = height[at];
        const top = Math.max(below + lifts[at] * 0.5, under[at] * 0.6 + below * 0.4 + lifts[at]);
        height[at] = below + (top - below) * lying[at];
      }
    }
  }
  // A cloth with deep folds, or turned back: its hollows, how far each point lies below the cloth round it.
  const deep = crumpleOf(c) > 0 || !!fold;
  const hollows = deep ? hollowsOf(height, blurOf(height, w, h, around)) : null;
  const hollowDepth = short * 0.035;
  // A thick pile: lit as if its folds and creases were softer, the light gentler on it.
  const pile = c.pile ?? 0;
  const soft = Math.max(1, Math.round((2 + 4 * pile) * k));
  const lighted =
    pile > 0
      ? blurOf(height, w, h, soft).map((b, at) => height[at] + (b - height[at]) * 0.6 * pile)
      : height;
  const contrast = 1.4 - 0.6 * pile;

  const main = channels(c.main);
  const patternColor = channels(c.patternColor);
  // A flap shows the cloth's underside: a color of its own with no pattern, or the cloth's a little darker with its
  // pattern showing through.
  const undersideMain = channels(fold?.underside ?? shadeColor(c.main, -0.12));
  const undersidePattern = fold?.underside ? null : channels(shadeColor(c.patternColor, -0.12));
  // How much of the flap covers a pixel (0 off the picture).
  const flapAt = (fi: number, fj: number) => {
    const i = Math.round(fi);
    const j = Math.round(fj);
    return flaps && i >= 0 && j >= 0 && i < w && j < h ? clamp01(flaps[j * w + i] * k + 0.5) : 0;
  };
  // The flap's shadow falls away from the light, half again as far as the flap is thick.
  const shadowX = -0.7 * thick * 1.5 * k;
  const shadowY = -thick * 1.5 * k;
  // A heap's layers shade those below them, a layer's thickness and a third away from the light.
  const stackAt = (fi: number, fj: number) =>
    stacks
      ? stacks[
          Math.min(h - 1, Math.max(0, Math.round(fj))) * w +
            Math.min(w - 1, Math.max(0, Math.round(fi)))
        ]
      : 0;
  const stackX = -0.7 * layerThick * 1.3 * k;
  const stackY = -layerThick * 1.3 * k;
  const pixels = new Uint8ClampedArray(n * 4);
  const flat = LIGHT[2];
  const border = c.borderWidth * short;
  const bandFrom = c.bandInset * short;
  const bandTo = bandFrom + c.bandWidth * short;
  const showBorder = c.pattern === 'border' || c.pattern === 'both';
  const showBand = c.pattern === 'band' || c.pattern === 'both';

  /**
   * The cloth's color {@code d} in from its outline at (x, y), lit as {@code lit} says: its own, or the pattern's where
   * the pattern lies (measured in from the uneven outline, so it follows the shape), with a seam where they meet, a
   * darker hem along the edge, faded a little in patches, and darker in a deep fold's hollow.
   */
  const clothColor = (
    own: number[],
    pattern: number[] | null,
    d: number,
    x: number,
    y: number,
    at: number,
    lit: number,
    hollow: number,
    velvet = 0,
  ): number[] => {
    let rgb = own;
    let seam = 0;
    if (pattern) {
      // The pattern's share here: a border whose inner edge wavers as its outer one does, a band inside it.
      let share = 0;
      if (showBorder) {
        // Its inner edge wavers as much as the carpet's outline does, however wide the border.
        const wavers = border + perlin(x, y, short * 0.3, c.seed + 29) * outline.wobble * 0.5;
        share = Math.max(share, 1 - smooth(wavers - 0.7 / k, wavers + 0.7 / k, d));
      }
      if (showBand) {
        share = Math.max(
          share,
          smooth(bandFrom - 0.7 / k, bandFrom + 0.7 / k, d) *
            (1 - smooth(bandTo - 0.7 / k, bandTo + 0.7 / k, d)),
        );
      }
      rgb = own.map((m, ch) => m + (pattern[ch] - m) * share);
      // A seam where the pattern meets the cloth.
      seam =
        (showBorder ? Math.max(0, 1 - Math.abs(d - border) * k * 0.9) : 0) +
        (showBand
          ? Math.max(0, 1 - Math.abs(d - bandFrom) * k * 0.9) +
            Math.max(0, 1 - Math.abs(d - bandTo) * k * 0.9)
          : 0);
    }
    // A darker hem along the edge.
    const hem = 1 - smooth(0, short * 0.018 + 1.2 / k, d);
    // Faded and darkened a little in patches, as old cloth is.
    const fade =
      perlin(x, y, short * 0.35, c.seed + 31) * 0.06 +
      perlin(x, y, short * 0.08, c.seed + 37) * 0.03;
    if (creased && broad) {
      // Leather: mottled, darker in its creases, scuffed paler (in its own hue) in patches the more worn, and a
      // soft sheen where its shape, pebbles aside, faces the light (half way between the light and the eye),
      // duller the more worn.
      const i = at % w;
      const j = (at - i) / w;
      const mottle =
        perlin(x, y, short * 0.25, c.seed + 47) * 0.09 + perlin(x, y, 6, c.seed + 53) * 0.03;
      const scuff = smooth(0.2, 0.7, perlin(x, y, short * 0.12, c.seed + 59)) * c.ragged * 0.35;
      const shade =
        (0.94 + (deep ? softLight((lit - 1) * 1.2) : (lit - 1) * 1.2) + mottle) *
        (1 - creased[at] * 0.28) *
        (1 - hem * 0.38) *
        (1 - Math.min(1, seam) * 0.18) *
        hollow;
      const bx = broad[j * w + Math.min(w - 1, i + 1)] - broad[j * w + Math.max(0, i - 1)];
      const by = broad[Math.min(h - 1, j + 1) * w + i] - broad[Math.max(0, j - 1) * w + i];
      const gx = -bx * k * 0.5;
      const gy = -by * k * 0.5;
      // How far it tilts towards the light; only there it shines, a flat top stays as it is.
      const toward = (gx * HALF[0] + gy * HALF[1]) / Math.hypot(gx, gy, 1);
      const sheen =
        smooth(0.01, 0.06, toward) * 45 * (1 - c.ragged * 0.6) * (1 - creased[at] * 0.6);
      return rgb.map((v) => {
        const dark = v * shade;
        return dark + (Math.min(255, dark * 1.4 + 30) - dark) * scuff + sheen;
      });
    }
    // Matte: the light changes the color only a little, and never past white.
    const shade =
      (0.92 + (deep ? softLight((lit - 1) * contrast) : (lit - 1) * contrast) + fade + velvet) *
      (1 - hem * 0.32) *
      (1 - Math.min(1, seam) * 0.18) *
      hollow;
    return rgb.map((v) => v * shade);
  };

  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      const x = (i + 0.5) / k;
      const y = (j + 0.5) / k;
      // Antialiased by a pixel of the picture; a cloth turned back is cut at its fold, its flap lying over it.
      // A thick pile's edge frays into fibres: softer, and uneven from pixel to pixel.
      const fuzz =
        pile > 0
          ? pile *
            1.5 *
            (perlin(x, y, 1.3, c.seed + 99) + (hash(i, j, c.seed + 101) / 4294967296 - 0.5) * 1.2)
          : 0;
      const frayed = 1 + 2.5 * pile;
      const cover = clamp01((((cut ? cut[at] : depth[at]) + fuzz) * k) / frayed + 0.5);
      const over = flaps ? clamp01(((flaps[at] + fuzz) * k) / frayed + 0.5) : 0;
      if (cover <= 0 && over <= 0) {
        continue;
      }
      // The slope of the height field gives the light.
      const hx = lighted[j * w + Math.min(w - 1, i + 1)] - lighted[j * w + Math.max(0, i - 1)];
      const hy = lighted[Math.min(h - 1, j + 1) * w + i] - lighted[Math.max(0, j - 1) * w + i];
      let nx = -hx * k * 0.5;
      let ny = -hy * k * 0.5;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const lit = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / flat;
      // A pile's fibres catch the light on its slopes.
      const velvet = pile > 0 ? pile * 0.12 * (1 - nz) : 0;
      // Darker in a deep fold's hollow.
      const hollow = hollows ? 1 - (heap ? 0.2 : 0.35) * clamp01(hollows[at] / hollowDepth) : 1;
      // Its color where it lies on the carpet (in a heap, where on the flat carpet, face up or down).
      const up = !faces || faces[at] === 1;
      let rgb =
        cover > 0
          ? clothColor(
              up ? main : undersideMain,
              up ? patternColor : undersidePattern,
              depth[at],
              origins ? origins[at * 2] : x,
              origins ? origins[at * 2 + 1] : y,
              at,
              lit,
              hollow,
              velvet,
            )
          : null;
      if (rgb && stacks) {
        // In the shade of more layers of the heap between it and the light.
        const shade = clamp01((stackAt(i + stackX, j + stackY) - stacks[at]) * 1.5) * 0.3;
        rgb = rgb.map((v) => v * (1 - shade));
      }
      let alpha = cover;
      if (flaps) {
        if (rgb && over < 1) {
          // In the flap's shadow, where the flap lies between it and the light.
          const shadow =
            (flapAt(i + shadowX * 0.5, j + shadowY * 0.5) +
              flapAt(i + shadowX, j + shadowY) +
              flapAt(i + shadowX * 1.5, j + shadowY * 1.5)) /
            3;
          rgb = rgb.map((v) => v * (1 - 0.35 * shadow));
        }
        if (over > 0) {
          const top = clothColor(
            undersideMain,
            undersidePattern,
            flaps[at],
            x,
            y,
            at,
            lit,
            hollow,
            velvet,
          );
          alpha = over + cover * (1 - over);
          const under = rgb;
          rgb = under
            ? top.map((v, ch) => (v * over + under[ch] * cover * (1 - over)) / alpha)
            : top;
        }
      }
      if (rgb) {
        const p = at * 4;
        pixels[p] = rgb[0];
        pixels[p + 1] = rgb[1];
        pixels[p + 2] = rgb[2];
        pixels[p + 3] = alpha * 255;
      }
    }
  }
  if (layers) {
    // A heap's layers end in hard steps: smoothed where the layer on top changes, as an edge drawn smooth is.
    const sharp = pixels.slice();
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const at = j * w + i;
        const layer = layers[at];
        const changes =
          (i > 0 && layers[at - 1] !== layer) ||
          (i < w - 1 && layers[at + 1] !== layer) ||
          (j > 0 && layers[at - w] !== layer) ||
          (j < h - 1 && layers[at + w] !== layer);
        if (!changes) {
          continue;
        }
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let count = 0;
        for (let dj = -1; dj <= 1; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii >= 0 && jj >= 0 && ii < w && jj < h) {
              const q = (jj * w + ii) * 4;
              const alpha = sharp[q + 3];
              r += sharp[q] * alpha;
              g += sharp[q + 1] * alpha;
              b += sharp[q + 2] * alpha;
              a += alpha;
              count++;
            }
          }
        }
        const p = at * 4;
        if (a > 0) {
          pixels[p] = r / a;
          pixels[p + 1] = g / a;
          pixels[p + 2] = b / a;
        }
        pixels[p + 3] = a / count;
      }
    }
  }
  return pixels;
}

/** A strand of the fringe: a curve from its root under the cloth's edge to its tip, its width and its shade. */
export interface Strand {
  from: { x: number; y: number };
  control: { x: number; y: number };
  to: { x: number; y: number };
  width: number;
  /** Lighter or darker than the fringe's color, from -1 to 1. */
  shade: number;
}

/**
 * The fringe's strands along the two short ends: many thin ones close together, each rooted under the cloth's edge
 * and bent its own way, often across its neighbours, of lengths of their own; none reaching past the picture. The more
 * worn the carpet ({@link Carpet.ragged}), the more strands are missing and the more are broken short.
 */
export function fringeStrands(c: Carpet, body: CarpetBody): Strand[] {
  if (!c.fringe || body.fringe <= 0) {
    return [];
  }
  const rand = random(c.seed ^ 0x7f4a7c15);
  const short = Math.min(body.hw, body.hh) * 2;
  // Half as many again as the strands' own width would space them.
  const spacing = Math.max(0.8, (short * 0.008) / 1.5);
  const span = body.fringeAcross ? body.hh : body.hw;
  const strands: Strand[] = [];
  for (const side of [-1, 1]) {
    for (let v = -span * 0.94; v <= span * 0.94; v += spacing * between(rand, 0.7, 1.3)) {
      // Along the end (v) and out from it (u), turned to the picture's x and y.
      const point = (u: number, along: number) =>
        body.fringeAcross
          ? { x: body.cx + side * (body.hw + u), y: body.cy + along }
          : { x: body.cx + along, y: body.cy + side * (body.hh + u) };
      // The more worn the carpet, the more strands are gone, and the more are broken short.
      if (rand() < c.ragged * 0.35) {
        continue;
      }
      const broken = rand() < c.ragged * 0.45 ? between(rand, 0.25, 0.6) : 1;
      const length = body.fringe * between(rand, 0.55, 1.05) * broken;
      // Bent strongly its own way: its tip swung aside, its middle bowed, sometimes the other way.
      const swing = between(rand, -1, 1) * length * 0.75;
      const bow = between(rand, -1, 1) * length * 0.55;
      const root = -body.wobble * 1.5 - 1.5;
      let tipU = Math.sqrt(Math.max(0, length * length - swing * swing * 0.5));
      // Within the picture: the margin beyond the cloth is the fringe's length and a little more.
      tipU = Math.min(tipU, body.fringe * 1.08);
      const tipV = Math.max(-span * 1.04, Math.min(span * 1.04, v + swing));
      strands.push({
        from: point(root, v),
        control: point(tipU * 0.5, (v + tipV) / 2 + bow),
        to: point(tipU, tipV),
        width: Math.max(0.6, spacing * 1.5 * between(rand, 0.35, 0.55)),
        shade: between(rand, -1, 1),
      });
    }
  }
  // Drawn in a random order, so which lies over which differs from strand to strand.
  for (let i = strands.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [strands[i], strands[j]] = [strands[j], strands[i]];
  }
  return strands;
}

/**
 * A heap's fringe: the flat carpet's strands, folded with it (each the way its root is) and moved as the heap's bend
 * moves its picture; only those whose root is on top, not under another layer.
 */
export function heapStrands(c: Carpet): Strand[] {
  const heap = heapOf(c);
  // Where in the picture a point of the folded cloth shows: the bend undone, near enough.
  const unbent = (p: { x: number; y: number }) => {
    let q = p;
    for (let i = 0; i < 3; i++) {
      const b = heapBend(c, q.x, q.y);
      q = { x: q.x - (b.x - p.x), y: q.y - (b.y - p.y) };
    }
    return q;
  };
  const shown: Strand[] = [];
  for (const strand of fringeStrands(heap.rug, heap.body)) {
    let from = { x: strand.from.x + heap.x, y: strand.from.y + heap.y };
    let control = { x: strand.control.x + heap.x, y: strand.control.y + heap.y };
    let to = { x: strand.to.x + heap.x, y: strand.to.y + heap.y };
    for (const fold of heap.folds) {
      if (pastFold(fold, from.x, from.y) > 0) {
        from = turnedOver(fold, from.x, from.y);
        control = turnedOver(fold, control.x, control.y);
        to = turnedOver(fold, to.x, to.y);
      }
    }
    // On top where its root is: no cloth there, or the cloth on top there is the cloth at its root.
    const hit = heapTop(heap, from.x, from.y);
    const near = heap.body.wobble * 2 + 4;
    if (!hit || Math.hypot(hit.x - strand.from.x, hit.y - strand.from.y) < near) {
      shown.push({ ...strand, from: unbent(from), control: unbent(control), to: unbent(to) });
    }
  }
  return shown;
}

/** The fringe: each strand a thin curve with a darker edge, so crossing strands stay apart. */
function drawFringe(ctx: CanvasRenderingContext2D, c: Carpet, strands: readonly Strand[]): void {
  ctx.save();
  ctx.lineCap = 'round';
  for (const s of strands) {
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(s.from.x, s.from.y);
      ctx.quadraticCurveTo(s.control.x, s.control.y, s.to.x, s.to.y);
    };
    trace();
    ctx.strokeStyle = rgba(shadeColor(c.fringeColor, -0.45), 0.55);
    ctx.lineWidth = s.width + 0.8;
    ctx.stroke();
    trace();
    ctx.strokeStyle = shadeColor(c.fringeColor, s.shade * 0.14);
    ctx.lineWidth = s.width;
    ctx.stroke();
  }
  ctx.restore();
}

/** The carpet's picture, made once for what it is made from; null with no offscreen canvas (tests). */
function carpetCanvas(c: Carpet): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const key = JSON.stringify(c);
  const cached = made.get(key);
  if (cached) {
    return cached;
  }
  const scale = Math.min(1, MAX_PIXELS / Math.max(c.width, c.height));
  const w = Math.max(4, Math.round(c.width * scale));
  const h = Math.max(4, Math.round(c.height * scale));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(w, h);
  image.data.set(carpetPixels(c, w, h));
  ctx.putImageData(image, 0, 0);
  made.set(key, canvas);
  if (made.size > CACHED) {
    made.delete(made.keys().next().value!);
  }
  return canvas;
}

const made = new Map<string, OffscreenCanvas>();
const CACHED = 16;

/** The cloth's uneven outline: points round it, each moved out or in to where {@link inside} finds the edge. */
export function carpetOutline(c: Carpet, body: CarpetBody, count = 96): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * Math.PI * 2;
    // A point on the straight outline, and the way out from there.
    let x: number;
    let y: number;
    let nx: number;
    let ny: number;
    if (c.round) {
      nx = Math.cos(t);
      ny = Math.sin(t);
      x = body.cx + nx * body.hw;
      y = body.cy + ny * body.hh;
    } else {
      const sx = Math.cos(t) / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
      const sy = Math.sin(t) / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)));
      x = body.cx + sx * body.hw;
      y = body.cy + sy * body.hh;
      const onSide = Math.abs(sx) >= Math.abs(sy);
      nx = onSide ? Math.sign(sx) : 0;
      ny = onSide ? 0 : Math.sign(sy);
    }
    // Two steps of moving to where the edge is.
    for (let step = 0; step < 2; step++) {
      const d = inside(c, body, x, y);
      x += nx * d;
      y += ny * d;
    }
    return { x, y };
  });
}

/** Where there is no offscreen canvas (tests): the cloth as its uneven outline, with the pattern round it. */
function drawCarpetShape(ctx: CanvasRenderingContext2D, c: Carpet): void {
  const body = carpetBody(c);
  const outline = carpetOutline(c, body);
  ctx.beginPath();
  outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fillStyle = c.main;
  ctx.fill();
  if (c.pattern !== 'plain') {
    ctx.strokeStyle = c.patternColor;
    ctx.lineWidth = Math.max(1, Math.min(body.hw, body.hh) * 0.06);
    ctx.stroke();
  }
}
