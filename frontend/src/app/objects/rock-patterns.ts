import { Vec3 } from './gl-rock/rock-mesh';
import { cellular3, hash, perlin3 } from './noise';
import { RockPattern } from './rock-types';

/** How a rock's pattern looks: its palette (from 0 to 1 each), and the pattern's own color, size and strength. */
export interface PatternLook {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  pattern: RockPattern;
  patternColor: Vec3;
  /** How large the pattern is, 1 being its ordinary size. */
  patternScale: number;
  /** From 0 (not at all) to 1. */
  patternStrength: number;
}

/** A spot of a rock's surface: its color and the way it faces, which patterns change. */
export interface Surface {
  color: Vec3;
  normal: Vec3;
}

/**
 * Draws a pattern at {@code p} (in the rock's space, where it is about 2 across): what it makes of the surface there.
 * {@code pixel} is how much of the rock a pixel shows; what is finer is drawn as its mean.
 */
type Painter = (
  surface: Surface,
  p: Vec3,
  look: PatternLook,
  seed: number,
  pixel: number,
) => Surface;

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const part = (cell: number, shift: number) => ((cell >>> shift) & 255) / 255;

/** The normal leaning by {@code by}, {@code amount} of it. */
function leaning(normal: Vec3, by: Vec3, amount: number): Vec3 {
  const n: Vec3 = [
    normal[0] + by[0] * amount,
    normal[1] + by[1] * amount,
    normal[2] + by[2] * amount,
  ];
  const length = Math.hypot(...n) || 1;
  return [n[0] / length, n[1] / length, n[2] / length];
}

/** How much of what is {@code size} across shows at this many rock units a pixel: none below one pixel, all at three. */
const shown = (size: number, pixel: number) => clamp01((size / pixel - 1) / 2);

/**
 * The way a seed's pattern lies: an axis across its layers and along its veins and shards, tilted well from upright so it
 * shows from above.
 */
export function layerAxis(seed: number): Vec3 {
  const h = hash(seed | 0, 17, 0x2545f491);
  const around = part(h, 0) * Math.PI * 2;
  const tilt = 0.85 + part(h, 8) * 0.45;
  return [Math.sin(tilt) * Math.cos(around), Math.cos(tilt), Math.sin(tilt) * Math.sin(around)];
}

/** The point moved so that what is drawn at it comes out {@code times} as long along the axis. */
function stretched(p: Vec3, axis: Vec3, times: number): Vec3 {
  const less = (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2]) * (1 - 1 / times);
  return [p[0] - axis[0] * less, p[1] - axis[1] * less, p[2] - axis[2] * less];
}

/** The share of the grains that have the pattern's color. */
const ACCENTS = 0.16;

/** Mineral grains, each in one of the palette's colors or, now and then, in the pattern's. */
const speckles: Painter = (surface, p, look, seed, pixel) => {
  const f = 13 / look.patternScale;
  const bend = perlin3(p[0] * f * 1.7, p[1] * f * 1.7, p[2] * f * 1.7, seed + 41) * 0.35;
  const { cell } = cellular3(p[0] * f + bend, p[1] * f - bend, p[2] * f + bend, seed + 43);
  const pick = part(cell, 0);
  const grain =
    pick < ACCENTS
      ? look.patternColor
      : [look.a, look.b, look.c][Math.min(2, Math.floor(part(cell, 8) * 3))];
  const rest = (1 - ACCENTS) / 3;
  const mean: Vec3 = [0, 1, 2].map(
    (i) => ACCENTS * look.patternColor[i] + rest * (look.a[i] + look.b[i] + look.c[i]),
  ) as Vec3;
  const color = mix(mean, grain, shown(1 / f, pixel));
  return { ...surface, color: mix(surface.color, color, look.patternStrength) };
};

/** Bands across a tilted axis, a little bent, some in the pattern's color; the border of two is a small ledge. */
const layers: Painter = (surface, p, look, seed, pixel) => {
  const f = 6 / look.patternScale;
  const axis = layerAxis(seed);
  const bend =
    perlin3(p[0] * 1.3, p[1] * 1.3, p[2] * 1.3, seed + 47) * 0.22 +
    perlin3(p[0] * 5, p[1] * 5, p[2] * 5, seed + 53) * 0.03;
  const v = (p[0] * axis[0] + p[1] * axis[1] + p[2] * axis[2] + bend) * f;
  const band = Math.floor(v);
  const within = v - band;
  const colorOf = (i: number): Vec3 => {
    const h = hash(i, 5, seed + 59);
    const t = part(h, 8);
    return part(h, 0) < 0.22
      ? look.patternColor
      : t < 0.5
        ? mix(look.a, look.b, t * 2)
        : mix(look.b, look.c, t * 2 - 1);
  };
  const color = mix(colorOf(band), colorOf(band + 1), smooth((within - 0.75) / 0.25));
  const seen = look.patternStrength * shown(1 / f, pixel);
  const ledge = smooth(1 - Math.abs(within - 0.9) / 0.12);
  return {
    color: mix(surface.color, color, seen * 0.85),
    normal: leaning(surface.normal, axis, -ledge * seen * 0.45),
  };
};

/** Thin, winding lines in the pattern's color, strong ones and fine ones between them, mostly running one way. */
const veins: Painter = (surface, p, look, seed, pixel) => {
  const f = 1.5 / look.patternScale;
  const along = stretched(p, layerAxis(seed), 2.6);
  const line = (scale: number, thin: number, s: number) => {
    const q = along.map((v) => v * f * scale) as Vec3;
    const wx = perlin3(q[0] * 1.7, q[1] * 1.7, q[2] * 1.7, s + 1) * 0.6;
    const wy = perlin3(q[0] * 1.7 + 31.4, q[1] * 1.7, q[2] * 1.7, s + 2) * 0.6;
    const ridge = Math.abs(perlin3(q[0] + wx, q[1] + wy, q[2] - wx, s));
    // Never thinner than about a pixel, so a small rock's veins do not break up.
    const width = Math.max(thin, f * scale * pixel);
    return smooth(1 - ridge / width) * Math.min(1, thin / width + 0.35);
  };
  const vein = Math.max(line(1, 0.07, seed + 61), line(2.3, 0.045, seed + 67) * 0.55);
  return { ...surface, color: mix(surface.color, look.patternColor, vein * look.patternStrength) };
};

/** Small round holes, in the pattern's color inside, whose walls face their middle and so catch the light. */
const pits: Painter = (surface, p, look, seed, pixel) => {
  const f = 7 / look.patternScale;
  const { f1, toward, cell } = cellular3(p[0] * f, p[1] * f, p[2] * f, seed + 71);
  const radius = 0.26 + part(cell, 8) * 0.24;
  if (part(cell, 0) > 0.78 || f1 >= radius) {
    return surface;
  }
  const seen = look.patternStrength * shown(1 / f, pixel);
  const in01 = f1 / radius;
  const wall: Vec3 = [toward[0] / radius, toward[1] / radius, toward[2] / radius];
  return {
    color: mix(surface.color, look.patternColor, (1 - in01 ** 3) * seen * 0.85),
    normal: leaning(surface.normal, wall, smooth(in01) * seen * 0.9),
  };
};

/** Large areas of different colors, the palette's and the pattern's, with ragged borders; the rock's own noise stays. */
const patches: Painter = (surface, p, look, seed) => {
  const f = 1.9 / look.patternScale;
  const q = p.map((v) => v * f) as Vec3;
  const bend = (s: number) =>
    perlin3(q[0] * 1.8, q[1] * 1.8, q[2] * 1.8, s) * 0.5 +
    perlin3(q[0] * 6, q[1] * 6, q[2] * 6, s + 1) * 0.16;
  const { cell } = cellular3(
    q[0] + bend(seed + 73),
    q[1] + bend(seed + 79),
    q[2] + bend(seed + 83),
    seed + 89,
  );
  const color = [look.a, look.b, look.c, look.patternColor][cell & 3];
  // The rock's own light and dark, on the patch's color.
  const tone = (surface.color[0] + surface.color[1] + surface.color[2]) / 3;
  const usual = (look.b[0] + look.b[1] + look.b[2]) / 3;
  const toned = color.map((c) => c + (tone - usual) * 0.6) as Vec3;
  return { ...surface, color: mix(surface.color, toned, look.patternStrength) };
};

/** Long, flat faces, each facing its own way and a little lighter or darker, their edges in the pattern's color. */
const facets: Painter = (surface, p, look, seed, pixel) => {
  const f = 2.6 / look.patternScale;
  const q = stretched(p, layerAxis(seed), 2.4);
  const { f1, f2, cell } = cellular3(q[0] * f, q[1] * f, q[2] * f, seed + 97, 1);
  const way: Vec3 = [part(cell, 0) - 0.5, part(cell, 8) - 0.5, part(cell, 16) - 0.5];
  const tone = 0.85 + part(cell, 24) * 0.3;
  const face = surface.color.map((c) => c * tone) as Vec3;
  const edge = smooth(1 - (f2 - f1) / Math.max(0.07, f * pixel)) * 0.45;
  return {
    color: mix(surface.color, mix(face, look.patternColor, edge), look.patternStrength),
    normal: leaning(surface.normal, way, look.patternStrength * 1.1),
  };
};

const PAINTERS: Record<RockPattern, Painter> = {
  plain: (surface) => surface,
  speckles,
  layers,
  veins,
  pits,
  patches,
  facets,
};

/** The surface at {@code p} with the rock's pattern on it; the same seed always gives the same pattern. */
export const patterned: Painter = (surface, p, look, seed, pixel) =>
  look.patternStrength > 0 ? PAINTERS[look.pattern](surface, p, look, seed, pixel) : surface;
