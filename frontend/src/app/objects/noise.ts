/**
 * Deterministic randomness and noise for the object generators: the same seed always gives the same picture. The
 * Perlin noise follows Domination2's PerlinNoise2D (stateless lattice hashing, eight gradients, a quintic fade), with a
 * 32-bit hash instead of its 64-bit one: the values differ from Domination2's, the character does not.
 */

/** A random number generator: each call gives the next number in [0, 1). */
export type Random = () => number;

/** A new seed, for a design or a feature of one: any 32-bit number. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** Mulberry32: a small, fast generator whose sequence is fixed by the seed. */
export function random(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A number in [min, max) from the generator. */
export function between(rand: Random, min: number, max: number): number {
  return min + rand() * (max - min);
}

/** A whole number from min to max, both included. */
export function wholeBetween(rand: Random, min: number, max: number): number {
  return Math.floor(between(rand, min, max + 1));
}

/** A hash of a lattice point and a seed, as an unsigned 32-bit number. */
export function hash(x: number, y: number, seed: number): number {
  let h = (seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** {@link hash} as a number from 0 to 1 (never 1): the same for the same whole numbers and seed. */
export function unitHash(x: number, y: number, seed: number): number {
  return hash(x, y, seed) / 4294967296;
}

/** One of {@code list} (not empty), picked with {@code rand}, each as likely. */
export function pickOne<T>(rand: Random, list: readonly T[]): T {
  return list[Math.floor(rand() * list.length)];
}

const R = Math.SQRT1_2;
const GRADIENTS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [R, R],
  [-R, R],
  [R, -R],
  [-R, -R],
];

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function gradientDot(gx: number, gy: number, ox: number, oy: number, seed: number): number {
  const g = GRADIENTS[hash(gx, gy, seed) & 7];
  return g[0] * ox + g[1] * oy;
}

/** {@code n} modulo {@code k}, from 0 up to {@code k} also for a negative {@code n}. */
export function wrapped(n: number, k: number): number {
  return n - k * Math.floor(n / k);
}

/**
 * How many lattice cells of about {@code scale} there are in a {@code period}: a whole number, so that noise on them
 * repeats after it. The wavelength changes a little for it, the less the shorter it is.
 */
export function cellsIn(period: number, scale: number): number {
  return Math.max(1, Math.round(period / scale));
}

/**
 * Perlin noise in [-1, 1] at (x, y); {@code scale} is the wavelength, in the units of x and y. With a {@code period} it
 * repeats after that far both ways, seamlessly, its wavelength the nearest that fits; 0 (here and below) never repeats.
 */
export function perlin(x: number, y: number, scale: number, seed: number, period = 0): number {
  const cells = period ? cellsIn(period, scale) : 0;
  const sx = cells ? (x * cells) / period : x / scale;
  const sy = cells ? (y * cells) / period : y / scale;
  const left = Math.floor(sx);
  const upper = Math.floor(sy);
  const x0 = cells ? wrapped(left, cells) : left;
  const y0 = cells ? wrapped(upper, cells) : upper;
  const x1 = cells ? wrapped(left + 1, cells) : left + 1;
  const y1 = cells ? wrapped(upper + 1, cells) : upper + 1;
  const ox = sx - left;
  const oy = sy - upper;
  const top = lerp(
    gradientDot(x0, y0, ox, oy, seed),
    gradientDot(x1, y0, ox - 1, oy, seed),
    fade(ox),
  );
  const bottom = lerp(
    gradientDot(x0, y1, ox, oy - 1, seed),
    gradientDot(x1, y1, ox - 1, oy - 1, seed),
    fade(ox),
  );
  return Math.max(-1, Math.min(1, lerp(top, bottom, fade(oy)) * Math.SQRT2));
}

/** A value that varies over a picture, and how much it grows per unit of x and of y there. */
export interface Slope {
  value: number;
  dx: number;
  dy: number;
}

/**
 * {@link perlin}, times {@code amplitude}, added to {@code out} with how steeply it rises: for lighting a surface shaped
 * by noise without working its height out at the points beside each, too.
 */
export function addPerlinSlope(
  x: number,
  y: number,
  scale: number,
  seed: number,
  period: number,
  amplitude: number,
  out: Slope,
): void {
  const cells = period ? cellsIn(period, scale) : 0;
  const sx = cells ? (x * cells) / period : x / scale;
  const sy = cells ? (y * cells) / period : y / scale;
  const left = Math.floor(sx);
  const upper = Math.floor(sy);
  const x0 = cells ? wrapped(left, cells) : left;
  const y0 = cells ? wrapped(upper, cells) : upper;
  const x1 = cells ? wrapped(left + 1, cells) : left + 1;
  const y1 = cells ? wrapped(upper + 1, cells) : upper + 1;
  const ox = sx - left;
  const oy = sy - upper;
  const g00 = GRADIENTS[hash(x0, y0, seed) & 7];
  const g10 = GRADIENTS[hash(x1, y0, seed) & 7];
  const g01 = GRADIENTS[hash(x0, y1, seed) & 7];
  const g11 = GRADIENTS[hash(x1, y1, seed) & 7];
  const n00 = g00[0] * ox + g00[1] * oy;
  const n10 = g10[0] * (ox - 1) + g10[1] * oy;
  const n01 = g01[0] * ox + g01[1] * (oy - 1);
  const n11 = g11[0] * (ox - 1) + g11[1] * (oy - 1);
  const u = fade(ox);
  const v = fade(oy);
  const top = lerp(n00, n10, u);
  const bottom = lerp(n01, n11, u);
  // The chain rule over the two blends; the fade's own slope is 30 t² (t - 1)².
  const du = 30 * ox * ox * (ox - 1) * (ox - 1);
  const dv = 30 * oy * oy * (oy - 1) * (oy - 1);
  const alongX = lerp(
    lerp(g00[0], g10[0], u) + (n10 - n00) * du,
    lerp(g01[0], g11[0], u) + (n11 - n01) * du,
    v,
  );
  const alongY = lerp(lerp(g00[1], g10[1], u), lerp(g01[1], g11[1], u), v) + (bottom - top) * dv;
  const strength = amplitude * Math.SQRT2;
  const perUnit = strength * (cells ? cells / period : 1 / scale);
  out.value += lerp(top, bottom, v) * strength;
  out.dx += alongX * perUnit;
  out.dy += alongY * perUnit;
}

/**
 * Layers of Perlin noise, each half the wavelength and half the strength of the one before, in about [-1, 1]
 * (fractal Brownian motion).
 */
export function fbm(
  x: number,
  y: number,
  scale: number,
  seed: number,
  octaves = 4,
  period = 0,
): number {
  let sum = 0;
  let amplitude = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    sum += amplitude * perlin(x, y, scale / 2 ** octave, seed + octave * 1013, period);
    total += amplitude;
    amplitude /= 2;
  }
  return sum / total;
}

/**
 * The point moved by noise, as Domination2's domain warp does: a smooth, random displacement of up to about
 * {@code strength}, so shapes and textures sampled at the moved point look natural rather than regular.
 */
export function warp(
  x: number,
  y: number,
  scale: number,
  strength: number,
  seed: number,
  period = 0,
): { x: number; y: number } {
  return {
    x: x + perlin(x, y, scale, seed + 101, period) * strength,
    y: y + perlin(x, y, scale, seed + 211, period) * strength,
  };
}

/** The two nearest feature points of {@link cellular} noise and the lattice cell of the nearest. */
export interface Cells {
  /** Distance to the nearest feature point, in cells. */
  f1: number;
  /** Distance to the second nearest feature point, in cells; {@code f2 - f1} is small near the border of two cells. */
  f2: number;
  /** The lattice cell whose feature point is the nearest: the same for every point inside one cell shape. */
  cellX: number;
  cellY: number;
  /** The lattice cell whose feature point is the second nearest: the neighbor across the nearest border. */
  cell2X: number;
  cell2Y: number;
}

/**
 * Cellular (Worley) noise: one feature point jittered inside each lattice cell of {@code size}, and the distances from
 * (x, y) to the nearest two. The cells it outlines look like stones, cobbles or cracked ice; {@code jitter} from 0
 * (a square grid) to 1 (fully irregular) says how far a feature point may stray from its cell's center. With a
 * {@code period} the cells named are those within it, so what is drawn by their names repeats too.
 */
export function cellular(
  x: number,
  y: number,
  size: number,
  seed: number,
  jitter = 0.9,
  period = 0,
): Cells {
  const cells = period ? cellsIn(period, size) : 0;
  const sx = cells ? (x * cells) / period : x / size;
  const sy = cells ? (y * cells) / period : y / size;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  let f1 = Infinity;
  let f2 = Infinity;
  let cellX = x0;
  let cellY = y0;
  let cell2X = x0;
  let cell2Y = y0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = x0 + dx;
      const cy = y0 + dy;
      const h = cells ? hash(wrapped(cx, cells), wrapped(cy, cells), seed) : hash(cx, cy, seed);
      const px = cx + 0.5 + ((h & 0xffff) / 0xffff - 0.5) * jitter;
      const py = cy + 0.5 + ((h >>> 16) / 0xffff - 0.5) * jitter;
      const d = Math.hypot(px - sx, py - sy);
      if (d < f1) {
        f2 = f1;
        cell2X = cellX;
        cell2Y = cellY;
        f1 = d;
        cellX = cx;
        cellY = cy;
      } else if (d < f2) {
        f2 = d;
        cell2X = cx;
        cell2Y = cy;
      }
    }
  }
  if (cells) {
    cellX = wrapped(cellX, cells);
    cellY = wrapped(cellY, cells);
    cell2X = wrapped(cell2X, cells);
    cell2Y = wrapped(cell2Y, cells);
  }
  return { f1, f2, cellX, cellY, cell2X, cell2Y };
}

/** The twelve gradients of 3D Perlin noise: the directions to the edges of a cube. */
const GRADIENTS_3D: readonly (readonly [number, number, number])[] = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1],
];

function gradientDot3(
  gx: number,
  gy: number,
  gz: number,
  ox: number,
  oy: number,
  oz: number,
  seed: number,
): number {
  const g = GRADIENTS_3D[hash(gx, gy, seed ^ Math.imul(gz, 0x5bd1e995)) % 12];
  return g[0] * ox + g[1] * oy + g[2] * oz;
}

/**
 * Perlin noise in about [-1, 1] at (x, y, z), its wavelength 1: for what is shaped or textured in 3D, such as a rock,
 * whose surface then shows the noise as one solid would.
 */
export function perlin3(x: number, y: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const ox = x - x0;
  const oy = y - y0;
  const oz = z - z0;
  const u = fade(ox);
  const v = fade(oy);
  const w = fade(oz);
  const corner = (dx: number, dy: number, dz: number) =>
    gradientDot3(x0 + dx, y0 + dy, z0 + dz, ox - dx, oy - dy, oz - dz, seed);
  const near = lerp(
    lerp(corner(0, 0, 0), corner(1, 0, 0), u),
    lerp(corner(0, 1, 0), corner(1, 1, 0), u),
    v,
  );
  const far = lerp(
    lerp(corner(0, 0, 1), corner(1, 0, 1), u),
    lerp(corner(0, 1, 1), corner(1, 1, 1), u),
    v,
  );
  return Math.max(-1, Math.min(1, lerp(near, far, w)));
}

/** Where a point lies among the cells of {@link cellular3} noise, measured in cells. */
export interface Cell3 {
  /** Distance to the nearest feature point. */
  f1: number;
  /** Distance to the second nearest feature point; {@code f2 - f1} is small near the border of two cells. */
  f2: number;
  /** From the point to the nearest feature point. */
  toward: [number, number, number];
  /** The cell's own number, unsigned and 32-bit: the same for every point inside one cell. */
  cell: number;
}

/**
 * {@link cellular} noise in 3D, with cells of size 1: for what goes through a solid, such as a rock's grains, so that a
 * cut or a slope shows them as it shows the rest of it.
 */
export function cellular3(x: number, y: number, z: number, seed: number, jitter = 0.9): Cell3 {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  let f1 = Infinity;
  let f2 = Infinity;
  let cell = 0;
  let tx = 0;
  let ty = 0;
  let tz = 0;
  for (let dz = -1; dz <= 1; dz++) {
    const layer = seed ^ Math.imul(z0 + dz, 0x5bd1e995);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const h = hash(x0 + dx, y0 + dy, layer);
        const ox = x0 + dx + 0.5 + ((h & 1023) / 1023 - 0.5) * jitter - x;
        const oy = y0 + dy + 0.5 + (((h >>> 10) & 1023) / 1023 - 0.5) * jitter - y;
        const oz = z0 + dz + 0.5 + (((h >>> 20) & 1023) / 1023 - 0.5) * jitter - z;
        const d = ox * ox + oy * oy + oz * oz;
        if (d < f1) {
          f2 = f1;
          f1 = d;
          cell = h;
          tx = ox;
          ty = oy;
          tz = oz;
        } else if (d < f2) {
          f2 = d;
        }
      }
    }
  }
  return {
    f1: Math.sqrt(f1),
    f2: Math.sqrt(f2),
    toward: [tx, ty, tz],
    // Hashed again, so the number says nothing of where in its square the cell's point lies.
    cell: hash(cell | 0, 0x9e3779b9 | 0, seed),
  };
}
