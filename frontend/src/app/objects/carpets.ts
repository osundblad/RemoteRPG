import { between, hash, perlin, random, warp } from './noise';
import { channels, rgba, shade as shadeColor } from './object-generator';
import { withCastShadow } from './realism';
import { voronoi } from './voronoi';

/**
 * Carpets seen from above, and cloth drawn like them (a table's cloth, a chair's cushions). A carpet is matte cloth,
 * rectangular or round, its outline and surface uneven by Perlin noise (no carpet lies perfectly flat or square); one
 * colour, or with a border at its edge and/or a band a little inside it, both following its shape; a rectangular one
 * may have a fringe on its two short ends. It is drawn pixel by pixel: a height field of folds and weave, lit from the
 * top left by its slope, as the trees' foliage and the stones are. Leather is drawn as cloth is, but pebbled and
 * creased rather than woven, and with a soft sheen (see {@link Carpet.leather}).
 */

/** Leather's colours: tanned hides, from pale tan to black. */
export const LEATHERS: Record<string, { label: string; color: string }> = {
  tan: { label: 'Tan', color: '#a8774a' },
  saddle: { label: 'Saddle', color: '#86552f' },
  brown: { label: 'Brown', color: '#5f3f27' },
  dark: { label: 'Dark brown', color: '#3e2a1d' },
  oxblood: { label: 'Oxblood', color: '#5c2420' },
  black: { label: 'Black', color: '#2a2422' },
};

/** Matte cloth colours: dyed wool and linen, never bright or shiny. */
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

/** A carpet as drawn: its outline and size in pixels, its colours, pattern and how uneven it is. */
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
  ctx.save();
  ctx.translate(x, y);
  withCastShadow(
    ctx,
    Math.min(carpet.width, carpet.height) * 0.012,
    () => {
      drawFringe(ctx, carpet, fringeStrands(carpet, carpetBody(carpet)));
      if (picture) {
        ctx.drawImage(picture, 0, 0, carpet.width, carpet.height);
      } else {
        drawCarpetShape(ctx, carpet);
      }
    },
    0.6,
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
  const margin = wobble * 1.6 + 1;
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

/**
 * The carpet's pixels, RGBA, {@code w} × {@code h} (its picture scaled to that size): a height field of soft folds and
 * the weave's fine grain, lit by its slope; the cloth's colour, the pattern's where the pattern lies (measured in from
 * the uneven outline, so it follows the shape), faded a little in patches; and a darker hem along the edge. (A
 * rectangular one's fringe is drawn under it as strands, see {@link fringeStrands}.)
 */
export function carpetPixels(c: Carpet, w: number, h: number): Uint8ClampedArray {
  const k = w / c.width;
  // Everything measured in the carpet's own pixels, sampled at the picture's.
  const body = carpetBody(c);
  const short = Math.min(body.hw, body.hh) * 2;
  const n = w * h;
  // The weave's grain: its strength (1 at 0.5) and its noise's wavelength, in pixels, wider the coarser.
  const grainy = c.grain * 2;
  const weave = 1.4 + 1.6 * c.grain;
  const height = new Float32Array(n);
  const depth = new Float32Array(n);
  // Leather's pebbles, in pixels across, larger the grainier; its long wrinkles; and how deep its creases are here.
  const pebble = 2.6 + 2.2 * c.grain;
  const wrinkleAlong = short * 0.3;
  const wrinkleAcross = short * 0.08;
  const creased = c.leather ? new Float32Array(n) : null;
  // Leather's shape without its pebbles, for its sheen: a broad highlight, not a glitter on every pebble.
  const broad = c.leather ? new Float32Array(n) : null;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) / k;
      const y = (j + 0.5) / k;
      const d = inside(c, body, x, y);
      depth[j * w + i] = d;
      // A cushion's swell: rising from its edge to a plateau a third of the way in.
      const swollen = c.puff ? c.puff * short * 0.06 * smooth(0, short * 0.3, Math.max(0, d)) : 0;
      // Folds: broad soft swells, and creases running across the carpet; the weave's grain over all.
      const swell =
        perlin(x, y, short * 0.45, c.seed + 11) * 0.6 +
        perlin(x, y, short * 0.2, c.seed + 13) * 0.25;
      const crease = Math.abs(perlin(x * 0.5, y, short * 0.22, c.seed + 17)) ** 0.5;
      let fine: number;
      if (creased) {
        // Pebbled: each cell raised, a little each its own height, with a fine crease round it; and long wrinkles
        // across, deeper the more worn.
        const cell = voronoi(x / pebble, y / pebble, c.seed + 41);
        const wrinkle = voronoi(x / wrinkleAlong, y / wrinkleAcross, c.seed + 43);
        const groove = 1 - smooth(0, 0.18, cell.border);
        const fold = (1 - smooth(0, 0.045, wrinkle.border)) * (0.15 + 0.85 * c.ragged);
        creased[j * w + i] = Math.min(1, groove * 0.35 + fold);
        fine = (cell.cell * 0.08 - groove * 0.16) * (0.5 + c.grain) - fold * 0.35;
      } else {
        fine =
          (perlin(x, y, weave, c.seed + 19) * 0.25 +
            (hash(Math.floor(x), Math.floor(y), c.seed + 23) / 4294967296 - 0.5) * 0.18) *
          grainy;
      }
      const shape = swollen + (swell - crease * 0.18) * c.unevenness * short * 0.012;
      height[j * w + i] = shape + fine;
      if (broad) {
        broad[j * w + i] = shape;
      }
    }
  }

  const main = channels(c.main);
  const patternColor = channels(c.patternColor);
  const pixels = new Uint8ClampedArray(n * 4);
  const flat = LIGHT[2];
  const border = c.borderWidth * short;
  const bandFrom = c.bandInset * short;
  const bandTo = bandFrom + c.bandWidth * short;
  const showBorder = c.pattern === 'border' || c.pattern === 'both';
  const showBand = c.pattern === 'band' || c.pattern === 'both';
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      const x = (i + 0.5) / k;
      const y = (j + 0.5) / k;
      const d = depth[at];
      // Antialiased by a pixel of the picture.
      const cover = clamp01(d * k + 0.5);
      let rgb: number[] | null = null;
      let alpha = 0;
      if (cover > 0) {
        // The pattern's share here: a border whose inner edge wavers as its outer one does, a band inside it.
        let share = 0;
        if (showBorder) {
          // Its inner edge wavers as much as the carpet's outline does, however wide the border.
          const wavers = border + perlin(x, y, short * 0.3, c.seed + 29) * body.wobble * 0.5;
          share = Math.max(share, 1 - smooth(wavers - 0.7 / k, wavers + 0.7 / k, d));
        }
        if (showBand) {
          share = Math.max(
            share,
            smooth(bandFrom - 0.7 / k, bandFrom + 0.7 / k, d) *
              (1 - smooth(bandTo - 0.7 / k, bandTo + 0.7 / k, d)),
          );
        }
        rgb = main.map((m, ch) => m + (patternColor[ch] - m) * share);
        // A seam where the pattern meets the cloth, and a darker hem along the edge.
        const seam =
          (showBorder ? Math.max(0, 1 - Math.abs(d - border) * k * 0.9) : 0) +
          (showBand
            ? Math.max(0, 1 - Math.abs(d - bandFrom) * k * 0.9) +
              Math.max(0, 1 - Math.abs(d - bandTo) * k * 0.9)
            : 0);
        const hem = 1 - smooth(0, short * 0.018 + 1.2 / k, d);
        // Faded and darkened a little in patches, as old cloth is.
        const fade =
          perlin(x, y, short * 0.35, c.seed + 31) * 0.06 +
          perlin(x, y, short * 0.08, c.seed + 37) * 0.03;
        // The slope of the height field gives the light.
        const hx = height[j * w + Math.min(w - 1, i + 1)] - height[j * w + Math.max(0, i - 1)];
        const hy = height[Math.min(h - 1, j + 1) * w + i] - height[Math.max(0, j - 1) * w + i];
        let nx = -hx * k * 0.5;
        let ny = -hy * k * 0.5;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz);
        nx /= len;
        ny /= len;
        nz /= len;
        const lit = (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / flat;
        if (creased && broad) {
          // Leather: mottled, darker in its creases, scuffed paler (in its own hue) in patches the more worn, and a
          // soft sheen where its shape, pebbles aside, faces the light (half way between the light and the eye),
          // duller the more worn.
          const mottle =
            perlin(x, y, short * 0.25, c.seed + 47) * 0.09 + perlin(x, y, 6, c.seed + 53) * 0.03;
          const scuff = smooth(0.2, 0.7, perlin(x, y, short * 0.12, c.seed + 59)) * c.ragged * 0.35;
          const shade =
            (0.94 + (lit - 1) * 1.2 + mottle) *
            (1 - creased[at] * 0.28) *
            (1 - hem * 0.38) *
            (1 - Math.min(1, seam) * 0.18);
          const bx = broad[j * w + Math.min(w - 1, i + 1)] - broad[j * w + Math.max(0, i - 1)];
          const by = broad[Math.min(h - 1, j + 1) * w + i] - broad[Math.max(0, j - 1) * w + i];
          const gx = -bx * k * 0.5;
          const gy = -by * k * 0.5;
          // How far it tilts towards the light; only there it shines, a flat top stays as it is.
          const toward = (gx * HALF[0] + gy * HALF[1]) / Math.hypot(gx, gy, 1);
          const sheen =
            smooth(0.01, 0.06, toward) * 45 * (1 - c.ragged * 0.6) * (1 - creased[at] * 0.6);
          rgb = rgb.map((v) => {
            const dark = v * shade;
            return dark + (Math.min(255, dark * 1.4 + 30) - dark) * scuff + sheen;
          });
        } else {
          // Matte: the light changes the colour only a little, and never past white.
          const shade =
            (0.92 + (lit - 1) * 1.4 + fade) * (1 - hem * 0.32) * (1 - Math.min(1, seam) * 0.18);
          rgb = rgb.map((v) => v * shade);
        }
        alpha = cover;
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
  return pixels;
}

/** A strand of the fringe: a curve from its root under the cloth's edge to its tip, its width and its shade. */
export interface Strand {
  from: { x: number; y: number };
  control: { x: number; y: number };
  to: { x: number; y: number };
  width: number;
  /** Lighter or darker than the fringe's colour, from -1 to 1. */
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
