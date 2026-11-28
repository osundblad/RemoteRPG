import { BufferImageSource, Sprite, Texture } from 'pixi.js';
import type { Op } from 'roughjs/bin/core';
import { perlin, random } from '../../objects/noise';

/** A rectangle in map pixels. */
export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A pencil line on the map: its points (x0, y0, x1, y1, ...) and its width at full pressure, in map pixels. */
export interface PencilLine {
  points: readonly number[];
  width: number;
}

/** How far apart the points of a curve are put, at most, in map pixels, before the pencil follows them. */
const CURVE_STEP = 4;

/**
 * The paths of Rough.js's steps (move, line, cubic Bézier) as lines of points (x0, y0, x1, y1, ...), a new one at
 * each move; a curve becomes points at most {@code step} apart along it.
 */
export function polylines(ops: readonly Op[], step = CURVE_STEP): number[][] {
  const lines: number[][] = [];
  let line: number[] | null = null;
  for (const { op, data } of ops) {
    if (op === 'move' || !line) {
      line = [data.at(-2)!, data.at(-1)!];
      lines.push(line);
      if (op === 'move') {
        continue;
      }
    }
    if (op === 'lineTo') {
      line.push(data[0], data[1]);
      continue;
    }
    const [x0, y0] = [line.at(-2)!, line.at(-1)!];
    const [c1x, c1y, c2x, c2y, x, y] = data;
    // The control polygon is never shorter than the curve: enough points for it.
    const length =
      Math.hypot(c1x - x0, c1y - y0) +
      Math.hypot(c2x - c1x, c2y - c1y) +
      Math.hypot(x - c2x, y - c2y);
    const count = Math.max(2, Math.ceil(length / step));
    for (let k = 1; k <= count; k++) {
      const t = k / count;
      const u = 1 - t;
      const a = u * u * u;
      const b = 3 * u * u * t;
      const c = 3 * u * t * t;
      const d = t * t * t;
      line.push(a * x0 + b * c1x + c * c2x + d * x, a * y0 + b * c1y + c * c2y + d * y);
    }
  }
  return lines.filter((l) => l.length >= 4);
}

/** The side of the paper's tooth tile, in pixels of the sheet: a power of two, too fine-grained to see it repeat. */
export const TOOTH_TILE = 128;

/**
 * How high the paper is at each pixel of a tile that repeats without a seam, 0 (deepest valley) to 1 (highest peak):
 * a grain that changes pixel by pixel over softer patches, as the tooth of drawing paper does.
 */
export function toothTile(seed = 11): Float32Array {
  const rand = random(seed);
  const tile = new Float32Array(TOOTH_TILE * TOOTH_TILE);
  for (let y = 0; y < TOOTH_TILE; y++) {
    for (let x = 0; x < TOOTH_TILE; x++) {
      const patch = 0.5 + 0.5 * perlin(x, y, 12, seed, TOOTH_TILE);
      tile[y * TOOTH_TILE + x] = 0.65 * rand() + 0.35 * patch;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const h of tile) {
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  return tile.map((h) => (h - low) / (high - low));
}

let tooth: Float32Array | null = null;

/** One pencil stroke: its width at full pressure, in pixels of the sheet, and how the hand moves along it. */
export interface PencilStroke {
  width: number;
  /** Makes the stroke's unevenness: the same seed draws the same stroke. */
  seed: number;
  /** How hard the pencil presses {@code distance} along a stroke {@code length} long (sheet pixels), 0 to 1. */
  pressure?: (distance: number, length: number) => number;
  /** How fast the hand moves there, 0 (slow, deliberate) to 1 (fast). */
  speed?: (distance: number, length: number) => number;
}

/**
 * How far the hand takes, from where the pencil lands and to where it lifts, to press and move as it does along the
 * rest of a stroke, in sheet pixels: a few widths of the line, whatever the stroke's length.
 */
export function handRamp(width: number): number {
  return Math.max(4, 6 * width);
}

/** 0 where a stroke {@code length} long lands and lifts, rising smoothly to 1 {@code ramp} from either end. */
function fromEnds(distance: number, length: number, ramp: number): number {
  const f = Math.max(0, Math.min(1, Math.min(distance, length - distance) / ramp));
  return f * f * (3 - 2 * f);
}

/**
 * A hand's pressure along a stroke: light where it lands and lifts, firm the rest of the way ({@code ramp} from either
 * end, see {@link handRamp}), and a little uneven, by the seed, in waves of some tens of pixels.
 */
export function handPressure(
  seed: number,
  ramp: number,
): (distance: number, length: number) => number {
  return (distance, length) => {
    const uneven = 0.1 * perlin(distance, 0.37, 40, seed);
    return Math.max(0.15, Math.min(1, 0.35 + 0.55 * fromEnds(distance, length, ramp) + uneven));
  };
}

/** A hand's speed along a stroke: slow where it lands and lifts, steady and fairly fast in between. */
export function handSpeed(ramp: number): (distance: number, length: number) => number {
  return (distance, length) => 0.2 + 0.5 * fromEnds(distance, length, ramp);
}

/**
 * How far apart the dabs of graphite are along a stroke, in pixels of the sheet: half a pixel, or an eighth of the
 * stroke's width on a wide one (a thick wall), so each pixel gets about as many dabs whatever the width, and a wide
 * stroke costs in proportion to its width rather than to its width squared.
 */
function dabStep(width: number): number {
  return Math.max(0.5, width / 8);
}
/** How dark the middle of a stroke gets once all its dabs are down, at full pressure, on a peak. */
const STROKE_DARKNESS = 0.85;
/** How soft the line is between the paper the graphite catches on and the paper it misses, in tooth height. */
const CATCH_SOFTNESS = 0.2;
/** How much of a stroke skips, at most, where the hand is fastest and lightest. */
const SKIP = 0.25;
/** How long the runs of skipped dabs are, about, in pixels of the sheet. */
const SKIP_WAVE = 3;

/**
 * Smooth noise along a stroke, 0 to 1 by the distance along it: where the noise is low, a fast stroke skips, so the
 * gaps come in short runs rather than pixel by pixel.
 */
function skipNoise(seed: number, length: number): (distance: number) => number {
  const rand = random(seed ^ 0x5bd1e995);
  const values = Array.from({ length: Math.ceil(length / SKIP_WAVE) + 2 }, () => rand());
  return (distance) => {
    const at = distance / SKIP_WAVE;
    const k = Math.floor(at);
    const f = at - k;
    const smooth = f * f * (3 - 2 * f);
    return values[k] + (values[k + 1] - values[k]) * smooth;
  };
}

/**
 * A sheet of paper the size of a picture, in its pixels, that pencil strokes mark: how much graphite each pixel holds,
 * 0 to 1. A stroke is many tiny dabs along its path (see {@link stroke}); a dab only marks the paper that the pencil's
 * pressure reaches: light pressure the peaks of the paper's tooth, heavier pressure its valleys too.
 */
export class PencilSheet {
  /** The graphite on each pixel, row by row, 0 (bare paper) to 1. */
  readonly graphite: Float32Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.graphite = new Float32Array(width * height);
    tooth ??= toothTile();
  }

  /**
   * Draws a stroke along {@code line} (x0, y0, x1, y1, ...), in pixels of the sheet: dabs half a pixel apart, as wide
   * as the pressure makes them; where the hand is fast and light, runs of them skip.
   */
  stroke(line: readonly number[], stroke: PencilStroke): void {
    const lengths: number[] = [];
    let total = 0;
    for (let k = 2; k < line.length; k += 2) {
      const length = Math.hypot(line[k] - line[k - 2], line[k + 1] - line[k - 1]);
      lengths.push(length);
      total += length;
    }
    if (total === 0) {
      return;
    }
    // A short stroke (a dash, a slat) settles quicker: within a quarter of its length, so it too gets pressed firmly.
    const ramp = Math.min(handRamp(stroke.width), total / 4);
    const pressure = stroke.pressure ?? handPressure(stroke.seed, ramp);
    const speed = stroke.speed ?? handSpeed(ramp);
    const skip = skipNoise(stroke.seed, total);
    // Each pixel the middle of the stroke crosses gets about this many dabs: each adds as much as makes them, together,
    // the stroke's darkness.
    const step = dabStep(stroke.width);
    const dabsOver = Math.max(1, stroke.width / step);
    const dabAlpha = 1 - Math.pow(1 - STROKE_DARKNESS, 1 / dabsOver);
    let segment = 0;
    let start = 0;
    for (let distance = 0; distance <= total; distance += step) {
      while (segment < lengths.length - 1 && distance > start + lengths[segment]) {
        start += lengths[segment];
        segment++;
      }
      const f = lengths[segment] ? Math.min(1, (distance - start) / lengths[segment]) : 0;
      const x = line[2 * segment] + (line[2 * segment + 2] - line[2 * segment]) * f;
      const y = line[2 * segment + 1] + (line[2 * segment + 3] - line[2 * segment + 1]) * f;
      // Off the sheet: nothing to mark (a stroke may run on past the picture's edge).
      if (
        x < -stroke.width ||
        y < -stroke.width ||
        x > this.width + stroke.width ||
        y > this.height + stroke.width
      ) {
        continue;
      }
      const p = Math.max(0, Math.min(1, pressure(distance, total)));
      const v = Math.max(0, Math.min(1, speed(distance, total)));
      if (skip(distance) < SKIP * v * (1 - 0.5 * p)) {
        continue;
      }
      this.dab(x, y, (stroke.width / 2) * (0.4 + 0.6 * p), p, dabAlpha);
    }
  }

  /** One dab of graphite, round with a soft edge, at (cx, cy) with radius r: it marks the paper pressure p reaches. */
  private dab(cx: number, cy: number, r: number, p: number, alpha: number): void {
    const paper = tooth!;
    const left = Math.max(0, Math.floor(cx - r - 1));
    const right = Math.min(this.width - 1, Math.ceil(cx + r + 1));
    const top = Math.max(0, Math.floor(cy - r - 1));
    const bottom = Math.min(this.height - 1, Math.ceil(cy + r + 1));
    for (let y = top; y <= bottom; y++) {
      const row = y * this.width;
      const toothRow = (y & (TOOTH_TILE - 1)) * TOOTH_TILE;
      for (let x = left; x <= right; x++) {
        const edge = Math.min(1, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5);
        if (edge <= 0) {
          continue;
        }
        const caught = Math.min(
          1,
          (paper[toothRow + (x & (TOOTH_TILE - 1))] + p - 1) / CATCH_SOFTNESS,
        );
        if (caught <= 0) {
          continue;
        }
        const i = row + x;
        this.graphite[i] += alpha * edge * caught * (1 - this.graphite[i]);
      }
    }
  }

  /**
   * Rubs out the graphite inside the convex polygon through {@code corners} (x0, y0, ...), in pixels of the sheet: as
   * a careful hand rubs the grid out where a door is drawn.
   */
  erase(corners: readonly number[]): void {
    const n = corners.length / 2;
    const xs = corners.filter((_, k) => k % 2 === 0);
    const ys = corners.filter((_, k) => k % 2 === 1);
    const left = Math.max(0, Math.floor(Math.min(...xs)));
    const right = Math.min(this.width - 1, Math.ceil(Math.max(...xs)));
    const top = Math.max(0, Math.floor(Math.min(...ys)));
    const bottom = Math.min(this.height - 1, Math.ceil(Math.max(...ys)));
    /** Which side of the edge from corner k to the next the point is on. */
    const side = (k: number, x: number, y: number) => {
      const [ax, ay] = [corners[2 * k], corners[2 * k + 1]];
      const [bx, by] = [corners[(2 * k + 2) % (2 * n)], corners[(2 * k + 3) % (2 * n)]];
      return Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    };
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const sides = new Set(Array.from({ length: n }, (_, k) => side(k, x + 0.5, y + 0.5)));
        sides.delete(0);
        if (sides.size <= 1) {
          this.graphite[y * this.width + x] = 0;
        }
      }
    }
  }

  /** The graphite in {@code color} (0xrrggbb) as premultiplied RGBA bytes, row by row: clear where there is none. */
  pixels(color: number): Uint8Array {
    const [r, g, b] = [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
    const bytes = new Uint8Array(this.graphite.length * 4);
    this.graphite.forEach((amount, i) => {
      if (amount > 0) {
        // Rounded, as a byte array would cut 127.5 down to 127.
        const byte = (channel: number) => Math.round(channel * amount);
        bytes.set([byte(r), byte(g), byte(b), byte(255)], i * 4);
      }
    });
    return bytes;
  }

  /** The graphite in {@code color} as a texture of the sheet's size. */
  texture(color: number): Texture {
    return new Texture({
      source: new BufferImageSource({
        resource: this.pixels(color),
        width: this.width,
        height: this.height,
        alphaMode: 'premultiplied-alpha',
      }),
    });
  }
}

/**
 * The pencil lines drawn in {@code color} on a sheet over {@code area}, as a sprite placed there on the map: {@code
 * pixels} pixels of the sheet to a map pixel (the zoom times the screen's resolution), so the picture taken of it is as
 * sharp as the board. Each line is seeded by where it starts, so it presses alike in every picture. The graphite is
 * rubbed out again inside the convex polygons {@code rubbedOut} (x0, y0, ... in map pixels). Whoever asked for it
 * destroys it, with its texture.
 */
export function pencilSprite(
  lines: readonly PencilLine[],
  area: MapRect,
  pixels: number,
  color: number,
  rubbedOut: readonly (readonly number[])[] = [],
): Sprite {
  // The area comes from the screen through the view's transform: a width of 500.0000001 is 500.
  const size = (length: number) => Math.max(1, Math.ceil(length * pixels - 1e-6));
  const sheet = new PencilSheet(size(area.width), size(area.height));
  for (const line of lines) {
    const onSheet = line.points.map((v, k) => (v - (k % 2 === 0 ? area.x : area.y)) * pixels);
    sheet.stroke(onSheet, { width: line.width * pixels, seed: lineSeed(line.points) });
  }
  for (const corners of rubbedOut) {
    sheet.erase(corners.map((v, k) => (v - (k % 2 === 0 ? area.x : area.y)) * pixels));
  }
  const sprite = new Sprite(sheet.texture(color));
  sprite.position.set(area.x, area.y);
  sprite.scale.set(1 / pixels);
  return sprite;
}

/** A seed for a line from where it starts and goes first: the same line, the same seed; the next one another. */
function lineSeed(points: readonly number[]): number {
  let hash = 0x811c9dc5;
  for (const n of points.slice(0, 4)) {
    hash = Math.imul(hash ^ Math.round(n * 8), 0x01000193);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}
