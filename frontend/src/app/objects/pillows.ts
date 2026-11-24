import { BagLook, drawBags, PlacedBag, SUNKEN_RISE } from './bag-picture';
import { BagCut } from './cloth-bag';
import { between, random } from './noise';

/** Pillows and cushions seen from above, as stuffed bags of cloth (see cloth-bag.ts). */

/** A pillow, a cushion or a rolled-up mat: its box, turned about its middle, what it is made of and how it lies. */
export interface Stuffed {
  kind: 'pillow' | 'cushion' | 'roll';
  x: number;
  y: number;
  w: number;
  h: number;
  turn: number;
  round: boolean;
  /** How rounded its corners are, in pixels. */
  corner: number;
  color: string;
  leather: boolean;
  /** How grainy its cloth is, from 0 to 1. */
  grain: number;
  /** Of coarse sacking rather than linen. */
  sacking: boolean;
  /** From 0 (new) to 1: a worn one is flatter, its cloth looser and faded. */
  wear: number;
  /** From 0 (plumped up) to 1: a messy bed's pillow is rumpled, a head's hollow in it. */
  messiness: number;
  /** The color of a gilded cord along its edge; null for a plain seam. */
  trim: string | null;
  /** A roll's straps: where along it, as shares of its length, their color and width in pixels. */
  straps?: { at: number[]; color: string; width: number };
  seed: number;
}

/** How many shapes there are of a pillow or cushion of the same proportions, each also seen in a mirror. */
const SHAPES = 5;
/** How much wider than high a pillow's shape is made, at most this far from its own proportions. */
const PROPORTION_STEP = 0.1;
/** The messiness from which a head has left its hollow in a pillow. */
const SLEPT_ON = 0.35;

/** The pillow or cushion as a bag, its middle at (0, 0). */
export function stuffedBag(s: Stuffed): PlacedBag {
  const rand = random(s.seed ^ 0x3c6ef372);
  const which = Math.floor(rand() * SHAPES);
  const mirrored = rand() < 0.5;
  const ratio = Math.max(
    PROPORTION_STEP,
    Math.round(s.w / s.h / PROPORTION_STEP) * PROPORTION_STEP,
  );
  const size = { width: Number(ratio.toFixed(2)), height: 1 };
  // Steps of wear and messiness, so a slider moved a little does not shape it anew.
  const worn = Math.round(s.wear * 4) / 4;
  const messy = Math.round(s.messiness * 4) / 4;
  const vary = random((which * 7919) ^ 0x510e527f);
  const look: BagLook = {
    color: s.color,
    cloth: s.leather ? 'leather' : s.sacking ? 'sacking' : 'smooth',
    grain: s.grain,
    rumpled: 0.2 + 0.4 * s.messiness + 0.2 * s.wear,
    wear: s.wear * 0.8,
    seed: s.seed,
  };
  let cut: BagCut;
  if (s.kind === 'roll') {
    cut = { ...size, fill: 1, rolled: { straps: s.straps?.at ?? [] }, seed: which };
    look.straps = s.straps;
  } else if (s.kind === 'pillow') {
    cut = {
      ...size,
      fill: between(vary, 0.98, 1.06) - 0.15 * messy - 0.12 * worn,
      loose: between(vary, 0.15, 0.4) + 0.45 * messy,
      stiff: between(vary, 0.1, 0.2),
      dent:
        messy >= SLEPT_ON
          ? {
              x: between(vary, 0.35, 0.65),
              y: between(vary, 0.45, 0.6),
              radius: 0.24,
              depth: Number((0.2 + 0.22 * messy).toFixed(2)),
            }
          : undefined,
      seed: which,
    };
    // A linen case is open at one end, with a hem; a sacking one is sewn shut.
    if (!s.sacking) {
      look.hem = 0.1;
    }
  } else {
    cut = {
      ...size,
      round: s.round,
      corner: Number(Math.min(0.5, (s.corner / Math.min(s.w, s.h)) * 1.2).toFixed(2)),
      fill: between(vary, 0.85, 0.95) - 0.3 * worn,
      loose: 0.1 + 0.5 * worn,
      stiff: s.leather ? 0.7 : 0.5,
      button: s.trim === null,
      cells: 26,
      seed: which,
    };
    if (s.trim !== null) {
      look.piping = { color: s.trim, width: Math.max(2, Math.min(s.w, s.h) * 0.055) };
    }
  }
  const cord = look.piping?.width ?? 0;
  return {
    cut,
    look,
    x: 0,
    y: 0,
    width: s.w - cord,
    height: s.h - cord,
    turn: s.turn,
    mirrored,
    tall: { pillow: 1.15, cushion: 1.25, roll: 0.75 }[s.kind],
  };
}

/**
 * Draws the pillow or cushion, the context already turned as it is ({@link Stuffed.turn} about its middle): its picture
 * is turned back, so the light on it comes from the top left however it lies.
 */
export function drawStuffed(ctx: CanvasRenderingContext2D, s: Stuffed): void {
  const bag = stuffedBag(s);
  const cos = Math.abs(Math.cos(s.turn));
  const sin = Math.abs(Math.sin(s.turn));
  // Room for its shadow.
  const room = 6 + Math.min(s.w, s.h) * 0.2;
  const width = Math.ceil(cos * s.w + sin * s.h + 2 * room);
  const height = Math.ceil(sin * s.w + cos * s.h + 2 * room);
  ctx.save();
  ctx.translate(s.x + s.w / 2, s.y + s.h / 2);
  ctx.rotate(-s.turn);
  drawBags(
    ctx,
    [{ ...bag, x: width / 2, y: height / 2 }],
    -width / 2,
    -height / 2,
    width,
    height,
    SUNKEN_RISE,
  );
  ctx.restore();
}
