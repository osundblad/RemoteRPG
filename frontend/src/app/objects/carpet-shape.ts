import { perlin, unitHash, warp } from './noise';
import { smoothstep } from './math';
import type { Carpet } from './carpets';

/**
 * Where a carpet's cloth lies within its picture, as numbers: its outline, uneven by noise (or a pelt's), how far
 * inside it a point is, and the folds of a crumpled one.
 */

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
export function crumpleOf(c: Carpet): number {
  return c.heap ? Math.max(0.5, c.crumple ?? 0) : (c.crumple ?? 0);
}

/**
 * A crumpled cloth's folds at (x, y), from 0 where it lies flat to about 1 on a fold's top: rounded ridges, like tubes,
 * along the lines where noise crosses nought, large ones and smaller wrinkles; stretched along one way for the cloth and
 * bent by a warp, so they flow one way here and another there; and bunched where the cloth is pushed together, flatter
 * between.
 */
export function foldsAt(c: Carpet, x: number, y: number, short: number): number {
  const angle = unitHash(0, 0, c.seed + 61) * Math.PI;
  const p = warp(x, y, short * 0.5, short * 0.15, c.seed + 63);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const u = (p.x * cos + p.y * sin) / 2.2;
  const v = -p.x * sin + p.y * cos;
  // A ridge's cross-section: highest on the line, rounded on top, meeting the flat cloth smoothly.
  const ridge = (noise: number, width: number) => smoothstep(1 - width, 1, 1 - Math.abs(noise));
  const large = ridge(perlin(u, v, short * 0.6, c.seed + 67), 0.35);
  const small = ridge(perlin(u, v, short * 0.24, c.seed + 71), 0.3);
  const bunched = smoothstep(-0.3, 0.5, perlin(x, y, short * 0.8, c.seed + 73));
  return large * (0.45 + 0.55 * bunched) * 0.75 + small * bunched * 0.35;
}

/** {@link inside}, with the cloth's folds at the point already found (0 for a cloth not crumpled). */
export function insideWith(
  c: Carpet,
  body: CarpetBody,
  x: number,
  y: number,
  folds: number,
): number {
  const short = Math.min(body.hw, body.hh) * 2;
  // The whole carpet bent a little, as cloth lies.
  const p = warp(x - body.cx, y - body.cy, short * 0.6, body.wobble * 0.8, c.seed + 3);
  let distance: number;
  if (c.shape === 'pelt') {
    distance = peltInside(p.x, p.y, body.hw, body.hh);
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
