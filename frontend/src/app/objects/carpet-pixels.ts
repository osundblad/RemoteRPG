import { perlin, unitHash } from './noise';
import { clamp01, smoothstep } from './math';
import { channels, shade as shadeColor } from './object-generator';
import { voronoi } from './voronoi';
import { carpetBody, CarpetBody, crumpleOf, foldsAt, insideWith } from './carpet-shape';
import { heapBend, heapLayers, heapOf, heapTop } from './carpet-heap';
import type { Carpet } from './carpets';

/**
 * A carpet's picture, pixel by pixel: a height field of soft folds and the weave's fine grain (or leather's pebbling
 * and creases), lit from the top left by its slope, with its border and band, and a heap's layers each shadowing the
 * one below.
 */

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
  const swollen = c.puff ? c.puff * short * 0.06 * smoothstep(0, short * 0.3, Math.max(0, d)) : 0;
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
    const groove = 1 - smoothstep(0, 0.18, cell.border);
    const fold = (1 - smoothstep(0, 0.045, wrinkle.border)) * (0.15 + 0.85 * c.ragged);
    creased = Math.min(1, groove * 0.35 + fold);
    fine = (cell.cell * 0.08 - groove * 0.16) * (0.5 + c.grain) - fold * 0.35;
  } else {
    // The weave's grain: its strength (1 at 0.5) and its noise's wavelength, in pixels, wider the coarser.
    fine =
      (perlin(x, y, 1.4 + 1.6 * c.grain, c.seed + 19) * 0.25 +
        (unitHash(Math.floor(x), Math.floor(y), c.seed + 23) - 0.5) * 0.18) *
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
          lying[at] = smoothstep(0, thick * 1.5, turned.d);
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
        share = Math.max(share, 1 - smoothstep(wavers - 0.7 / k, wavers + 0.7 / k, d));
      }
      if (showBand) {
        share = Math.max(
          share,
          smoothstep(bandFrom - 0.7 / k, bandFrom + 0.7 / k, d) *
            (1 - smoothstep(bandTo - 0.7 / k, bandTo + 0.7 / k, d)),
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
    const hem = 1 - smoothstep(0, short * 0.018 + 1.2 / k, d);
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
      const scuff = smoothstep(0.2, 0.7, perlin(x, y, short * 0.12, c.seed + 59)) * c.ragged * 0.35;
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
        smoothstep(0.01, 0.06, toward) * 45 * (1 - c.ragged * 0.6) * (1 - creased[at] * 0.6);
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
            (perlin(x, y, 1.3, c.seed + 99) + (unitHash(i, j, c.seed + 101) - 0.5) * 1.2)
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
