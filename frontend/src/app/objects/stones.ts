import { DEFAULT_SHAPE, makeRock, RockMesh, RockShape, Vec3 } from './gl-rock/rock-mesh';
import { between, perlin3, random, Random } from './noise';
import {
  baseSpec,
  channels,
  Field,
  flag,
  NumberField,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  Settings,
  text,
} from './object-generator';
import { withCastShadow } from './realism';

/**
 * Boulders, shaped as gl-rock shapes its rocks (gl-rock/rock-mesh.ts) and seen from straight above: the mesh is
 * rasterized looking down, keeping the highest surface at each pixel (four samples a pixel, for smooth edges), and each
 * pixel is coloured as gl-rock's shader colours a rock (a palette of three colours picked by fractal noise, with ridged
 * noise for cracks), lit from the top left, darker near the ground; moss, lichen, snow and a wet sheen on top.
 */

/** The kinds of rock, by the colours of gl-rock's palette they give, and how strong its colour noise and cracks are. */
export const ROCK_TYPES: Record<
  string,
  { label: string; a: string; b: string; c: string; colorStrength: number; cracksStrength: number }
> = {
  granite: {
    label: 'Granite',
    a: '#6f6d69',
    b: '#8e8a84',
    c: '#b9b4ab',
    colorStrength: 1,
    cracksStrength: 0.3,
  },
  sandstone: {
    label: 'Sandstone',
    // gl-rock's own palette.
    a: '#806650',
    b: '#99735e',
    c: '#b5a896',
    colorStrength: 1,
    cracksStrength: 0.25,
  },
  basalt: {
    label: 'Basalt',
    a: '#2e2f33',
    b: '#46474c',
    c: '#63646a',
    colorStrength: 1,
    cracksStrength: 0.35,
  },
  limestone: {
    label: 'Limestone',
    a: '#a19c90',
    b: '#c0bbae',
    c: '#dcd8cc',
    colorStrength: 1,
    cracksStrength: 0.2,
  },
  slate: {
    label: 'Slate',
    a: '#3b434c',
    b: '#525c66',
    c: '#6e7782',
    colorStrength: 1,
    cracksStrength: 0.4,
  },
  marble: {
    label: 'Marble',
    a: '#bfbab1',
    b: '#dedad2',
    c: '#f3f1ec',
    colorStrength: 1,
    cracksStrength: 0.15,
  },
};

/** gl-rock's mesh settings, as fields with its bounds. */
const SHAPE_FIELDS: readonly NumberField[] = [
  {
    key: 'noiseScale',
    label: 'Noise scale',
    title: 'How fine the noise that distorts the rock is',
    type: 'number',
    min: 0.5,
    max: 5,
    step: 0.05,
    group: 'Shape',
  },
  {
    key: 'noiseStrength',
    label: 'Noise strength',
    title: 'How far the noise moves the surface: lumpier',
    type: 'number',
    min: 0,
    max: 0.5,
    step: 0.01,
    group: 'Shape',
  },
  {
    key: 'scrapeCount',
    label: 'Scrape count',
    title: 'How many spots are scraped flat: more faces and edges',
    type: 'number',
    min: 0,
    max: 15,
    step: 1,
    group: 'Shape',
  },
  {
    key: 'scrapeMinDist',
    label: 'Scrape min dist',
    title: 'How far apart the scraped spots are at least',
    type: 'number',
    min: 0.1,
    max: 1,
    step: 0.01,
    group: 'Shape',
  },
  {
    key: 'scrapeStrength',
    label: 'Scrape strength',
    title: 'How deep each scrape cuts',
    type: 'number',
    min: 0.1,
    max: 0.6,
    step: 0.01,
    group: 'Shape',
  },
  {
    key: 'scrapeRadius',
    label: 'Scrape radius',
    title: 'How wide each scrape is',
    type: 'number',
    min: 0.1,
    max: 0.5,
    step: 0.01,
    group: 'Shape',
  },
  ...(['X', 'Y', 'Z'] as const).map((axis): NumberField => ({
    key: `scale${axis}`,
    label: `Scale ${axis}`,
    title:
      axis === 'Y'
        ? 'How tall the rock is: a taller one casts a longer shadow'
        : 'How far the rock stretches this way',
    type: 'number',
    min: 1,
    max: 2,
    step: 0.05,
    group: 'Shape',
  })),
];

const FIELDS: readonly Field[] = [
  {
    key: 'rockType',
    label: 'Rock type',
    title: "Sets the palette and the noise's strengths for a kind of rock, to change from there",
    type: 'select',
    options: Object.entries(ROCK_TYPES).map(([value, t]) => ({ value, label: t.label })),
  },
  {
    key: 'count',
    label: 'Boulders',
    title: 'How many boulders lie together',
    type: 'number',
    min: 1,
    max: 5,
    step: 1,
  },
  { key: 'size', label: 'Size (squares across)', type: 'number', min: 0.5, max: 12, step: 0.5 },
  {
    key: 'blocksVision',
    label: 'Blocks vision',
    type: 'checkbox',
    title: 'With fog of war, the PCs cannot see past it',
  },
  {
    key: 'overhead',
    label: 'Over the tokens',
    type: 'checkbox',
    title: 'Drawn over the tokens, and see-through while a token is under it',
  },
  ...SHAPE_FIELDS,
  {
    key: 'aColor',
    label: 'Color A',
    title: "The palette's darkest colour (gl-rock's aColor)",
    type: 'color',
    group: 'Texture',
  },
  { key: 'bColor', label: 'Color B', type: 'color', group: 'Texture' },
  {
    key: 'cColor',
    label: 'Color C',
    title: "The palette's lightest colour",
    type: 'color',
    group: 'Texture',
  },
  {
    key: 'colorStrength',
    label: 'Color strength',
    title: 'How strongly the palette shows: low is dark',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    group: 'Texture',
  },
  {
    key: 'cracksStrength',
    label: 'Cracks strength',
    title: 'How strongly the cracks and veins show',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.01,
    group: 'Texture',
  },
  {
    key: 'moss',
    label: 'Moss',
    title: 'Moss on the tops and the shaded sides, from none to much',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    group: 'Surface',
  },
  {
    key: 'lichen',
    label: 'Lichen',
    title: 'Spots of pale and orange lichen on the lit sides',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    group: 'Surface',
  },
  {
    key: 'snow',
    label: 'Snow',
    title: 'Snow on the flatter tops, from none to a thick cap',
    type: 'number',
    min: 0,
    max: 1,
    step: 0.05,
    group: 'Surface',
  },
  {
    key: 'wet',
    label: 'Wet',
    title: 'Darker, with a sheen where the light catches it, as by water',
    type: 'checkbox',
    group: 'Surface',
  },
];

/** A rock type's settings: its palette and its noise's strengths. */
export function rockTypeSettings(type: string): Settings {
  const t = ROCK_TYPES[type] ?? ROCK_TYPES['granite'];
  return {
    aColor: t.a,
    bColor: t.b,
    cColor: t.c,
    colorStrength: t.colorStrength,
    cracksStrength: t.cracksStrength,
  };
}

/** How a rock looks: its palette, noise, and what lies on it. */
export interface RockLook {
  a: [number, number, number];
  b: [number, number, number];
  c: [number, number, number];
  colorStrength: number;
  cracksStrength: number;
  moss: number;
  lichen: number;
  snow: number;
  wet: boolean;
}

/** The setting as a {@code #rrggbb} colour, or {@code otherwise}. */
function colour(settings: Settings, key: string, otherwise: string): string {
  const value = text(settings, key);
  return /^#[0-9a-f]{6}$/i.test(value) ? value : otherwise;
}

const unit = (hex: string): [number, number, number] =>
  channels(hex).map((c) => c / 255) as [number, number, number];

export function lookOf(settings: Settings): RockLook {
  const n = (key: string) => numberSetting(STONES, key, settings);
  const type = ROCK_TYPES[text(settings, 'rockType')] ?? ROCK_TYPES['granite'];
  return {
    a: unit(colour(settings, 'aColor', type.a)),
    b: unit(colour(settings, 'bColor', type.b)),
    c: unit(colour(settings, 'cColor', type.c)),
    colorStrength: n('colorStrength'),
    cracksStrength: n('cracksStrength'),
    moss: n('moss'),
    lichen: n('lichen'),
    snow: n('snow'),
    wet: flag(settings, 'wet'),
  };
}

export function shapeOf(settings: Settings): RockShape {
  const n = (key: string) => numberSetting(STONES, key, settings);
  return {
    noiseScale: n('noiseScale'),
    noiseStrength: n('noiseStrength'),
    scrapeCount: Math.round(n('scrapeCount')),
    scrapeMinDist: n('scrapeMinDist'),
    scrapeStrength: n('scrapeStrength'),
    scrapeRadius: n('scrapeRadius'),
    scale: [n('scaleX'), n('scaleY'), n('scaleZ')],
  };
}

/**
 * A shape a little different from the given one, as gl-rock's "Vary" makes it: each setting moved a little at random
 * within its bounds. Boulders lying together are varied so, each its own.
 */
export function varied(shape: RockShape, rand: Random): RockShape {
  const vary = (value: number, by: number, min: number, max: number) =>
    Math.max(min, Math.min(max, value + between(rand, -by, by)));
  return {
    noiseScale: vary(shape.noiseScale, 0.05, 0.5, 5),
    noiseStrength: vary(shape.noiseStrength, 0.05, 0, 0.5),
    scrapeCount: Math.round(vary(shape.scrapeCount, 2, 0, 15)),
    scrapeMinDist: vary(shape.scrapeMinDist, 0.05, 0.1, 1),
    scrapeStrength: vary(shape.scrapeStrength, 0.05, 0.1, 0.6),
    scrapeRadius: vary(shape.scrapeRadius, 0.05, 0.1, 0.5),
    scale: shape.scale.map((s) => vary(s, 0.1, 1, 2)) as Vec3,
  };
}

/** The light, in the rock's space (x across, y up, z down the picture): from the top left and above. */
const LIGHT: Vec3 = (() => {
  const l: Vec3 = [-0.55, 0.55, -0.65];
  const length = Math.hypot(...l);
  return l.map((v) => v / length) as Vec3;
})();

/** The highest surface of a rock seen from above, sampled on a grid: its height, normal and point, where covered. */
export interface TopView {
  size: number;
  covered: Uint8Array;
  height: Float32Array;
  normal: Float32Array;
  point: Float32Array;
  /** The rock's lowest and highest points. */
  low: number;
  high: number;
}

/**
 * The rock rasterized from above on a grid of {@code size} × {@code size}, the rock's widest reach fitted within it,
 * turned {@code turn} radians about its upright axis: at each sample the highest surface's height, its normal and its
 * point, interpolated across the triangle it lies in.
 */
export function topView(mesh: RockMesh, size: number, turn = 0): TopView {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const turned = mesh.positions.map((p): Vec3 => [
    p[0] * cos - p[2] * sin,
    p[1],
    p[0] * sin + p[2] * cos,
  ]);
  const normals = mesh.normals.map((n): Vec3 => [
    n[0] * cos - n[2] * sin,
    n[1],
    n[0] * sin + n[2] * cos,
  ]);
  const reach = Math.max(...turned.map((p) => Math.hypot(p[0], p[2]))) || 1;
  const k = (size * 0.49) / reach;
  const sx = turned.map((p) => size / 2 + p[0] * k);
  const sy = turned.map((p) => size / 2 + p[2] * k);
  const view: TopView = {
    size,
    covered: new Uint8Array(size * size),
    height: new Float32Array(size * size).fill(-Infinity),
    normal: new Float32Array(size * size * 3),
    point: new Float32Array(size * size * 3),
    low: Math.min(...turned.map((p) => p[1])),
    high: Math.max(...turned.map((p) => p[1])),
  };
  for (const [a, b, c] of mesh.cells) {
    const x0 = Math.max(0, Math.floor(Math.min(sx[a], sx[b], sx[c])));
    const x1 = Math.min(size - 1, Math.ceil(Math.max(sx[a], sx[b], sx[c])));
    const y0 = Math.max(0, Math.floor(Math.min(sy[a], sy[b], sy[c])));
    const y1 = Math.min(size - 1, Math.ceil(Math.max(sy[a], sy[b], sy[c])));
    const area = (sx[b] - sx[a]) * (sy[c] - sy[a]) - (sx[c] - sx[a]) * (sy[b] - sy[a]);
    if (Math.abs(area) < 1e-9) {
      continue;
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const wa = ((sx[b] - px) * (sy[c] - py) - (sx[c] - px) * (sy[b] - py)) / area;
        const wb = ((sx[c] - px) * (sy[a] - py) - (sx[a] - px) * (sy[c] - py)) / area;
        const wc = 1 - wa - wb;
        if (wa < 0 || wb < 0 || wc < 0) {
          continue;
        }
        const h = wa * turned[a][1] + wb * turned[b][1] + wc * turned[c][1];
        const i = y * size + x;
        if (h <= view.height[i]) {
          continue;
        }
        view.covered[i] = 1;
        view.height[i] = h;
        for (let d = 0; d < 3; d++) {
          view.normal[i * 3 + d] = wa * normals[a][d] + wb * normals[b][d] + wc * normals[c][d];
          view.point[i * 3 + d] = wa * turned[a][d] + wb * turned[b][d] + wc * turned[c][d];
        }
      }
    }
  }
  return view;
}

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};

/** gl-rock's fractal noise, in [0, 1]: octaves of noise, each twice as fine and {@code persistence} as strong. */
function fbm3(
  x: number,
  y: number,
  z: number,
  octaves: number,
  persistence: number,
  seed: number,
): number {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amplitude * (perlin3(x, y, z, seed + o * 131) * 0.5 + 0.5);
    total += amplitude;
    amplitude *= persistence;
    x *= 2;
    y *= 2;
    z *= 2;
  }
  return sum / total;
}

/** gl-rock's ridged fractal, in [0, 1]: thin bright lines where the noise passes zero, its cracks. */
function ridge(
  x: number,
  y: number,
  z: number,
  octaves: number,
  persistence: number,
  seed: number,
): number {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amplitude * (1 - Math.abs(perlin3(x, y, z, seed + o * 173))) ** 8;
    total += amplitude;
    amplitude *= persistence;
    x *= 2;
    y *= 2;
    z *= 2;
  }
  return sum / total;
}

/** gl-rock's palette: black below a quarter, then from colour A to B, and from B to C. */
function palette(t: number, look: RockLook): [number, number, number] {
  if (t < 0.25) {
    return [0, 0, 0];
  }
  const [from, to, u] =
    t < 0.5 ? [look.a, look.b, (t - 0.25) / 0.25] : [look.b, look.c, (t - 0.5) / 0.5];
  return [
    from[0] + (to[0] - from[0]) * u,
    from[1] + (to[1] - from[1]) * u,
    from[2] + (to[2] - from[2]) * u,
  ];
}

const MOSS_DARK: Vec3 = [0.27, 0.33, 0.13];
const MOSS_LIGHT: Vec3 = [0.47, 0.54, 0.22];
const LICHEN_PALE: Vec3 = [0.79, 0.78, 0.6];
const LICHEN_ORANGE: Vec3 = [0.8, 0.52, 0.2];
const SNOW: Vec3 = [0.93, 0.95, 0.97];

const mix = (a: readonly number[], b: readonly number[], t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * The rock's pixels from above, {@code size} × {@code size} RGBA: four samples of its {@link topView} a pixel (the
 * share covered is the pixel's alpha), each pixel coloured as gl-rock's shader colours it and lit from the top left.
 */
export function rockPixels(
  mesh: RockMesh,
  look: RockLook,
  size: number,
  seed: number,
  turn = 0,
): Uint8ClampedArray {
  const view = topView(mesh, size * 2, turn);
  const pixels = new Uint8ClampedArray(size * size * 4);
  const span = view.high - view.low || 1;
  const n: Vec3 = [0, 0, 0];
  const p: Vec3 = [0, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // The pixel's four samples: how many are covered, and their mean height, normal and point.
      let count = 0;
      let h = 0;
      n[0] = n[1] = n[2] = p[0] = p[1] = p[2] = 0;
      for (const [dx, dy] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ]) {
        const i = (y * 2 + dy) * view.size + x * 2 + dx;
        if (!view.covered[i]) {
          continue;
        }
        count++;
        h += view.height[i];
        for (let d = 0; d < 3; d++) {
          n[d] += view.normal[i * 3 + d];
          p[d] += view.point[i * 3 + d];
        }
      }
      if (count === 0) {
        continue;
      }
      h /= count;
      const length = Math.hypot(n[0], n[1], n[2]) || 1;
      const nx = n[0] / length;
      const ny = n[1] / length;
      const nz = n[2] / length;
      const [px, py, pz] = [p[0] / count, p[1] / count, p[2] / count];

      // gl-rock's colour: the palette by fractal noise, then cracks added and taken away by two ridged noises.
      const t = fbm3(px * 10, py * 10, pz * 10, 5, 0.8, seed);
      let colour = palette(t, look).map((c) => c * look.colorStrength) as Vec3;
      const cracks =
        look.cracksStrength *
        (ridge(px, py, pz, 4, 0.8, seed + 7) -
          ridge(px + 4343.3, py + 4343.3, pz + 4343.3, 4, 0.8, seed + 11));
      colour = colour.map((c) => c + cracks) as Vec3;

      const lit = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const up = clamp01(ny);
      const patches = fbm3(px * 3, py * 3, pz * 3, 3, 0.5, seed + 23);
      // Moss on the tops and the shaded sides, in patches; lichen in spots on the lit ones.
      if (look.moss > 0) {
        // In patches: a little moss covers a few, much covers most; the shaded sides first.
        const grows = (patches - 0.5) * 8 + (look.moss * 2 - 1.2) * 2 + (0.2 - lit);
        const moss = smooth(grows * 0.5 + 0.5) * smooth(ny * 2.5 + 0.3);
        colour = mix(
          colour,
          mix(MOSS_DARK, MOSS_LIGHT, perlin3(px * 20, py * 20, pz * 20, seed + 29) * 0.5 + 0.5),
          moss,
        );
      }
      if (look.lichen > 0) {
        const spot = perlin3(px * 9, py * 9, pz * 9, seed + 31);
        if (spot > 0.55 - look.lichen * 0.45 && lit > -0.1) {
          const orange = perlin3(px * 2, py * 2, pz * 2, seed + 37) > 0.25;
          colour = mix(
            colour,
            orange ? LICHEN_ORANGE : LICHEN_PALE,
            smooth((spot - 0.55 + look.lichen * 0.45) * 8) * 0.85,
          );
        }
      }
      let snowy = 0;
      if (look.snow > 0) {
        // On the flattest tops first, its edge ragged; much snow reaches down the sides.
        snowy = smooth((up - (1 - look.snow * 0.45)) * 6 + (patches - 0.5) * 2.5);
        colour = mix(colour, SNOW, snowy);
      }
      if (look.wet) {
        colour = colour.map((c) => c * 0.62) as Vec3;
      }

      // Lit as gl-rock lights it, an ambient part and one by the light, darker near the ground.
      const near = 0.62 + 0.38 * smooth(((h - view.low) / span) * 1.6);
      let shadeOf = (0.6 + 0.5 * lit) * near;
      if (snowy > 0) {
        shadeOf = shadeOf * (1 - snowy * 0.4) + snowy * 0.4 * near;
      }
      let rgb = colour.map((c) => c * shadeOf) as Vec3;
      if (look.wet) {
        // A sheen where the light glances off towards the eye above.
        const hx = LIGHT[0];
        const hy = LIGHT[1] + 1;
        const hz = LIGHT[2];
        const hl = Math.hypot(hx, hy, hz);
        const sheen = clamp01((nx * hx + ny * hy + nz * hz) / hl) ** 30 * 0.6;
        rgb = rgb.map((c) => c + sheen) as Vec3;
      }
      const k = (y * size + x) * 4;
      pixels[k] = rgb[0] * 255;
      pixels[k + 1] = rgb[1] * 255;
      pixels[k + 2] = rgb[2] * 255;
      pixels[k + 3] = (count / 4) * 255;
    }
  }
  return pixels;
}

/** The largest texture made, in pixels across; larger boulders are drawn from it scaled up. */
const MAX_PIXELS = 360;

/** Textures already made, by what they were made from, so a preview redraws quickly. */
const made = new Map<string, OffscreenCanvas>();
const CACHED = 24;

/** The rock's picture from above, {@code size} pixels across at most {@link MAX_PIXELS}; null with no offscreen canvas. */
function rockCanvas(
  shape: RockShape,
  look: RockLook,
  size: number,
  seed: number,
  turn: number,
): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const n = Math.max(8, Math.min(MAX_PIXELS, Math.round(size)));
  const key = JSON.stringify([shape, look, n, seed, turn]);
  const cached = made.get(key);
  if (cached) {
    return cached;
  }
  const canvas = new OffscreenCanvas(n, n);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(n, n);
  image.data.set(rockPixels(makeRock(shape, seed), look, n, seed, turn));
  ctx.putImageData(image, 0, 0);
  made.set(key, canvas);
  if (made.size > CACHED) {
    made.delete(made.keys().next().value!);
  }
  return canvas;
}

/** A boulder of a group: where it lies (its middle and radius, in pixels), its shape, seed and turn. */
export interface Boulder {
  x: number;
  y: number;
  r: number;
  shape: RockShape;
  seed: number;
  turn: number;
}

/**
 * Where the boulders lie within a circle of radius {@code r} round (c, c): one alone fills it; of several, the first
 * is the largest, near the middle, and the others smaller round it, each varied from the shape and each inside the
 * circle. The smallest come first, so the larger are drawn over them.
 */
export function layout(
  shape: RockShape,
  count: number,
  c: number,
  r: number,
  seed: number,
): Boulder[] {
  const rand = random(seed ^ 0x51ed270b);
  if (count <= 1) {
    return [{ x: c, y: c, r, shape, seed, turn: rand() * Math.PI * 2 }];
  }
  const start = rand() * Math.PI * 2;
  const boulders: Boulder[] = [];
  const main = r * between(rand, 0.5, 0.6);
  const off = between(rand, 0, r - main) * 0.3;
  boulders.push({
    x: c + Math.cos(start + Math.PI) * off,
    y: c + Math.sin(start + Math.PI) * off,
    r: main,
    shape,
    seed,
    turn: rand() * Math.PI * 2,
  });
  for (let i = 1; i < count; i++) {
    const br = r * between(rand, 0.22, 0.38);
    const angle = start + ((i - 1) / (count - 1)) * Math.PI * 1.6 + between(rand, -0.3, 0.3);
    const d = (r - br) * between(rand, 0.75, 1);
    boulders.push({
      x: c + Math.cos(angle) * d,
      y: c + Math.sin(angle) * d,
      r: br,
      shape: varied(shape, rand),
      seed: (seed + i * 7919) >>> 0,
      turn: rand() * Math.PI * 2,
    });
  }
  return boulders.sort((a, b) => a.r - b.r);
}

/**
 * Where there is no offscreen canvas (tests): the boulder as its outline from above (the hull of its mesh's footprint),
 * filled with its middle colour lit from the top left.
 */
function drawOutline(ctx: CanvasRenderingContext2D, boulder: Boulder, look: RockLook): void {
  const mesh = makeRock(boulder.shape, boulder.seed);
  const cos = Math.cos(boulder.turn);
  const sin = Math.sin(boulder.turn);
  const footprint = mesh.positions.map((p) => ({
    x: p[0] * cos - p[2] * sin,
    y: p[0] * sin + p[2] * cos,
  }));
  const reach = Math.max(...footprint.map((p) => Math.hypot(p.x, p.y))) || 1;
  const k = (boulder.r * 0.98) / reach;
  const hull = convexHull(footprint).map((p) => ({
    x: boulder.x + p.x * k,
    y: boulder.y + p.y * k,
  }));
  ctx.beginPath();
  hull.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  const toHex = (c: readonly number[]) =>
    `#${c
      .map((v) =>
        Math.round(clamp01(v) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  const gradient = ctx.createRadialGradient(
    boulder.x - boulder.r * 0.35,
    boulder.y - boulder.r * 0.35,
    boulder.r * 0.1,
    boulder.x,
    boulder.y,
    boulder.r,
  );
  gradient.addColorStop(0, toHex(look.c));
  gradient.addColorStop(1, toHex(look.a));
  ctx.fillStyle = gradient;
  ctx.fill();
}

/** The convex hull of the points (Andrew's monotone chain), counter-clockwise. */
export function convexHull(
  points: readonly { x: number; y: number }[],
): { x: number; y: number }[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) {
    return sorted;
  }
  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number },
  ) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: { x: number; y: number }[]) => {
    const out: { x: number; y: number }[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) {
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

export const STONES: ObjectGenerator = {
  id: 'stone',
  label: 'Stones',
  fields: FIELDS,
  defaults: {
    rockType: 'granite',
    count: 1,
    size: 2,
    blocksVision: false,
    overhead: false,
    noiseScale: DEFAULT_SHAPE.noiseScale,
    noiseStrength: DEFAULT_SHAPE.noiseStrength,
    scrapeCount: DEFAULT_SHAPE.scrapeCount,
    scrapeMinDist: DEFAULT_SHAPE.scrapeMinDist,
    scrapeStrength: DEFAULT_SHAPE.scrapeStrength,
    scrapeRadius: DEFAULT_SHAPE.scrapeRadius,
    // A boulder lies wider than it is tall.
    scaleX: 1.5,
    scaleY: 1.1,
    scaleZ: 1.3,
    ...rockTypeSettings('granite'),
    moss: 0,
    lichen: 0,
    snow: 0,
    wet: false,
  },

  adjust(key: string, settings: Settings): Settings {
    return key === 'rockType'
      ? { ...settings, ...rockTypeSettings(text(settings, 'rockType')) }
      : settings;
  },

  spec(settings: Settings): ObjectSpec {
    const size = numberSetting(STONES, 'size', settings);
    const count = Math.round(numberSetting(STONES, 'count', settings));
    return baseSpec({
      name: count > 1 ? 'Boulders' : 'Boulder',
      width: size,
      height: size,
      round: true,
      color: colour(settings, 'bColor', ROCK_TYPES['granite'].b),
      blocksVision: flag(settings, 'blocksVision'),
      image: !flag(settings, 'overhead'),
      overhead: flag(settings, 'overhead'),
    });
  },

  drawOverhead(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    STONES.draw(ctx, settings, seed);
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const size = numberSetting(STONES, 'size', settings) * PX_PER_SQUARE;
    const look = lookOf(settings);
    const shape = shapeOf(settings);
    const count = Math.round(numberSetting(STONES, 'count', settings));
    for (const boulder of layout(shape, count, size / 2, size * 0.44, seed)) {
      const picture = rockCanvas(boulder.shape, look, boulder.r * 2, boulder.seed, boulder.turn);
      // A taller boulder casts a longer shadow.
      const reach =
        boulder.r *
        0.22 *
        (boulder.shape.scale[1] / Math.max(boulder.shape.scale[0], boulder.shape.scale[2]));
      withCastShadow(ctx, reach, () => {
        if (picture) {
          ctx.drawImage(
            picture,
            boulder.x - boulder.r,
            boulder.y - boulder.r,
            boulder.r * 2,
            boulder.r * 2,
          );
        } else {
          drawOutline(ctx, boulder, look);
        }
      });
    }
  },
};
