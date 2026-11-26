import { between, random } from './noise';
import { rgba, shade as shadeColor } from './object-generator';
import { withCastShadow } from './realism';
import { Fold, pastFold, turnedOver } from './carpet-fold';
import { carpetBody, CarpetBody, inside } from './carpet-shape';
import { heapBend, heapOf, heapTop } from './carpet-heap';
import { carpetPixels } from './carpet-pixels';

/**
 * Carpets seen from above, and cloth drawn like them (a table's cloth, a chair's cushions). A carpet is matte cloth,
 * rectangular or round, its outline and surface uneven by Perlin noise (no carpet lies perfectly flat or square); one
 * color, or with a border at its edge and/or a band a little inside it, both following its shape; a rectangular one
 * may have a fringe on its two short ends. It is drawn pixel by pixel: a height field of folds and weave, lit from the
 * top left by its slope, as the trees' foliage and the stones are. Leather is drawn as cloth is, but pebbled and
 * creased rather than woven, and with a soft sheen (see {@link Carpet.leather}). Its folds are in carpet-fold.ts, its
 * outline in carpet-shape.ts, a heap in carpet-heap.ts and its pixels in carpet-pixels.ts.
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
   * An outline other than a rectangle or a circle: an animal's pelt (a body, four legs and a neck). Left out,
   * {@link round} chooses.
   */
  shape?: 'pelt';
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

/** The largest picture made, in pixels on its longer side; larger carpets are drawn from it scaled up. */
const MAX_PIXELS = 900;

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
