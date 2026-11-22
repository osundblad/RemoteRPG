import { Cells, cellular, fbm, hash, perlin } from './noise';
import { channels } from './object-generator';
import { Tone } from './tree-schemes';

/**
 * Foliage seen from above, rendered pixel by pixel rather than drawn as shapes: a height field of clumps of leaves (a
 * dome for the crown, big and middling clumps on it, fine leaf texture over all), lit from the top left by its slope,
 * with the hollows between clumps in shade and a ragged, gappy edge. That is what makes a crown look like leaves rather
 * than a cartoon cloud.
 */

/** How the foliage grows: a broadleaf crown, a bush of a few clumps, or a pine's spiky star of needles. */
export type FoliageKind = 'leafy' | 'bush' | 'pine';

/** The colours of the foliage, and what is sprinkled on it (blossoms, red leaves, snow), if anything. */
export interface FoliageColours {
  dark: string;
  base: string;
  light: string;
  accent: string | null;
  /** Whether the accent is snow, lying on the lit tops rather than scattered. */
  snow?: boolean;
  /** Colours for the clumps of leaves, one each (autumn's); when left out, all are {@code dark}, {@code base}, {@code light}. */
  tones?: readonly Tone[] | null;
}

/** The colour of a clump of leaves, by its pick (from 0 to 1): one of the tones, or the colours' own. */
export function toneOf(pick: number, colours: FoliageColours): Tone {
  const tones = colours.tones;
  return tones && tones.length > 0
    ? tones[Math.min(tones.length - 1, Math.floor(pick * tones.length))]
    : colours;
}

/** One clump of a bush, in the picture's pixels. */
export interface Clump {
  x: number;
  y: number;
  r: number;
}

/** The light: from the top left and above. */
const LIGHT = (() => {
  const l = [-0.55, -0.65, 0.55];
  const n = Math.hypot(l[0], l[1], l[2]);
  return l.map((v) => v / n) as [number, number, number];
})();

/** The largest texture made, in pixels across; bigger trees are drawn from it scaled up (foliage is soft anyway). */
const MAX_PIXELS = 640;

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/**
 * The foliage of a tree {@code size} pixels across with its crown of radius {@code r} round the middle, as a canvas to
 * draw over the picture (with a shadow, if wanted); null where there is no offscreen canvas (tests), so the caller draws
 * it some other way. For a bush, {@code clumps} gives its clumps.
 */
export function foliage(
  kind: FoliageKind,
  size: number,
  r: number,
  colours: FoliageColours,
  seed: number,
  clumps: readonly Clump[] = [],
): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const key = JSON.stringify([kind, size, r, colours, seed, clumps]);
  const cached = made.get(key);
  if (cached) {
    return cached;
  }
  const canvas = render(kind, size, r, colours, seed, clumps);
  if (canvas) {
    made.set(key, canvas);
    // Only the most recent few are kept: enough for a preview and a set's thumbnails.
    if (made.size > CACHED) {
      made.delete(made.keys().next().value!);
    }
  }
  return canvas;
}

/** Foliage already made, by what it was made from, so redrawing a preview or thumbnail is quick. */
const made = new Map<string, OffscreenCanvas>();
const CACHED = 32;

/** One pixel of foliage, at (x, y) of a texture with the crown's middle at c and its radius R. */
export function sampleFoliage(
  kind: FoliageKind,
  x: number,
  y: number,
  c: number,
  R: number,
  seed: number,
  clumps: readonly Clump[] = [],
): Sample {
  return kind === 'pine'
    ? pine(x, y, c, R, seed)
    : kind === 'bush'
      ? bush(x, y, clumps, R, seed)
      : leafy(x, y, c, R, seed);
}

function render(
  kind: FoliageKind,
  size: number,
  r: number,
  colours: FoliageColours,
  seed: number,
  clumps: readonly Clump[],
): OffscreenCanvas | null {
  const scale = Math.min(1, MAX_PIXELS / size);
  const n = Math.max(8, Math.round(size * scale));
  const ctx = new OffscreenCanvas(n, n).getContext('2d');
  if (!ctx) {
    return null;
  }
  const c = n / 2;
  const R = r * scale;
  const parts = clumps.map((k) => ({ x: k.x * scale, y: k.y * scale, r: k.r * scale }));

  // The height of the foliage at each pixel, and how much of the pixel it covers.
  const height = new Float32Array(n * n);
  const cover = new Float32Array(n * n);
  const cell = new Float32Array(n * n);
  const pick = new Float32Array(n * n);
  const pick2 = new Float32Array(n * n);
  const blend = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const sample = sampleFoliage(kind, x, y, c, R, seed, parts);
      height[i] = sample.height;
      cover[i] = sample.cover;
      cell[i] = sample.cell;
      pick[i] = sample.pick;
      pick2[i] = sample.pick2;
      blend[i] = sample.blend;
    }
  }

  // Each clump's colour, as channels: the dark, middle and light shades of one of the tones, or of the colours.
  const shades = (colours.tones?.length ? colours.tones : [colours]).map((tone) => ({
    dark: channels(tone.dark),
    base: channels(tone.base),
    light: channels(tone.light),
  }));
  const shadesOf = (p: number) =>
    shades[Math.min(shades.length - 1, Math.floor(p * shades.length))];
  const accent = colours.accent ? channels(colours.accent) : null;
  const image = ctx.createImageData(n, n);
  const steep = R * 0.9;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const a = cover[i];
      if (a <= 0) {
        continue;
      }
      const h = height[i];
      // The slope, from the neighbours' heights, gives the surface's normal; the light falls on it.
      const hx = height[y * n + Math.min(n - 1, x + 1)] - height[y * n + Math.max(0, x - 1)];
      const hy = height[Math.min(n - 1, y + 1) * n + x] - height[Math.max(0, y - 1) * n + x];
      let nx = -hx * steep;
      let ny = -hy * steep;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const lit = clamp01(nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
      // Hollows (low places) are in shade, tops catch more light; each clump a shade of its own.
      const side = (c - x + (c - y)) / (R * 2.8);
      const t = clamp01(lit * (0.45 + h * 0.75) - 0.05 + cell[i] + side * 0.35);
      const shaded = (p: number) => {
        const { dark, base, light } = shadesOf(p);
        return t < 0.5 ? mix(dark, base, t * 2) : mix(base, light, (t - 0.5) * 2);
      };
      const own = shaded(pick[i]);
      const [r0, g0, b0] =
        blend[i] > 0 && shades.length > 1 ? mix(own, shaded(pick2[i]), blend[i]) : own;
      let rr = r0;
      let gg = g0;
      let bb = b0;
      if (accent) {
        const patch = perlin(x, y, R * 0.5, seed + 31);
        if (colours.snow) {
          // Snow lies on the lit tops, more where the patches are.
          const snow = clamp01((t - 0.55) * 3) * clamp01(patch * 2 + 0.6);
          rr += (accent[0] - rr) * snow * 0.85;
          gg += (accent[1] - gg) * snow * 0.85;
          bb += (accent[2] - bb) * snow * 0.85;
        } else if (patch > 0.15 && hash(x >> 1, y >> 1, seed + 37) % 100 < 14 && t > 0.35) {
          // Blossoms or turned leaves, in patches, on the outer leaves.
          rr = accent[0] * (0.75 + t * 0.35);
          gg = accent[1] * (0.75 + t * 0.35);
          bb = accent[2] * (0.75 + t * 0.35);
        }
      }
      const k = i * 4;
      image.data[k] = rr;
      image.data[k + 1] = gg;
      image.data[k + 2] = bb;
      image.data[k + 3] = a * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return ctx.canvas;
}

function mix(a: number[], b: number[], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * A pixel of foliage: its height (0 at the ground), how much of it is covered (0 to 1), its clump's tone, and its
 * clump's pick (from 0 to 1) of the colours the clumps take.
 */
export interface Sample {
  height: number;
  cover: number;
  cell: number;
  pick: number;
  /** The pick of the neighbouring clump across the nearest border, and how much of its colour shows here (0 to 0.5). */
  pick2: number;
  blend: number;
}

const NONE: Sample = { height: 0, cover: 0, cell: 0, pick: 0, pick2: 0, blend: 0 };

/**
 * A clump's pick of the colours, the same over the whole clump, and its neighbour's across the nearest border: the
 * colours blend near the border, half and half on it, so a clump turned another colour has no hard edge.
 */
function picksOf(cells: Cells, seed: number): Pick<Sample, 'pick' | 'pick2' | 'blend'> {
  const near = Math.min(1, (cells.f2 - cells.f1) / 0.3);
  return {
    pick: hash(cells.cellX, cells.cellY, seed + 41) / 4294967296,
    pick2: hash(cells.cell2X, cells.cell2Y, seed + 41) / 4294967296,
    blend: 0.5 * (1 - near * near * (3 - 2 * near)),
  };
}

/** Fine leaves: a little height noise at two small scales, so the surface glitters like leaves in the light. */
function leaves(x: number, y: number, R: number, seed: number): number {
  return (
    perlin(x, y, Math.max(2, R * 0.03), seed + 11) * 0.035 +
    perlin(x, y, Math.max(1.5, R * 0.014), seed + 13) * 0.025
  );
}

/** A broadleaf crown: a dome of big and middling clumps of leaves, its edge ragged with clumps and gaps. */
function leafy(x: number, y: number, c: number, R: number, seed: number): Sample {
  const d = Math.hypot(x - c, y - c) / R;
  if (d > 1.15) {
    return NONE;
  }
  const big = cellular(x, y, R * 0.45, seed + 1);
  const mid = cellular(x, y, R * 0.2, seed + 2);
  const bumpBig = Math.max(0, 1 - big.f1 * big.f1 * 1.5);
  const bumpMid = Math.max(0, 1 - mid.f1 * mid.f1 * 1.8);
  // The crown's edge: a wobbling circle, pushed out where the clumps bulge.
  const edge =
    0.86 + fbm(x, y, R * 0.6, seed + 3, 3) * 0.12 + (bumpBig - 0.5) * 0.1 + (bumpMid - 0.5) * 0.08;
  if (d > edge + 0.04) {
    return NONE;
  }
  const dome = Math.sqrt(Math.max(0, 1 - d * d));
  const height = dome * 0.4 + bumpBig * 0.42 + bumpMid * 0.2 + leaves(x, y, R, seed);
  // Gaps between the leaves near the edge, and a soft edge.
  const gap = d > edge * 0.93 && perlin(x, y, Math.max(2, R * 0.04), seed + 17) < -0.42 ? 0 : 1;
  const cover = clamp01((edge + 0.04 - d) * R * 0.5) * gap;
  const tone = (hash(big.cellX, big.cellY, seed + 5) / 4294967296 - 0.5) * 0.12;
  // Each middling clump its own colour: a crown in autumn is many small patches turning.
  return { height, cover, cell: tone, ...picksOf(mid, seed) };
}

/** A bush: a few rounded clumps, each a dome of smaller clumps of leaves. */
function bush(x: number, y: number, clumps: readonly Clump[], R: number, seed: number): Sample {
  let dome = 0;
  let edgeReach = -1;
  for (const k of clumps) {
    const d = Math.hypot(x - k.x, y - k.y) / k.r;
    dome = Math.max(dome, Math.sqrt(Math.max(0, 1 - d * d)));
    edgeReach = Math.max(edgeReach, 1 - d);
  }
  const mid = cellular(x, y, R * 0.18, seed + 2);
  const bumpMid = Math.max(0, 1 - mid.f1 * mid.f1 * 1.8);
  const wobble = fbm(x, y, R * 0.4, seed + 3, 3) * 0.12 + (bumpMid - 0.5) * 0.12;
  const reach = edgeReach + wobble;
  if (reach < -0.04) {
    return NONE;
  }
  const height = dome * 0.55 + bumpMid * 0.3 + leaves(x, y, R, seed);
  const gap = reach < 0.06 && perlin(x, y, Math.max(2, R * 0.04), seed + 17) < -0.42 ? 0 : 1;
  const cover = clamp01((reach + 0.04) * R * 0.25) * gap;
  const tone = (hash(mid.cellX, mid.cellY, seed + 5) / 4294967296 - 0.5) * 0.1;
  return { height, cover, cell: tone, ...picksOf(mid, seed) };
}

/**
 * A pine from above: a spiky star of branches radiating from the top, tiers of them catching the light, the needles a
 * fine grain along the branches.
 */
function pine(x: number, y: number, c: number, R: number, seed: number): Sample {
  const dx = x - c;
  const dy = y - c;
  const d = Math.hypot(dx, dy) / R;
  if (d > 1.05) {
    return NONE;
  }
  const angle = Math.atan2(dy, dx);
  // Two layers of branch tips, the upper offset from the lower, each bending a little.
  // The branches wander, and each reaches out its own length.
  const around = Math.cos(angle) * R;
  const across = Math.sin(angle) * R;
  const bend =
    perlin(d * R, angle * 10, R * 0.25, seed + 4) * 0.7 +
    perlin(around, across, R * 0.35, seed + 9) * 2.2;
  const lower = Math.abs(Math.cos((angle * 26) / 2 + bend)) ** 2;
  const upper = Math.abs(Math.cos((angle * 18) / 2 + bend * 1.3 + 0.8)) ** 2;
  const reach = 0.5 + 0.5 * perlin(around, across, R * 0.18, seed + 10);
  const edge =
    0.8 +
    Math.max(lower * 0.14, upper * 0.1 - 0.04) * (0.4 + reach) +
    fbm(x, y, R * 0.3, seed + 3, 2) * 0.07;
  if (d > edge) {
    return NONE;
  }
  // Clumps of needles along the branches, and the needles' grain running out along them.
  const clump = cellular(x, y, R * 0.12, seed + 8);
  const bump = Math.max(0, 1 - clump.f1 * clump.f1 * 1.6);
  const needles = perlin(d * R * 0.12, angle * R * 0.7, 2, seed + 7) * 0.05;
  const tier = Math.cos(d * Math.PI * 5 + perlin(x, y, R * 0.5, seed + 6) * 2) * 0.05;
  const height =
    Math.sqrt(Math.max(0, 1 - d * d)) * 0.55 +
    (lower + upper) * 0.08 * d +
    bump * 0.18 +
    tier +
    needles;
  const cover = clamp01((edge - d) * R * 0.4);
  const tone = (hash(clump.cellX, clump.cellY, seed + 5) / 4294967296 - 0.5) * 0.1;
  return { height, cover, cell: tone, ...picksOf(clump, seed) };
}
