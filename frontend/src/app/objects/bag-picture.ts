import { BagCut, BagShape, fillBag } from './cloth-bag';
import { fbm, hash, perlin } from './noise';
import { channels } from './object-generator';
import { voronoi } from './voronoi';

/**
 * Pictures of stuffed bags (see cloth-bag.ts) lying on the floor and on each other, seen from above: their cloth's weave
 * following its folds, lit from the top left, each shading what is below it and sagging over what it lies on.
 */

/** What a bag is made of and how it looks; measures are in pixels of the picture. */
export interface BagLook {
  color: string;
  /** Coarse sackcloth, smooth cloth (linen, wool), or leather. */
  cloth: 'sacking' | 'smooth' | 'leather';
  /** How grainy its surface is, from 0 (smooth) to 1 (coarse). */
  grain: number;
  /** How uneven its surface is, besides the folds of its shape, from 0 to 1. */
  rumpled: number;
  /** How faded and stained in patches, from 0 to 1. */
  wear: number;
  /** A cord round its neck, and where its ends hang down, as shares across the cloth. */
  cord?: string;
  cordEnds?: number[];
  /** Stitches along its ends, of this color: how far in they are. */
  stitches?: { color: string; inset: number };
  /** A cord along its seam, and how thick. */
  piping?: { color: string; width: number };
  /** A hem across it near one end, where a pillowcase is open: how far from its left end, as a share of its length. */
  hem?: number;
  /** Stripes woven along it, as shares of its width. */
  stripes?: { color: string; at: number[]; width: number };
  /** The color of the grain in an open bag. */
  grainColor?: string;
  /** Leather straps round it, as shares of its length. */
  straps?: { color: string; at: number[]; width: number };
  /** A piece of other cloth sewn on: its middle and size as shares of the cloth. */
  patch?: { color: string; x: number; y: number; w: number; h: number };
  seed: number;
}

/** A bag in a picture. */
export interface PlacedBag {
  cut: BagCut;
  look: BagLook;
  /** Its middle, and how long it is across and down before it is turned, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
  turn: number;
  /** Seen in a mirror, so one shape does for two. */
  mirrored?: boolean;
  /** How high it stands for its size; 1 as its shape has it. */
  tall?: number;
}

/** The light, from the top left. */
const LIGHT = (() => {
  const l = [-0.55, -0.65, 0.5];
  const n = Math.hypot(l[0], l[1], l[2]);
  return l.map((v) => v / n) as [number, number, number];
})();
/** Half way between the light and the eye: where leather shines. */
const HALF = (() => {
  const h = [LIGHT[0], LIGHT[1], LIGHT[2] + 1];
  const n = Math.hypot(h[0], h[1], h[2]);
  return h.map((v) => v / n) as [number, number, number];
})();
const FLAT = Math.hypot(LIGHT[0], LIGHT[1]);
/** How steeply the light casting shadows comes down: on the floor, and on bedding and seats, which bags sink into. */
const SHADOW_RISE = 0.8;
export const SUNKEN_RISE = 1.5;
/** The color of cast shadows, as everywhere (see realism.ts). */
const SHADOW = [20, 28, 40];

const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (a: number, b: number, t: number) => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};

/**
 * What is seen at each pixel of a picture: which bag (-1 for none), how high, which way it faces, where on its cloth (or,
 * {@code v} below 0, on the cord along its seam: {@code u} along the cord, in pixels, and -1 - {@code v} across it).
 */
export interface Scene {
  w: number;
  h: number;
  bag: Int16Array;
  z: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  nz: Float32Array;
  u: Float32Array;
  v: Float32Array;
}

const newScene = (w: number, h: number): Scene => ({
  w,
  h,
  bag: new Int16Array(w * h).fill(-1),
  z: new Float32Array(w * h),
  nx: new Float32Array(w * h),
  ny: new Float32Array(w * h),
  nz: new Float32Array(w * h).fill(1),
  u: new Float32Array(w * h),
  v: new Float32Array(w * h),
});

const shapes = new Map<string, BagShape>();
const SHAPES = 80;

/** The bag of the cut, made once. */
export function shapeOfCut(cut: BagCut): BagShape {
  const key = JSON.stringify(cut);
  let shape = shapes.get(key);
  if (!shape) {
    shape = fillBag(cut);
    shapes.set(key, shape);
    if (shapes.size > SHAPES) {
      shapes.delete(shapes.keys().next().value!);
    }
  }
  return shape;
}

/** How many times finer a sheet's grid is drawn than it is simulated. */
const FINER = 3;

/** A grid of points {@link FINER} times finer, smooth curves through its points (Catmull-Rom). */
export function finerGrid(
  grid: Float32Array,
  cols: number,
  rows: number,
): { grid: Float32Array; cols: number; rows: number } {
  const bend = (a: number, b: number, c: number, d: number, t: number) =>
    b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  const C = (cols - 1) * FINER + 1;
  const R = (rows - 1) * FINER + 1;
  const within = (v: number, top: number) => (v < 0 ? 0 : v > top ? top : v);
  const across = new Float32Array(C * rows * 3);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < C; i++) {
      const i0 = Math.min(cols - 2, Math.floor(i / FINER));
      const t = i / FINER - i0;
      const at = [i0 - 1, i0, i0 + 1, i0 + 2].map((ii) => (j * cols + within(ii, cols - 1)) * 3);
      for (let k = 0; k < 3; k++) {
        across[(j * C + i) * 3 + k] = bend(
          grid[at[0] + k],
          grid[at[1] + k],
          grid[at[2] + k],
          grid[at[3] + k],
          t,
        );
      }
    }
  }
  const out = new Float32Array(C * R * 3);
  for (let j = 0; j < R; j++) {
    const j0 = Math.min(rows - 2, Math.floor(j / FINER));
    const t = j / FINER - j0;
    const row = [j0 - 1, j0, j0 + 1, j0 + 2].map((jj) => within(jj, rows - 1) * C * 3);
    for (let at = 0; at < C * 3; at++) {
      out[j * C * 3 + at] = bend(
        across[row[0] + at],
        across[row[1] + at],
        across[row[2] + at],
        across[row[3] + at],
        t,
      );
    }
  }
  return { grid: out, cols: C, rows: R };
}

/** The way each point of a grid faces, outwards from the bag. */
function normalsOf(points: Float32Array, cols: number, rows: number, sign: number): Float32Array {
  const normals = new Float32Array(points.length);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const l = (j * cols + Math.max(0, i - 1)) * 3;
      const r = (j * cols + Math.min(cols - 1, i + 1)) * 3;
      const t = (Math.max(0, j - 1) * cols + i) * 3;
      const b = (Math.min(rows - 1, j + 1) * cols + i) * 3;
      const ux = points[r] - points[l];
      const uy = points[r + 1] - points[l + 1];
      const uz = points[r + 2] - points[l + 2];
      const vx = points[b] - points[t];
      const vy = points[b + 1] - points[t + 1];
      const vz = points[b + 2] - points[t + 2];
      const x = (uy * vz - uz * vy) * sign;
      const y = (uz * vx - ux * vz) * sign;
      const z = (ux * vy - uy * vx) * sign;
      const len = Math.hypot(x, y, z) || 1;
      normals.set([x / len, y / len, z / len], (j * cols + i) * 3);
    }
  }
  return normals;
}

/** Draws a sheet into the scene where it is on top, and into {@code low} where it is lowest (below 0: nothing yet). */
function drawSheet(
  scene: Scene,
  sheet: { grid: Float32Array; cols: number; rows: number },
  sign: number,
  low: Float32Array,
): void {
  const { grid: p, cols, rows } = sheet;
  const normals = normalsOf(p, cols, rows, sign);
  const triangle = (a: number, b: number, c: number) => {
    const A = a * 3;
    const B = b * 3;
    const C = c * 3;
    const area = (p[B] - p[A]) * (p[C + 1] - p[A + 1]) - (p[B + 1] - p[A + 1]) * (p[C] - p[A]);
    if (Math.abs(area) < 1e-9) {
      return;
    }
    const x0 = Math.max(0, Math.ceil(Math.min(p[A], p[B], p[C]) - 0.5));
    const x1 = Math.min(scene.w - 1, Math.floor(Math.max(p[A], p[B], p[C]) - 0.5));
    const y0 = Math.max(0, Math.ceil(Math.min(p[A + 1], p[B + 1], p[C + 1]) - 0.5));
    const y1 = Math.min(scene.h - 1, Math.floor(Math.max(p[A + 1], p[B + 1], p[C + 1]) - 0.5));
    for (let j = y0; j <= y1; j++) {
      for (let i = x0; i <= x1; i++) {
        const x = i + 0.5;
        const y = j + 0.5;
        const wa = ((p[B] - x) * (p[C + 1] - y) - (p[B + 1] - y) * (p[C] - x)) / area;
        const wb = ((p[C] - x) * (p[A + 1] - y) - (p[C + 1] - y) * (p[A] - x)) / area;
        const wc = 1 - wa - wb;
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) {
          continue;
        }
        const at = j * scene.w + i;
        const z = wa * p[A + 2] + wb * p[B + 2] + wc * p[C + 2];
        if (low[at] < 0 || z < low[at]) {
          low[at] = z;
        }
        if (scene.bag[at] >= 0 && z <= scene.z[at]) {
          continue;
        }
        scene.bag[at] = 0;
        scene.z[at] = z;
        const nx = wa * normals[A] + wb * normals[B] + wc * normals[C];
        const ny = wa * normals[A + 1] + wb * normals[B + 1] + wc * normals[C + 1];
        const nz = wa * normals[A + 2] + wb * normals[B + 2] + wc * normals[C + 2];
        // The inside of the cloth, where it is folded over or the ruff is open, faces the other way.
        const len = (Math.hypot(nx, ny, nz) || 1) * (nz < 0 ? -1 : 1);
        scene.nx[at] = nx / len;
        scene.ny[at] = ny / len;
        scene.nz[at] = nz / len;
        scene.u[at] = (wa * (a % cols) + wb * (b % cols) + wc * (c % cols)) / (cols - 1);
        scene.v[at] =
          (wa * Math.floor(a / cols) + wb * Math.floor(b / cols) + wc * Math.floor(c / cols)) /
          (rows - 1);
      }
    }
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      // The squares cut one way and the other by turns, so the cloth shows no slant of its own.
      if ((i + j) % 2) {
        triangle(a, a + 1, a + cols);
        triangle(a + 1, a + cols + 1, a + cols);
      } else {
        triangle(a, a + 1, a + cols + 1);
        triangle(a, a + cols + 1, a + cols);
      }
    }
  }
}

/** The points round a sheet's edge, in order. */
function edgeOf(sheet: { grid: Float32Array; cols: number; rows: number }) {
  const { grid, cols, rows } = sheet;
  const edge: { x: number; y: number; z: number }[] = [];
  const add = (i: number, j: number) => {
    const at = (j * cols + i) * 3;
    edge.push({ x: grid[at], y: grid[at + 1], z: grid[at + 2] });
  };
  for (let i = 0; i < cols - 1; i++) {
    add(i, 0);
  }
  for (let j = 0; j < rows - 1; j++) {
    add(cols - 1, j);
  }
  for (let i = cols - 1; i > 0; i--) {
    add(i, rows - 1);
  }
  for (let j = rows - 1; j > 0; j--) {
    add(0, j);
  }
  return edge;
}

/** Draws a cord of the radius {@code r} along the points and back to the first, where it is on top. */
function drawCord(
  scene: Scene,
  points: readonly { x: number; y: number; z: number }[],
  r: number,
  k: number,
): void {
  let along = 0;
  for (const [index, a] of points.entries()) {
    const b = points[(index + 1) % points.length];
    const far = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(far * 1.5));
    for (let step = 0; step < steps; step++) {
      const t = step / steps;
      const cx = a.x + (b.x - a.x) * t;
      const cy = a.y + (b.y - a.y) * t;
      const cz = a.z + (b.z - a.z) * t;
      const length = (along + far * t) / k;
      for (let j = Math.max(0, Math.floor(cy - r)); j <= Math.min(scene.h - 1, cy + r); j++) {
        for (let i = Math.max(0, Math.floor(cx - r)); i <= Math.min(scene.w - 1, cx + r); i++) {
          const dx = (i + 0.5 - cx) / r;
          const dy = (j + 0.5 - cy) / r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= 1) {
            continue;
          }
          const at = j * scene.w + i;
          const up = Math.sqrt(1 - d2);
          const z = cz + up * r;
          // A little over the cloth beside it, so the cloth's bulge does not bury it.
          const over = scene.v[at] < 0 ? 0 : r * 0.6;
          if (scene.bag[at] >= 0 && z + over <= scene.z[at]) {
            continue;
          }
          scene.bag[at] = 0;
          scene.z[at] = z;
          scene.nx[at] = dx;
          scene.ny[at] = dy;
          scene.nz[at] = up;
          scene.u[at] = length;
          scene.v[at] = -1 - Math.sqrt(d2);
        }
      }
    }
    along += far;
  }
}

/** Values blurred: each the mean of the square round it, {@code r} pixels each way, the edges repeated; twice over. */
function blurred(values: Float32Array, w: number, h: number, r: number): Float32Array {
  let from = values;
  const span = 2 * r + 1;
  const within = (v: number, top: number) => (v < 0 ? 0 : v > top ? top : v);
  for (let pass = 0; pass < 2; pass++) {
    const across = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
      const row = j * w;
      let sum = 0;
      for (let i = -r; i <= r; i++) {
        sum += from[row + within(i, w - 1)];
      }
      for (let i = 0; i < w; i++) {
        across[row + i] = sum / span;
        sum += from[row + within(i + r + 1, w - 1)] - from[row + within(i - r, w - 1)];
      }
    }
    for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let j = -r; j <= r; j++) {
        sum += across[within(j, h - 1) * w + i];
      }
      for (let j = 0; j < h; j++) {
        out[j * w + i] = sum / span;
        sum += across[within(j + r + 1, h - 1) * w + i] - across[within(j - r, h - 1) * w + i];
      }
    }
    from = out;
  }
  return from;
}

/** The bag by itself, in a window of the picture just large enough for it; the window's top left in the picture. */
function drawBag(bag: PlacedBag, w: number, h: number, k: number) {
  const shape = shapeOfCut(bag.cut);
  const sx = bag.width / 2 / shape.halfWidth;
  const sy = bag.height / 2 / shape.halfHeight;
  const sz = Math.sqrt(sx * sy) * (bag.tall ?? 1);
  const cos = Math.cos(bag.turn);
  const sin = Math.sin(bag.turn);
  const rx =
    Math.abs(cos) * bag.width * 0.5 +
    Math.abs(sin) * bag.height * 0.5 +
    2 +
    (bag.look.piping?.width ?? 0);
  const ry =
    Math.abs(sin) * bag.width * 0.5 +
    Math.abs(cos) * bag.height * 0.5 +
    2 +
    (bag.look.piping?.width ?? 0);
  const left = Math.max(0, Math.floor((bag.x - rx) * k));
  const top = Math.max(0, Math.floor((bag.y - ry) * k));
  const right = Math.min(w, Math.ceil((bag.x + rx) * k));
  const bottom = Math.min(h, Math.ceil((bag.y + ry) * k));
  const scene = newScene(Math.max(1, right - left), Math.max(1, bottom - top));
  const low = new Float32Array(scene.w * scene.h).fill(-1);
  const flip = bag.mirrored ? -1 : 1;
  let seam: { x: number; y: number; z: number }[] = [];
  for (const sheet of [shape.bottom, shape.top]) {
    const fine = finerGrid(sheet, shape.cols, shape.rows);
    const p = fine.grid;
    for (let at = 0; at < p.length; at += 3) {
      const x = p[at] * sx * flip;
      const y = p[at + 1] * sy;
      p[at] = (bag.x + x * cos - y * sin) * k - left;
      p[at + 1] = (bag.y + x * sin + y * cos) * k - top;
      p[at + 2] = Math.max(0, p[at + 2]) * sz * k;
    }
    drawSheet(scene, fine, (sheet === shape.top ? 1 : -1) * flip, low);
    if (bag.look.piping && sheet === shape.top) {
      seam = edgeOf(fine);
    }
  }
  if (bag.look.piping) {
    drawCord(scene, seam, (bag.look.piping.width / 2) * k, k);
  }
  return {
    scene,
    low,
    left,
    top,
    sag: Math.max(2, Math.round(Math.min(bag.width, bag.height) * 0.11 * k)),
  };
}

/** Lays the bag on what is in the scene already, sagging over it. */
function layBag(scene: Scene, bag: PlacedBag, index: number, k: number): void {
  const { scene: own, low, left, top, sag } = drawBag(bag, scene.w, scene.h, k);
  const n = own.w * own.h;
  const cover = new Float32Array(n);
  const under = new Float32Array(n);
  let lies = false;
  for (let j = 0; j < own.h; j++) {
    for (let i = 0; i < own.w; i++) {
      const at = j * own.w + i;
      if (own.bag[at] === 0) {
        cover[at] = 1;
        const over = Math.max(0, scene.z[(j + top) * scene.w + i + left] - low[at]);
        under[at] = over ** 3;
        lies ||= over > 0;
      }
    }
  }
  // How far it is lifted: nearer the highest of what it lies on than the mean, spread over the bag.
  let lift: Float32Array | null = null;
  if (lies) {
    const covered = blurred(cover, own.w, own.h, sag);
    const lifted = blurred(under, own.w, own.h, sag);
    lift = lifted.map((v, at) =>
      covered[at] > 0.01 ? Math.cbrt(Math.max(0, v / covered[at])) : 0,
    );
  }
  for (let j = 0; j < own.h; j++) {
    for (let i = 0; i < own.w; i++) {
      const at = j * own.w + i;
      if (own.bag[at] !== 0) {
        continue;
      }
      const to = (j + top) * scene.w + i + left;
      let nx = own.nx[at];
      let ny = own.ny[at];
      const nz = own.nz[at];
      let z = own.z[at];
      if (lift) {
        // The slope of what it lies on turns the way its cloth faces.
        const gx =
          lift[j * own.w + Math.min(own.w - 1, i + 1)] - lift[j * own.w + Math.max(0, i - 1)];
        const gy =
          lift[Math.min(own.h - 1, j + 1) * own.w + i] - lift[Math.max(0, j - 1) * own.w + i];
        nx -= (nz * gx) / 2;
        ny -= (nz * gy) / 2;
        z += lift[at];
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      scene.bag[to] = index;
      scene.z[to] = Math.max(z, scene.z[to] + k * 0.5);
      scene.nx[to] = nx / len;
      scene.ny[to] = ny / len;
      scene.nz[to] = nz / len;
      scene.u[to] = own.u[at];
      scene.v[to] = own.v[at];
    }
  }
}

/** A bag's surface at a point of its cloth: how high its fine relief is there, in pixels, and its color. */
interface Surface {
  relief: number;
  r: number;
  g: number;
  b: number;
  /** How much it shines. */
  shine: number;
}

/** A bag's look with its colors worked out, and its cloth's size in pixels. */
interface Cloth {
  look: BagLook;
  width: number;
  height: number;
  tie: number | null;
  contents: number | null;
  color: number[];
  grain: number[];
  cord: number[];
  stitches: number[];
  piping: number[];
  stripes: number[];
  straps: number[];
  patch: number[];
}

function clothOf(bag: PlacedBag): Cloth {
  const shape = shapeOfCut(bag.cut);
  const { look } = bag;
  return {
    look,
    width: (bag.cut.width * bag.width) / 2 / shape.halfWidth,
    height: (bag.cut.height * bag.height) / 2 / shape.halfHeight,
    tie: shape.tie,
    contents: shape.contents,
    color: channels(look.color),
    grain: channels(look.grainColor ?? '#d2aa58'),
    cord: channels(look.cord ?? '#000000'),
    stitches: channels(look.stitches?.color ?? '#000000'),
    piping: channels(look.piping?.color ?? '#000000'),
    stripes: channels(look.stripes?.color ?? '#000000'),
    straps: channels(look.straps?.color ?? '#000000'),
    patch: channels(look.patch?.color ?? '#000000'),
  };
}

/** Grain at a place in the picture: kernels lying every way, each a little its own color, dark between. */
function grainAt(cloth: Cloth, px: number, py: number, out: Surface): void {
  const { seed } = cloth.look;
  const bent = perlin(px, py, 5, seed + 73) * 1.2;
  const kernel = voronoi((px + bent) / 2.5, (py - bent) / 1.9, seed + 71);
  const up = smooth(0, 0.3, kernel.border);
  const tone = (0.62 + 0.38 * up) * (0.82 + 0.34 * kernel.cell);
  out.relief = up * 0.9;
  out.r = cloth.grain[0] * tone;
  out.g = cloth.grain[1] * tone;
  out.b = cloth.grain[2] * tone * (0.9 + 0.15 * kernel.cell);
  out.shine = 0;
}

/**
 * The bag's surface at (u, v), its shares across and down the flat sheet, seen at (px, py) in the picture (in the bags'
 * pixels, for what does not follow the cloth).
 */
function surfaceAt(cloth: Cloth, u: number, v: number, px: number, py: number, out: Surface): void {
  const { look, width, height } = cloth;
  if (cloth.contents !== null && v >= 0 && v < cloth.contents) {
    grainAt(cloth, px, py, out);
    return;
  }
  if (v < 0) {
    // The cord along the seam, its strands slanting round it.
    const strand = 0.5 + 0.5 * Math.sin(u * 2.4 + v * 3);
    out.relief = strand * 0.5;
    out.r = cloth.piping[0] * (0.8 + 0.3 * strand);
    out.g = cloth.piping[1] * (0.8 + 0.3 * strand);
    out.b = cloth.piping[2] * (0.8 + 0.3 * strand);
    out.shine = 0.15;
    return;
  }
  const x = u * width;
  const y = v * height;
  const seed = look.seed;
  let color = cloth.color;
  let relief = 0;
  let shine = 0;
  // Faded and stained in patches.
  let tone = 1 + fbm(x, y, 26, seed + 31, 3) * (0.1 + 0.2 * look.wear);
  if (look.wear > 0) {
    tone -= smooth(0.22, 0.5, fbm(x, y, 20, seed + 37, 2)) * 0.28 * look.wear;
  }
  if (look.stripes) {
    const off = Math.min(...look.stripes.at.map((s) => Math.abs(u - s) * width));
    const on = 1 - smooth(look.stripes.width * 0.5 - 0.4, look.stripes.width * 0.5 + 0.4, off);
    color = color.map((c, ch) => c + (cloth.stripes[ch] - c) * on * 0.8);
  }
  if (look.patch) {
    const inX = look.patch.w / 2 - Math.abs(u - look.patch.x);
    const inY = look.patch.h / 2 - Math.abs(v - look.patch.y);
    const inside = Math.min(inX * width, inY * height);
    if (inside > 0) {
      color = cloth.patch;
      tone *= 1 + perlin(x, y, 9, seed + 39) * 0.08;
      relief += 0.8 * smooth(0, 1.2, inside);
      // Sewn on with large stitches.
      const along = inX * width < inY * height ? y : x;
      if (Math.abs(inside - 1.9) < 0.6 && (along / 3.4) % 1 < 0.55) {
        tone *= 0.55;
      }
    }
  }
  if (look.cloth === 'leather') {
    const pebble = 1.9 + 1.3 * look.grain;
    const cell = voronoi(x / pebble, y / pebble, seed + 41);
    const groove = 1 - smooth(0, 0.18, cell.border);
    relief += cell.cell * 0.08 - groove * 0.14 * (0.4 + look.grain);
    tone *= 1 - groove * 0.08;
    shine = 0.22 * (1 - 0.6 * look.wear);
  } else if (look.cloth === 'sacking') {
    // Coarse threads of uneven thickness, crossing.
    const warp = perlin(x, y / 11, 1.5, seed + 43);
    const weft = perlin(x / 11, y, 1.5, seed + 47);
    relief += (warp + weft) * 0.22 * look.grain;
    tone +=
      (warp + weft) * 0.11 * look.grain +
      (hash(Math.floor(x * 1.4), Math.floor(y * 1.4), seed) / 4294967296 - 0.5) * 0.07 * look.grain;
  } else {
    const threads = perlin(x, y / 5, 1.3, seed + 43) + perlin(x / 5, y, 1.3, seed + 47);
    relief += threads * 0.1 * look.grain;
    tone += threads * 0.045 * look.grain;
  }
  if (look.rumpled > 0) {
    // Soft dents and swells, as cloth over a filling has.
    relief +=
      (perlin(x, y, 15, seed + 61) * 1.5 + perlin(x * 0.7 + y * 0.5, y * 0.9, 8, seed + 59) * 0.5) *
      look.rumpled;
  }
  // How far in from the seam.
  const edgeX = Math.min(u, 1 - u) * width;
  const edgeY = Math.min(v, 1 - v) * height;
  const edge = Math.min(edgeX, edgeY);
  // The seam, a little darker.
  tone *= 1 - 0.28 * (1 - smooth(0.3, 1.8, edge));
  if (look.stitches) {
    const end = cloth.tie === null ? edgeY : (1 - v) * height;
    const off = Math.abs(end - look.stitches.inset);
    if (off < 0.75 && (x / 4.2 + (seed % 7) * 0.1) % 1 < 0.58) {
      color = cloth.stitches;
      tone = 1;
      relief += 0.5;
    } else if (off < 1.6) {
      relief -= 0.5 * (1 - off / 1.6);
      tone *= 0.9;
    }
  }
  if (look.hem) {
    const off = (u - look.hem) * width;
    relief += off < 0 ? 0.7 * smooth(-1.6, -0.4, -Math.abs(off) - 0.4) : 0;
    tone *= 1 - 0.14 * Math.max(0, 1 - Math.abs(off) / 1.5);
  }
  if (look.cord && cloth.tie !== null) {
    const off = (v - cloth.tie) * height;
    const down = (v - cloth.tie) / 0.17;
    if (look.cordEnds && down > 0 && down < 1) {
      // The cloth is gathered at the neck, so what is as wide there takes more of it.
      const gathered = width * Math.sin(Math.min(1, 0.08 + (v - cloth.tie) / 0.5) * (Math.PI / 2));
      const side = Math.min(
        ...look.cordEnds.map(
          (end, i) => Math.abs(u - end - 0.05 * down * Math.sin(down * 5 + i * 2)) * gathered,
        ),
      );
      const half = 1.05;
      if (side < half) {
        color = cloth.cord;
        tone = 0.9 + 0.3 * Math.sin(v * height * 2.4) ** 2;
        relief += 0.9 * Math.sqrt(1 - (side / half) ** 2);
      } else {
        tone *= 1 - 0.25 * (1 - smooth(half, half + 1.2, side));
      }
    }
    const r = 2.4;
    if (Math.abs(off) < r) {
      const strand = 0.5 + 0.5 * Math.sin((x + off * 2.2) * 1.5);
      color = cloth.cord;
      tone = 0.75 + 0.4 * strand;
      relief += 1.8 * Math.sqrt(1 - (off / r) ** 2) + strand * 0.3;
    } else {
      tone *= 1 - 0.35 * (1 - smooth(r, r + 2.5, Math.abs(off)));
    }
  }
  if (look.straps) {
    const off = Math.min(...look.straps.at.map((s) => Math.abs(u - s) * width));
    const half = look.straps.width / 2;
    if (off < half) {
      color = cloth.straps;
      tone = 1 + perlin(x, y, 5, seed + 67) * 0.12;
      relief = 1.6 * smooth(0, 1, half - off);
      shine = 0.12;
    } else {
      tone *= 1 - 0.3 * (1 - smooth(half, half + 2, off));
    }
  }
  out.relief = relief;
  out.r = color[0] * tone;
  out.g = color[1] * tone;
  out.b = color[2] * tone;
  out.shine = shine;
}

/** What is seen of the bags at each pixel of a picture {@code w} × {@code h}, {@code k} of its pixels to each of theirs. */
export function bagScene(bags: readonly PlacedBag[], w: number, h: number, k: number): Scene {
  const scene = newScene(w, h);
  bags.forEach((bag, index) => layBag(scene, bag, index, k));
  return scene;
}

/**
 * The bags' picture, RGBA, {@code w} × {@code h}, {@code k} of its pixels to each the bags are placed by: the first lies
 * lowest, each on those before it; and their shadow on whatever is below them.
 */
export function bagsPixels(
  bags: readonly PlacedBag[],
  w: number,
  h: number,
  k: number,
  rise = SHADOW_RISE,
): Uint8ClampedArray {
  const scene = bagScene(bags, w, h, k);
  const n = w * h;
  const { z } = scene;
  const cloths = bags.map(clothOf);
  const colors = new Float32Array(n * 3);
  const relief = new Float32Array(n);
  const shine = new Float32Array(n);
  const surface: Surface = { relief: 0, r: 0, g: 0, b: 0, shine: 0 };
  for (let at = 0; at < n; at++) {
    if (scene.bag[at] >= 0) {
      surfaceAt(
        cloths[scene.bag[at]],
        scene.u[at],
        scene.v[at],
        (at % w) / k,
        Math.floor(at / w) / k,
        surface,
      );
      relief[at] = surface.relief * k;
      shine[at] = surface.shine;
      colors[at * 3] = surface.r;
      colors[at * 3 + 1] = surface.g;
      colors[at * 3 + 2] = surface.b;
    }
  }
  // How far what is round a pixel stands above it, near and further off: hollows the sky's light reaches less.
  const round = [2, 5, 11].map((r) => blurred(z, w, h, Math.round(r * k)));
  const tallest = z.reduce((most, v) => Math.max(most, v), 0);
  const lx = LIGHT[0] / FLAT;
  const ly = LIGHT[1] / FLAT;
  const reach = tallest / rise;
  /** How much of the light the bags nearer it take, from 0 to 1; softer the further they are. */
  const shadeAt = (i: number, j: number, here: number) => {
    let shade = 0;
    for (let s = 1.2 * k; s < reach; s += 0.8 * k) {
      const x = Math.round(i + lx * s);
      const y = Math.round(j + ly * s);
      if (x < 0 || y < 0 || x >= w || y >= h) {
        break;
      }
      const over = z[y * w + x] - (here + rise * s);
      if (over > 0) {
        shade = Math.max(shade, over / (1.5 * k + s * 0.5));
        if (shade >= 1) {
          return 1;
        }
      }
    }
    return shade;
  };
  const shades = new Float32Array(n);
  for (let at = 0; at < n; at++) {
    shades[at] = clamp01(shadeAt(at % w, Math.floor(at / w), z[at]));
  }
  // On the floor, soft.
  const onFloor = blurred(shades, w, h, k);
  const out = new Uint8ClampedArray(n * 4);
  const fade = 8 * k;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const at = j * w + i;
      const p = at * 4;
      const shade = shades[at];
      const near =
        (Math.max(0, round[0][at] - z[at]) / (3.5 * k)) * 0.4 +
        (Math.max(0, round[1][at] - z[at]) / (9 * k)) * 0.7;
      const bag = scene.bag[at];
      const hollow = clamp01(near + (Math.max(0, round[2][at] - z[at]) / (20 * k)) * 0.7);
      if (bag < 0) {
        // The shadow on what is below, fading out before the picture's edge.
        const edge = Math.min(i, j, w - 1 - i, h - 1 - j);
        const alpha = 1 - (1 - 0.4 * onFloor[at]) * (1 - 0.42 * clamp01(near));
        out.set(SHADOW, p);
        out[p + 3] = alpha * 255 * smooth(0, fade, edge);
        continue;
      }
      // The fine relief turns the way the cloth faces, within one bag.
      const side = (di: number, dj: number) => {
        const ii = i + di;
        const jj = j + dj;
        const q = jj * w + ii;
        return ii >= 0 && jj >= 0 && ii < w && jj < h && scene.bag[q] === bag
          ? relief[q]
          : relief[at];
      };
      let nx = scene.nx[at] - ((side(1, 0) - side(-1, 0)) / 2) * scene.nz[at];
      let ny = scene.ny[at] - ((side(0, 1) - side(0, -1)) / 2) * scene.nz[at];
      let nz = scene.nz[at];
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const facing = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const direct = Math.max(0, facing * 0.9 + 0.1) * (1 - 0.72 * shade);
      // Hollows get less of the sky's light, and hardly less of the sun's; what faces down, what the floor throws back.
      const sky = (0.6 + 0.4 * nz) * (1 - 0.65 * hollow);
      const raw = 0.43 * sky + 0.94 * direct * (1 - 0.3 * hollow);
      // Bright cloth does not glare.
      const lit = raw < 0.8 ? raw : 0.8 + 0.26 * Math.tanh((raw - 0.8) / 0.26);
      const glint =
        shine[at] > 0
          ? shine[at] *
            Math.max(0, nx * HALF[0] + ny * HALF[1] + nz * HALF[2]) ** 22 *
            (1 - shade) *
            255
          : 0;
      // The light a little warm, the shade a little cool.
      const warm = clamp01((lit - 0.3) / 0.6);
      out[p] = colors[at * 3] * lit * (0.95 + 0.07 * warm) + glint;
      out[p + 1] = colors[at * 3 + 1] * lit * (0.97 + 0.04 * warm) + glint;
      out[p + 2] = colors[at * 3 + 2] * lit * (1.05 - 0.07 * warm) + glint;
      out[p + 3] = 255;
    }
  }
  return out;
}

/** How many of a bag picture's own pixels there are to a pixel of what it is drawn on, each way, for smooth edges. */
const FINENESS = 2;
const pictures = new Map<string, OffscreenCanvas>();
const PICTURES = 24;

/**
 * Draws the bags, the first lowest, {@code width} × {@code height} pixels with the top left at (x, y); the same again is
 * drawn from the picture made before. Plain rounded shapes where there is no offscreen canvas (tests).
 */
export function drawBags(
  ctx: CanvasRenderingContext2D,
  bags: readonly PlacedBag[],
  x: number,
  y: number,
  width: number,
  height: number,
  rise = SHADOW_RISE,
): void {
  const picture = bagsCanvas(bags, width, height, rise);
  if (picture) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, x, y, width, height);
    ctx.restore();
    return;
  }
  for (const bag of bags) {
    ctx.save();
    ctx.translate(x + bag.x, y + bag.y);
    ctx.rotate(bag.turn);
    ctx.beginPath();
    ctx.roundRect(
      -bag.width / 2,
      -bag.height / 2,
      bag.width,
      bag.height,
      Math.min(bag.width, bag.height) * 0.2,
    );
    ctx.fillStyle = bag.look.color;
    ctx.fill();
    ctx.restore();
  }
}

function bagsCanvas(
  bags: readonly PlacedBag[],
  width: number,
  height: number,
  rise: number,
): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const key = JSON.stringify([bags, width, height, rise]);
  const found = pictures.get(key);
  if (found) {
    return found;
  }
  const w = Math.max(1, Math.round(width * FINENESS));
  const h = Math.max(1, Math.round(height * FINENESS));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(w, h);
  image.data.set(bagsPixels(bags, w, h, FINENESS, rise));
  ctx.putImageData(image, 0, 0);
  pictures.set(key, canvas);
  if (pictures.size > PICTURES) {
    pictures.delete(pictures.keys().next().value!);
  }
  return canvas;
}
