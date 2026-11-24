import { perlin, random } from './noise';
import { standingSack } from './standing-sack';

/**
 * Stuffed bags of cloth (pillows, cushions, sacks), shaped as real ones are: two sheets sewn together round their edge
 * and filled. Cloth bends but hardly stretches, so a filled bag's sides are drawn in, its corners stay behind as points
 * and its edge gathers in folds, which is what makes it look like a bag rather than a rounded slab. The sheets are grids
 * of points that a small simulation moves: pressed outwards until the filling has its room, held at the cloth's lengths
 * (position based dynamics), sinking and lying on the floor.
 */

/** Where a bag is pressed down, as by a head: its middle as shares of the bag's size, its radius and depth. */
export interface Dent {
  x: number;
  y: number;
  /** As shares of the bag's longer side, and of its height. */
  radius: number;
  depth: number;
}

/** How a bag is cut, sewn and filled. */
export interface BagCut {
  /** The sheets' size, lying flat and empty, in any unit: the shape is in the same. */
  width: number;
  height: number;
  /** A round bag: its sheets are ellipses. */
  round?: boolean;
  /** How rounded its corners are cut, from 0 (square) to 1 (an ellipse). */
  corner?: number;
  /** How full it is: the share of the most the cloth could hold, from 0 to 1. */
  fill: number;
  /** How much the filling sinks and spreads as grain does, from 0 (it holds its shape, as wool) to 1. */
  heavy?: number;
  /** How much larger than its filling the cloth is, from 0 (tight) to 1: the looser, the more it folds. */
  loose?: number;
  /** How stiff the cloth is, from 0 (thin, in many fine folds) to 1 (thick, in few broad ones). */
  stiff?: number;
  /** Tied with a cord, this share of its height down from its top end, which is open: a ruff of cloth past the cord. */
  tied?: number;
  dent?: Dent;
  /** Drawn down in its middle by a button, as a cushion is. */
  button?: boolean;
  /** Not a bag but a mat rolled up, lying along x, drawn in by straps at these shares of its length. */
  rolled?: { straps: number[] };
  /** A sack standing up, tied or open with grain in it (see standing-sack.ts). */
  standing?: { open: boolean };
  /** How many cells the cloth's longer side is divided in. */
  cells?: number;
  seed: number;
}

/**
 * A bag's shape: its sheets as grids of {@code cols} × {@code rows} points, each x, y and z by turns, x and y from the
 * middle of the bag and z up from what it lies on. A point's place in the grid is its place in the flat cloth.
 */
export interface BagShape {
  cols: number;
  rows: number;
  top: Float32Array;
  bottom: Float32Array;
  /** Half the bag's size across and down, and its height. */
  halfWidth: number;
  halfHeight: number;
  tall: number;
  /** How far down the cloth the cord is, as a share of its height; null for a bag not tied. */
  tie: number | null;
  /** How far down the cloth what is in an open bag is seen rather than the cloth; null for a closed one. */
  contents: number | null;
}

/** The steps of the simulation, and how many times in each the cloth's lengths are put right. */
const STEPS = 230;
const ROUNDS = 2;
const CELLS = 32;

/** How firmly a seam is held straight; a round bag's gathers. */
const SEAM = 0.45;
const ROUND_SEAM = 0.12;

/** A neck's radius inside its cord, as a share of the bag's width. */
const NECK = 0.075;

/** Where a point of a grid, (u, v) from -1 to 1 each way, lies on a disc of radius 1: rings of squares become circles. */
function onDisc(u: number, v: number): [number, number] {
  return [u * Math.sqrt(1 - (v * v) / 2), v * Math.sqrt(1 - (u * u) / 2)];
}

/** The most a bag of two sheets {@code w} × {@code h} holds, about (Robin's formula for the paper bag problem). */
export function mostVolume(w: number, h: number): number {
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  return short ** 3 * (long / (Math.PI * short) - 0.142 * (1 - 10 ** (-long / short)));
}

/** The flat sheet's points, x and y by turns, its longer side 1 long, its middle at (0, 0). */
function flatSheet(cut: BagCut, cols: number, rows: number, w: number, h: number): Float64Array {
  const flat = new Float64Array(cols * rows * 2);
  const rounded = cut.round ? 1 : (cut.corner ?? 0);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const u = (i / (cols - 1)) * 2 - 1;
      const v = (j / (rows - 1)) * 2 - 1;
      const [du, dv] = onDisc(u, v);
      const at = (j * cols + i) * 2;
      flat[at] = ((u + (du - u) * rounded) * w) / 2;
      flat[at + 1] = ((v + (dv - v) * rounded) * h) / 2;
    }
  }
  return flat;
}

/** The cloth's threads: which points each joins, how long it is and how firmly it is held at that length. */
interface Threads {
  from: Int32Array;
  to: Int32Array;
  length: Float64Array;
  hold: Float64Array;
}

/**
 * The threads of both sheets: along and across, diagonally (cloth shears more easily than it stretches), and between
 * every second point, so it bends in rounded folds; longer than the flat cloth where it is loose.
 */
function threadsOf(
  cut: BagCut,
  cols: number,
  rows: number,
  flat: Float64Array,
  below: Int32Array,
): Threads {
  const from: number[] = [];
  const to: number[] = [];
  const length: number[] = [];
  const hold: number[] = [];
  const uneven = random(cut.seed ^ 0x1f83d9ab);
  const bend = 0.006 + 0.11 * (cut.stiff ?? 0.4);
  const loose = cut.loose ?? 0.3;
  const seam = cut.round ? ROUND_SEAM : SEAM;
  const points = cols * rows;
  for (const sheet of [0, 1]) {
    const join = (i: number, j: number, i2: number, j2: number, firmly: number) => {
      if (i2 < 0 || i2 >= cols || j2 >= rows) {
        return;
      }
      const p = j * cols + i;
      const q = j2 * cols + i2;
      const a = sheet ? below[p] : p;
      const b = sheet ? below[q] : q;
      // The seam's own threads belong to the upper sheet.
      if (sheet && a < points && b < points) {
        return;
      }
      const x = (flat[p * 2] + flat[q * 2]) / 2;
      const y = (flat[p * 2 + 1] + flat[q * 2 + 1]) / 2;
      const slack = 0.5 + 1.1 * perlin(x, y, 0.4, cut.seed + 17 + sheet * 31);
      from.push(a);
      to.push(b);
      length.push(
        Math.hypot(flat[p * 2] - flat[q * 2], flat[p * 2 + 1] - flat[q * 2 + 1]) *
          (1 + loose * 0.09 * Math.max(0, slack) + (uneven() - 0.5) * 0.02),
      );
      hold.push(firmly);
    };
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        join(i, j, i + 1, j, 1);
        join(i, j, i, j + 1, 1);
        join(i, j, i + 1, j + 1, 0.3);
        join(i, j, i - 1, j + 1, 0.3);
        // The seam, of several layers of cloth, bends less.
        join(i, j, i + 2, j, j === 0 || j === rows - 1 ? seam : bend);
        join(i, j, i, j + 2, i === 0 || i === cols - 1 ? seam : bend);
      }
    }
  }
  return {
    from: Int32Array.from(from),
    to: Int32Array.from(to),
    length: Float64Array.from(length),
    hold: Float64Array.from(hold),
  };
}

/** A mat rolled up: round, a little flattened, drawn in by its straps, the mat's edge lying along it. */
function rolledUp(cut: BagCut): BagShape {
  const cols = 61;
  const rows = 25;
  const pos: [number[], number[]] = [[], []];
  const radius = cut.height / 2;
  for (const [sheet, points] of pos.entries()) {
    for (let j = 0; j < rows; j++) {
      const angle = (j / (rows - 1)) * Math.PI;
      for (let i = 0; i < cols; i++) {
        const u = i / (cols - 1);
        const drawnIn = cut.rolled!.straps.reduce(
          (sum, at) => sum + 0.1 * Math.exp(-(((u - at) / 0.05) ** 2)),
          0,
        );
        // Its ends a little rounded; its outermost layer ending along a line in front, uneven as it is rolled.
        const end = Math.min(u, 1 - u) * (cut.width / radius);
        const rounded = 0.82 + 0.18 * Math.sqrt(Math.min(1, end / 0.35));
        const line = 0.62 + perlin(u, 0, 0.35, cut.seed + 3) * 0.06;
        const layer = sheet === 0 && j / (rows - 1) > line ? -0.07 : 0;
        const swell = perlin(u, angle, 0.22, cut.seed + 7) * 0.05;
        const r = radius * (1 - drawnIn + layer + swell) * rounded;
        points.push(
          (u - 0.5) * cut.width,
          -Math.cos(angle) * r,
          radius * 0.85 * (1 - drawnIn * 0.6) + Math.sin(angle) * r * 0.85 * (sheet ? -1 : 1),
        );
      }
    }
  }
  return {
    cols,
    rows,
    top: Float32Array.from(pos[0]),
    bottom: Float32Array.from(pos[1]),
    halfWidth: cut.width / 2,
    halfHeight: radius,
    tall: radius * 1.7,
    tie: null,
    contents: null,
  };
}

/** The bag of the cut, filled and lying on the floor: the same cut always gives the same shape. */
export function fillBag(cut: BagCut): BagShape {
  if (cut.rolled) {
    return rolledUp(cut);
  }
  if (cut.standing) {
    return standingSack(cut);
  }
  const long = Math.max(cut.width, cut.height);
  const w = cut.width / long;
  const h = cut.height / long;
  const cells = cut.cells ?? CELLS;
  const cols = Math.max(8, Math.round(w * cells)) + 1;
  const rows = Math.max(8, Math.round(h * cells)) + 1;
  const tie = cut.tied ? Math.max(2, Math.round(cut.tied * (rows - 1))) : -1;
  const points = cols * rows;
  const flat = flatSheet(cut, cols, rows, w, h);

  // Where the sheets are sewn together they share their points: round the edge, but for a tied bag's open end.
  const below = new Int32Array(points);
  const rowOf: number[] = [];
  for (let at = 0; at < points; at++) {
    rowOf.push(Math.floor(at / cols));
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const at = j * cols + i;
      const sewn = i === 0 || i === cols - 1 || j === rows - 1 || (j === 0 && tie < 0);
      below[at] = sewn ? at : rowOf.push(j) - 1;
    }
  }
  const count = rowOf.length;
  const pos = new Float64Array(count * 3);
  for (let at = 0; at < points; at++) {
    const x = flat[at * 2];
    const y = flat[at * 2 + 1];
    const bump = perlin(x, y, 0.22, cut.seed + 5) * 0.01;
    const lift = below[at] === at ? 0 : 0.02;
    pos.set([x, y, 0.06 + bump + lift], at * 3);
    if (below[at] !== at) {
      pos.set([x, y, 0.06 + bump - lift], below[at] * 3);
    }
  }
  const old = Float64Array.from(pos);
  const { from, to, length, hold } = threadsOf(cut, cols, rows, flat, below);
  const links = length.length;
  const press = new Float64Array(count * 3);
  const heavy = cut.heavy ?? 0;
  // A tied bag's ruff holds nothing.
  const room = mostVolume(w, h * (1 - (tie > 0 ? tie / (rows - 1) : 0)));
  const target = room * cut.fill * (cut.round ? 0.75 : 1) * (1 - 0.15 * (cut.corner ?? 0));
  const cellArea = (w * h) / ((cols - 1) * (rows - 1));
  const force = 0.00042 / cellArea / 8;
  const weight = 0.000011 + 0.000012 * heavy;
  const neckPoints = tie < 0 ? [] : ringOf(tie, cols, below);

  /**
   * Finds which way the filling presses on each point, as strongly as the cloth round it is large, and what the bag
   * holds now.
   */
  const pressed = (): number => {
    press.fill(0);
    let volume = 0;
    for (const sheet of [0, 1]) {
      const sign = sheet ? -1 : 1;
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          const at = j * cols + i;
          const a = (sheet ? below[at] : at) * 3;
          const b = (sheet ? below[at + 1] : at + 1) * 3;
          const c = (sheet ? below[at + cols] : at + cols) * 3;
          const d = (sheet ? below[at + cols + 1] : at + cols + 1) * 3;
          const ux = pos[d] - pos[a];
          const uy = pos[d + 1] - pos[a + 1];
          const uz = pos[d + 2] - pos[a + 2];
          const vx = pos[c] - pos[b];
          const vy = pos[c + 1] - pos[b + 1];
          const vz = pos[c + 2] - pos[b + 2];
          const x = (uy * vz - uz * vy) * sign;
          const y = (uz * vx - ux * vz) * sign;
          const z = (ux * vy - uy * vx) * sign;
          if (j >= tie) {
            volume += ((pos[a + 2] + pos[b + 2] + pos[c + 2] + pos[d + 2]) / 8) * z;
          }
          for (const p of [a, b, c, d]) {
            press[p] += x;
            press[p + 1] += y;
            press[p + 2] += z;
          }
        }
      }
    }
    return volume;
  };

  for (let step = 0; step < STEPS; step++) {
    const t = step / (STEPS - 1);
    const volume = pressed();
    // Filled bit by bit, pressing less the nearer it is to holding what it should by now.
    const wanted = target * Math.min(1, 0.12 + t * 1.5);
    const full = Math.max(0, Math.min(1, (wanted - volume) / (target * 0.12)));
    const damp = t > 0.8 ? 0.9 : 0.95;
    for (let p = 0; p < count; p++) {
      const at = p * 3;
      let by = force * full;
      if (heavy > 0 && full > 0) {
        // Grain presses harder the deeper it lies.
        by *= 1 + heavy * (1.2 - pos[at + 2] * 9);
      }
      if (rowOf[p] <= tie) {
        by = rowOf[p] === tie ? 0 : force * 0.12;
      }
      for (let k = 0; k < 3; k++) {
        const here = pos[at + k];
        pos[at + k] += (here - old[at + k]) * damp + press[at + k] * by;
        old[at + k] = here;
      }
      pos[at + 2] -= weight;
    }
    for (let round = 0; round < ROUNDS; round++) {
      // Forwards and backwards by turns, so the cloth is not drawn towards one corner.
      const back = (round + step) % 2 === 1;
      for (let m = 0; m < links; m++) {
        const k = back ? links - 1 - m : m;
        const a = from[k] * 3;
        const b = to[k] * 3;
        const dx = pos[b] - pos[a];
        const dy = pos[b + 1] - pos[a + 1];
        const dz = pos[b + 2] - pos[a + 2];
        const far = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
        // Cloth gives way to a push more easily than to a pull.
        const by = ((far - length[k]) / far) * 0.5 * hold[k] * (far > length[k] ? 1 : 0.7);
        pos[a] += dx * by;
        pos[a + 1] += dy * by;
        pos[a + 2] += dz * by;
        pos[b] -= dx * by;
        pos[b + 1] -= dy * by;
        pos[b + 2] -= dz * by;
      }
    }
    if (neckPoints.length) {
      const r = w * Math.max(NECK, 0.5 + (NECK - 0.5) * Math.min(1, t * 2));
      tighten(pos, neckPoints, r);
    }
    if (cut.button && t > 0.3) {
      const p = Math.floor(rows / 2) * cols + Math.floor(cols / 2);
      const over = pos[p * 3 + 2] - (0.2 - 0.12 * Math.min(1, (t - 0.3) * 2)) * Math.min(w, h);
      pos[p * 3 + 2] -= Math.max(0, over);
    }
    if (cut.dent && t > 0.45) {
      pressIn(pos, points, cut.dent, w, h, Math.min(1, (t - 0.45) * 2.4));
    }
    for (let at = 0; at < count * 3; at += 3) {
      if (pos[at + 2] < 0) {
        pos[at + 2] = 0;
        // What lies on the floor hardly slides.
        old[at] += (pos[at] - old[at]) * 0.6;
        old[at + 1] += (pos[at + 1] - old[at + 1]) * 0.6;
      }
    }
  }
  smoothed(pos, below, cols, rows);
  return shapeOf(pos, below, cols, rows, long, tie < 0 ? null : tie / (rows - 1));
}

/** Moves each point half way to the middle of those beside it: on the seam, of those beside it along the seam. */
function smoothed(pos: Float64Array, below: Int32Array, cols: number, rows: number): void {
  const from = Float64Array.from(pos);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const edgeI = i === 0 || i === cols - 1;
      const edgeJ = j === 0 || j === rows - 1;
      if (edgeI && edgeJ) {
        continue;
      }
      const beside: [number, number][] = [];
      if (!edgeI) {
        beside.push([i - 1, j], [i + 1, j]);
      }
      if (!edgeJ) {
        beside.push([i, j - 1], [i, j + 1]);
      }
      for (const sheet of [0, 1]) {
        const id = (ii: number, jj: number) => (sheet ? below[jj * cols + ii] : jj * cols + ii) * 3;
        // On a seam along one side, only the seam's own points.
        const along = beside.filter(([ii, jj]) => (edgeI ? ii === i : edgeJ ? jj === j : true));
        const at = id(i, j);
        for (let k = 0; k < 3; k++) {
          let mean = 0;
          for (const [ii, jj] of along) {
            mean += from[id(ii, jj) + k] / along.length;
          }
          pos[at + k] = from[at + k] * 0.5 + mean * 0.5;
        }
      }
    }
  }
}

/** The points of both sheets in a row, each once. */
function ringOf(row: number, cols: number, below: Int32Array): number[] {
  const ring = new Set<number>();
  for (let i = 0; i < cols; i++) {
    ring.add(row * cols + i);
    ring.add(below[row * cols + i]);
  }
  return [...ring];
}

/** Draws a ring of points together, as a cord does: none further than {@code r} from their middle, all level along y. */
function tighten(pos: Float64Array, ring: number[], r: number): void {
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of ring) {
    cx += pos[p * 3] / ring.length;
    cy += pos[p * 3 + 1] / ring.length;
    cz += pos[p * 3 + 2] / ring.length;
  }
  for (const p of ring) {
    const dx = pos[p * 3] - cx;
    const dz = pos[p * 3 + 2] - cz;
    const far = Math.hypot(dx, dz);
    if (far > r) {
      pos[p * 3] = cx + (dx * r) / far;
      pos[p * 3 + 2] = cz + (dz * r) / far;
    }
    pos[p * 3 + 1] += (cy - pos[p * 3 + 1]) * 0.5;
  }
}

/** Presses the upper sheet down under a ball, {@code share} of the dent's depth so far. */
function pressIn(
  pos: Float64Array,
  points: number,
  dent: Dent,
  w: number,
  h: number,
  share: number,
): void {
  const x = (dent.x - 0.5) * w;
  const y = (dent.y - 0.5) * h;
  const lowest = 0.3 * Math.min(w, h) * (1.25 - dent.depth * share);
  for (let at = 0; at < points * 3; at += 3) {
    const d = Math.hypot(pos[at] - x, pos[at + 1] - y) / dent.radius;
    if (d < 1.6) {
      pos[at + 2] = Math.min(pos[at + 2], lowest + dent.radius * 0.36 * d * d);
    }
  }
}

/** The points as a bag's shape, about its middle and in its cut's unit. */
function shapeOf(
  pos: Float64Array,
  below: Int32Array,
  cols: number,
  rows: number,
  unit: number,
  tie: number | null,
): BagShape {
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity, 0];
  for (let at = 0; at < pos.length; at += 3) {
    for (let k = 0; k < 3; k++) {
      high[k] = Math.max(high[k], pos[at + k]);
      if (k < 2) {
        low[k] = Math.min(low[k], pos[at + k]);
      }
    }
  }
  const middle = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, 0];
  const top = new Float32Array(cols * rows * 3);
  const bottom = new Float32Array(cols * rows * 3);
  for (let at = 0; at < cols * rows; at++) {
    for (let k = 0; k < 3; k++) {
      top[at * 3 + k] = (pos[at * 3 + k] - middle[k]) * unit;
      bottom[at * 3 + k] = (pos[below[at] * 3 + k] - middle[k]) * unit;
    }
  }
  return {
    cols,
    rows,
    top,
    bottom,
    halfWidth: ((high[0] - low[0]) / 2) * unit,
    halfHeight: ((high[1] - low[1]) / 2) * unit,
    tall: high[2] * unit,
    tie,
    contents: null,
  };
}
