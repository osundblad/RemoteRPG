import type { BackgroundSettings } from './settings';
import { Flat, flatten } from './curves';
import { BackgroundDesign, Feature } from './design';
import { widthOf } from './design-edits';
import { SHADOW_PER_HEIGHT } from './boundary-look';
import { SQUARE } from './materials';

/**
 * A background design made ready to render: each visible feature flattened to board pixels with how far it reaches,
 * its segments in a grid of cells so a pixel looks only at those near it, and the closed ones' outlines kept for the
 * inside test. It depends on the design alone, never on the part being rendered, so any part rendered on its own
 * matches the whole picture exactly.
 */
export interface CompiledDesign {
  base: BackgroundSettings;
  features: CompiledFeature[];
  /** Each segment's ends, in board pixels, and the feature it is of. */
  ax: Float64Array;
  ay: Float64Array;
  bx: Float64Array;
  by: Float64Array;
  segFeature: Int32Array;
  /** The length along its feature to each segment's start, and its half widths at either end. */
  segU: Float64Array;
  segHw0: Float64Array;
  segHw1: Float64Array;
  grid: Grid;
}

/** A visible feature of a compiled design. */
export interface CompiledFeature {
  feature: Feature;
  flat: Flat;
  /** How far from its line (or outline) the feature changes anything, in board pixels. */
  reach: number;
  /** Its outline's top and bottom, in board pixels (closed features). */
  top: number;
  bottom: number;
}

/**
 * A grid of square cells over the features' reach, each listing the segments a point in it may be within reach of:
 * cell c's segments are {@code items[starts[c]]} up to {@code items[starts[c + 1]]}, a feature's together.
 */
interface Grid {
  left: number;
  top: number;
  /** A cell's side, in board pixels. */
  cell: number;
  columns: number;
  rows: number;
  starts: Int32Array;
  items: Int32Array;
}

/** A cell of the grid, in board pixels. */
const CELL = 64;

/**
 * How far from its line or outline a feature reaches, in board pixels: its half width, the bands either side of its
 * edge and the most its ragged edge strays, so that beyond it the feature changes nothing.
 */
export function reachOf(feature: Feature): number {
  const px = (squares: number) => squares * SQUARE;
  switch (feature.kind) {
    case 'area':
      return areaEdge(feature).soft + areaEdge(feature).amplitude + 2;
    case 'lake':
      // The deep water from one and a half shallows in; the bank's noise up to 1.4 times its width out.
      return (
        Math.max(1.5 * px(feature.shallows), 1.4 * px(feature.bankWidth), WET) +
        lakeAmplitude(feature) +
        SHORE_FRAY +
        SMOOTH +
        4
      );
    case 'river':
      // Its water reaches its half width; its bank and wet ground beyond, as far as its edge strays.
      return (
        px(maxWidth(feature)) / 2 +
        Math.max(1.4 * px(feature.bankWidth), WET) +
        riverAmplitude(feature) +
        SHORE_FRAY +
        SMOOTH +
        4
      );
    case 'road':
      // Its surface, its worn verge (whose edge strays a third of its width), as far as its edges stray.
      return (
        px(maxWidth(feature)) / 2 +
        1.3 * px(feature.verge) +
        roadAmplitude(feature) +
        ROAD_FRAY +
        SMOOTH +
        4
      );
    case 'boundary':
      // Its lumpy edge strays to 1.1 times its half width; its shadow falls its height's length to the bottom right.
      return (
        (1.1 * px(maxWidth(feature))) / 2 + Math.SQRT2 * feature.height * SHADOW_PER_HEIGHT + 8
      );
  }
}

/** How far from the water's edge the ground is wet, darkened, in board pixels. */
export const WET = 0.15 * SQUARE;

/** The widest a feature is anywhere along it, in squares. */
function maxWidth(feature: Feature): number {
  return Math.max(widthOf(feature), ...feature.curve.points.map((p) => p.width ?? 0));
}

/**
 * An area's edge: how soft it is (half its width of fading) and how far its noise moves it, in board pixels. A soft
 * edge fades over its width, a ragged one is torn that far.
 */
export function areaEdge(feature: Feature & { kind: 'area' }): { soft: number; amplitude: number } {
  const width = feature.edgeWidth * SQUARE;
  return feature.edge === 'soft'
    ? { soft: Math.max(4, width / 2), amplitude: Math.max(4, width / 2) * 0.3 }
    : { soft: 1.5, amplitude: Math.max(6, width) };
}

/** How far a lake's shore frays in and out on a small scale, in board pixels. */
export const SHORE_FRAY = 5;

/** How far a road's edges stray from its width, in board pixels: half a square at the most ragged. */
export function roadAmplitude(feature: Feature & { kind: 'road' }): number {
  return feature.roughness * 0.5 * SQUARE;
}

/** How far a road's edge frays in and out on a small scale, in board pixels. */
export const ROAD_FRAY = 2;

/** How far a river's banks stray from its width, in board pixels: a little, more for a wide river. */
export function riverAmplitude(feature: Feature & { kind: 'river' }): number {
  return Math.min(0.12 * feature.width, 0.25) * SQUARE;
}

/**
 * How far waters round into each other where they meet, in board pixels; their reach includes it, so a water beyond
 * its reach moves no edge of another one.
 */
export const SMOOTH = 0.5 * SQUARE;

/** How far a lake's shore strays from its outline, in board pixels. */
export function lakeAmplitude(feature: Feature & { kind: 'lake' }): number {
  return feature.roughness * 0.6 * SQUARE;
}

/**
 * Compiles a design for rendering; its hidden features are left out. {@code cell} is the grid's (tests make it one
 * cell, which looks at every segment).
 */
export function compileDesign(design: BackgroundDesign, cell = CELL): CompiledDesign {
  const features: CompiledFeature[] = [];
  for (const feature of design.features) {
    if (feature.hidden) {
      continue;
    }
    const flat = flatten(feature.curve, widthOf(feature), SQUARE);
    if (flat.xs.length < 2) {
      continue;
    }
    let top = Infinity;
    let bottom = -Infinity;
    for (const y of flat.ys) {
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    features.push({ feature, flat, reach: reachOf(feature), top, bottom });
  }
  const total = features.reduce((sum, f) => sum + f.flat.xs.length - 1, 0);
  const ax = new Float64Array(total);
  const ay = new Float64Array(total);
  const bx = new Float64Array(total);
  const by = new Float64Array(total);
  const segFeature = new Int32Array(total);
  const segU = new Float64Array(total);
  const segHw0 = new Float64Array(total);
  const segHw1 = new Float64Array(total);
  let s = 0;
  let left = Infinity;
  let gridTop = Infinity;
  let right = -Infinity;
  let gridBottom = -Infinity;
  features.forEach((compiled, f) => {
    const { flat, reach } = compiled;
    for (let i = 0; i + 1 < flat.xs.length; i++, s++) {
      ax[s] = flat.xs[i];
      ay[s] = flat.ys[i];
      bx[s] = flat.xs[i + 1];
      by[s] = flat.ys[i + 1];
      segFeature[s] = f;
      segU[s] = flat.us[i];
      segHw0[s] = flat.hws[i];
      segHw1[s] = flat.hws[i + 1];
      left = Math.min(left, Math.min(ax[s], bx[s]) - reach);
      right = Math.max(right, Math.max(ax[s], bx[s]) + reach);
      gridTop = Math.min(gridTop, Math.min(ay[s], by[s]) - reach);
      gridBottom = Math.max(gridBottom, Math.max(ay[s], by[s]) + reach);
    }
  });
  const grid = buildGrid(
    features,
    ax,
    ay,
    bx,
    by,
    segFeature,
    total,
    left,
    gridTop,
    right,
    gridBottom,
    cell,
  );
  return { base: design.base, features, ax, ay, bx, by, segFeature, segU, segHw0, segHw1, grid };
}

/** The grid of cells over the segments' reach, each cell listing the segments it is within reach of. */
function buildGrid(
  features: CompiledFeature[],
  ax: Float64Array,
  ay: Float64Array,
  bx: Float64Array,
  by: Float64Array,
  segFeature: Int32Array,
  total: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
  cell: number,
): Grid {
  if (total === 0) {
    return {
      left: 0,
      top: 0,
      cell,
      columns: 0,
      rows: 0,
      starts: new Int32Array(1),
      items: new Int32Array(0),
    };
  }
  const gridLeft = Math.floor(left / cell) * cell;
  const gridTop = Math.floor(top / cell) * cell;
  const columns = Math.max(1, Math.ceil((right - gridLeft) / cell));
  const rows = Math.max(1, Math.ceil((bottom - gridTop) / cell));
  const counts = new Int32Array(columns * rows + 1);
  const cellsOf = (s: number, visit: (c: number) => void) => {
    const reach = features[segFeature[s]].reach;
    const c0 = Math.max(0, Math.floor((Math.min(ax[s], bx[s]) - reach - gridLeft) / cell));
    const c1 = Math.min(
      columns - 1,
      Math.floor((Math.max(ax[s], bx[s]) + reach - gridLeft) / cell),
    );
    const r0 = Math.max(0, Math.floor((Math.min(ay[s], by[s]) - reach - gridTop) / cell));
    const r1 = Math.min(rows - 1, Math.floor((Math.max(ay[s], by[s]) + reach - gridTop) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        visit(r * columns + c);
      }
    }
  };
  for (let s = 0; s < total; s++) {
    cellsOf(s, (c) => counts[c + 1]++);
  }
  const starts = new Int32Array(columns * rows + 1);
  for (let c = 0; c < columns * rows; c++) {
    starts[c + 1] = starts[c] + counts[c + 1];
  }
  const items = new Int32Array(starts[columns * rows]);
  const filled = starts.slice(0, columns * rows);
  for (let s = 0; s < total; s++) {
    cellsOf(s, (c) => (items[filled[c]++] = s));
  }
  return { left: gridLeft, top: gridTop, cell, columns, rows, starts, items };
}

/** What a pixel learns of one feature: the nearest place on its line or outline, within its reach. */
export interface Nearest {
  /** How far, in board pixels; Infinity where nothing of it is within reach. */
  distance: number;
  /** The segment and where along it. */
  segment: number;
  t: number;
}

/**
 * Finds, for each feature with a segment within reach of (x, y), its nearest place: written into {@code nearest} by
 * feature, those found listed in {@code found} (its length set to their number). Most of a map is in no cell and costs
 * one lookup.
 */
export function nearestFeatures(
  compiled: CompiledDesign,
  x: number,
  y: number,
  nearest: Nearest[],
  found: number[],
): void {
  found.length = 0;
  const { grid } = compiled;
  const column = Math.floor((x - grid.left) / grid.cell);
  const row = Math.floor((y - grid.top) / grid.cell);
  if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) {
    return;
  }
  const c = row * grid.columns + column;
  const { ax, ay, bx, by, segFeature } = compiled;
  for (let k = grid.starts[c]; k < grid.starts[c + 1]; k++) {
    const s = grid.items[k];
    const f = segFeature[s];
    const dx = bx[s] - ax[s];
    const dy = by[s] - ay[s];
    const length2 = dx * dx + dy * dy;
    let t = length2 === 0 ? 0 : ((x - ax[s]) * dx + (y - ay[s]) * dy) / length2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax[s] + dx * t - x;
    const ey = ay[s] + dy * t - y;
    const d = Math.sqrt(ex * ex + ey * ey);
    const best = nearest[f];
    // A cell lists a feature's segments together: a feature not met yet starts afresh.
    if (found.length === 0 || found[found.length - 1] !== f) {
      found.push(f);
      best.distance = Infinity;
    }
    if (d < best.distance) {
      best.distance = d;
      best.segment = s;
      best.t = t;
    }
  }
}

/**
 * The place on one feature's line nearest to another point (q), among the segments listed for the cell of (x, y):
 * all of them, for a point within the feature's reach of (x, y). Written into {@code out}; false when the cell lists
 * none of the feature's segments.
 */
export function nearestInCell(
  compiled: CompiledDesign,
  x: number,
  y: number,
  qx: number,
  qy: number,
  feature: number,
  out: Nearest,
): boolean {
  const { grid, ax, ay, bx, by, segFeature } = compiled;
  const column = Math.floor((x - grid.left) / grid.cell);
  const row = Math.floor((y - grid.top) / grid.cell);
  if (column < 0 || row < 0 || column >= grid.columns || row >= grid.rows) {
    return false;
  }
  const c = row * grid.columns + column;
  out.distance = Infinity;
  for (let k = grid.starts[c]; k < grid.starts[c + 1]; k++) {
    const s = grid.items[k];
    if (segFeature[s] !== feature) {
      continue;
    }
    const dx = bx[s] - ax[s];
    const dy = by[s] - ay[s];
    const length2 = dx * dx + dy * dy;
    let t = length2 === 0 ? 0 : ((qx - ax[s]) * dx + (qy - ay[s]) * dy) / length2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax[s] + dx * t - qx;
    const ey = ay[s] + dy * t - qy;
    const d = Math.sqrt(ex * ex + ey * ey);
    if (d < out.distance) {
      out.distance = d;
      out.segment = s;
      out.t = t;
    }
  }
  return out.distance < Infinity;
}

/**
 * Where a row crosses each closed feature's outline: for a feature the row passes through, the sorted x of its
 * crossings (a point is inside where an odd number of them lie to its left); empty for the others. The same half-open
 * rule as {@code shapes.inside}, so a vertex on the row is counted once.
 */
export function rowCrossings(compiled: CompiledDesign, y: number, crossings: number[][]): void {
  compiled.features.forEach((feature, f) => {
    const list = crossings[f];
    list.length = 0;
    const { flat, top, bottom } = feature;
    if (!flat.closed || y < top || y > bottom) {
      return;
    }
    const { xs, ys } = flat;
    for (let i = 0; i + 1 < xs.length; i++) {
      const ya = ys[i];
      const yb = ys[i + 1];
      if (ya > y !== yb > y) {
        list.push(xs[i] + ((y - ya) / (yb - ya)) * (xs[i + 1] - xs[i]));
      }
    }
    list.sort((a, b) => a - b);
  });
}
