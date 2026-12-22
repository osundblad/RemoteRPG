import { bounds, BuildingDesign, HALVES } from './building-design';
import { between, random, wholeBetween } from './noise';
import { rgba, shade } from './object-generator';
import { withCastShadow, softInk } from './realism';
import { cloud, traceLobed } from './shapes';
import { DRY_GRASS, grass, LOG_WIDTH, LOG_WOOD, roofBush, roofHoles } from './generated-roof';
import { chimneyPlaces, DesignLook } from './designed-building';
import { PX_PER_SQUARE } from './object-generator';

/**
 * The roof of a designed building, which follows any footprint. A hipped roof slopes down to every outer wall at the
 * same pitch, so its height at a point is the distance to the outside, measured as the larger of the distances across
 * and down (a chessboard distance). On a rectangle that gives a ridge along the middle and hips at the ends; at an
 * inside corner (an L, a T) a valley along the diagonal; round a courtyard a ring. A gable roof is the same with the
 * ends of its wings left upright (see {@link gableField}), a pyramid hip roof the hipped one of the footprint stretched
 * to a square (see {@link pyramidField}), and a shed roof one slope across the whole building.
 */

/** Which way a part of the roof slopes down: towards the top of the picture, the right, the bottom or the left. */
export const Facet = { None: 0, North: 1, East: 2, South: 3, West: 4 } as const;
export type Facet = (typeof Facet)[keyof typeof Facet];

/**
 * The shapes a roof can have: hipped (sloping down to every wall), gable (two slopes, the ends upright), shed (one
 * slope) and pyramid hip (sloping down to every wall from one point).
 */
export type RoofShape = 'hipped' | 'gable' | 'shed' | 'pyramid';

/** How the roof looks: the building's look, and the roof's own. */
export interface RoofLook extends DesignLook {
  roof: { color: string; ink: string };
  roofKind: string;
  /** Hipped when left out, as every designed building's roof was before there was a choice. */
  roofShape?: RoofShape;
  snow: boolean;
}

/** A picture of the roof: RGBA pixels, row by row, see-through outside the building and in a ruin's holes. */
export interface RoofPicture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * The roof over each pixel of the picture (the box round the footprint): its height, 0 off the roof; which way it
 * slopes; and how far up the slope from its eave it lies as seen from above, in pixels, which is where its courses
 * are laid.
 */
export interface RoofField {
  width: number;
  height: number;
  heights: Int32Array;
  facets: Uint8Array;
  rise: Float32Array;
}

/** The roof of the given shape over the footprint, {@code pxPerHalf} pixels a half square. */
export function roofField(
  design: BuildingDesign,
  pxPerHalf: number,
  shape: RoofShape = 'hipped',
): RoofField {
  if (shape === 'gable') {
    return gableField(design, pxPerHalf);
  }
  if (shape === 'pyramid') {
    return pyramidField(design, pxPerHalf);
  }
  if (shape === 'shed') {
    return shedField(design, pxPerHalf);
  }
  const { width, height, heights } = roofHeights(design, pxPerHalf);
  return {
    width,
    height,
    heights,
    facets: roofFacets(heights, width, height),
    rise: Float32Array.from(heights),
  };
}

/** The footprint as half squares within its box: its size, and whether a half square of it is inside the building. */
function footprint(design: BuildingDesign): {
  columns: number;
  rows: number;
  inside: (column: number, row: number) => boolean;
} {
  const box = bounds(design)!;
  const columns = box.right - box.left;
  const rows = box.bottom - box.top;
  return {
    columns,
    rows,
    inside: (c, r) =>
      c >= 0 &&
      r >= 0 &&
      c < columns &&
      r < rows &&
      design.cells[(box.top + r) * HALVES + box.left + c] !== '.',
  };
}

/** Nothing beyond the picture: everything off it is outside. */
const OUTSIDE = () => 0;

/**
 * Turns each non-zero value into its chessboard distance to the nearest zero, in place: 1 next to a zero. Off the
 * grid, {@code beyond} says what lies there.
 */
function chessboard(
  values: Int32Array,
  width: number,
  height: number,
  beyond: (x: number, y: number) => number = OUTSIDE,
): void {
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? beyond(x, y) : values[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (values[i] !== 0) {
        values[i] = Math.min(
          values[i],
          at(x - 1, y) + 1,
          at(x - 1, y - 1) + 1,
          at(x, y - 1) + 1,
          at(x + 1, y - 1) + 1,
        );
      }
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (values[i] !== 0) {
        values[i] = Math.min(
          values[i],
          at(x + 1, y) + 1,
          at(x + 1, y + 1) + 1,
          at(x, y + 1) + 1,
          at(x - 1, y + 1) + 1,
        );
      }
    }
  }
}

/**
 * The height of the hipped roof at each pixel of the picture (the box round the footprint, {@code pxPerHalf} pixels a
 * half square): its chessboard distance to the outside, 1 next to an outer wall, 0 outside.
 */
export function roofHeights(
  design: BuildingDesign,
  pxPerHalf: number,
): { width: number; height: number; heights: Int32Array } {
  const { columns, rows, inside } = footprint(design);
  const width = columns * pxPerHalf;
  const height = rows * pxPerHalf;
  const heights = new Int32Array(width * height);
  const far = width + height;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      heights[y * width + x] = inside(Math.floor(x / pxPerHalf), Math.floor(y / pxPerHalf))
        ? far
        : 0;
    }
  }
  chessboard(heights, width, height);
  return { width, height, heights };
}

/**
 * Which way the roof slopes at each pixel: towards the lower of its neighbors above, right, below and left (above
 * and below first, so a hip runs along the diagonal between the two); None outside. Off the picture, {@code beyond}
 * says how high the roof is (0, outside, unless a gable's wing runs on there).
 */
export function roofFacets(
  heights: Int32Array,
  width: number,
  height: number,
  beyond: (x: number, y: number) => number = OUTSIDE,
): Uint8Array {
  const facets = new Uint8Array(width * height);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? beyond(x, y) : heights[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const h = heights[y * width + x];
      if (h === 0) {
        continue;
      }
      const options: [number, Facet][] = [
        [at(x, y - 1), Facet.North],
        [at(x, y + 1), Facet.South],
        [at(x - 1, y), Facet.West],
        [at(x + 1, y), Facet.East],
      ];
      let best: [number, Facet] = [h, Facet.North];
      for (const option of options) {
        if (option[0] < best[0]) {
          best = option;
        }
      }
      facets[y * width + x] = best[1];
    }
  }
  return facets;
}

/** The four sides of a half square, as bits: the way out through its wall, and the way along that wall. */
const SIDES = [
  { bit: 1, out: [0, -1], along: [1, 0], upright: false },
  { bit: 2, out: [1, 0], along: [0, 1], upright: true },
  { bit: 4, out: [0, 1], along: [1, 0], upright: false },
  { bit: 8, out: [-1, 0], along: [0, 1], upright: true },
] as const;

/**
 * The gable roof: the hipped one, but with the end of each wing upright, so that its two slopes run on to it. An end
 * is a stretch of outer wall with an outside corner at both ends and the building at least as deep behind it as it
 * is long (a square as wide as the wall fits behind it): the short ends of a rectangle, of an L's arms, of a T's stem.
 * Where a rectangle is a square, the ridge runs across the picture, so only the left and right walls are ends when
 * the building is exactly as deep behind them. Each end's wing is thought of as going on past it for ever: the roof is
 * the hipped one of the footprint with those strips added, cut back to the footprint.
 */
export function gableField(design: BuildingDesign, pxPerHalf: number): RoofField {
  const { columns, rows, inside } = footprint(design);
  const within = (c: number, r: number) => c >= 0 && r >= 0 && c < columns && r < rows;
  /** The half squares a wing goes on through, outside the building. */
  const strip = new Uint8Array(columns * rows);
  /** For the half squares at the edge of the box: the sides past which a wing goes on, as bits. */
  const open = new Uint8Array(columns * rows);
  for (const side of SIDES) {
    const [oc, or] = side.out;
    const [ac, ar] = side.along;
    const wall = (c: number, r: number) => inside(c, r) && !inside(c + oc, r + or);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        // Each stretch of wall once, from its first half square.
        if (!wall(c, r) || wall(c - ac, r - ar)) {
          continue;
        }
        let length = 0;
        while (wall(c + ac * length, r + ar * length)) {
          length++;
        }
        const outsideCorners = !inside(c - ac, r - ar) && !inside(c + ac * length, r + ar * length);
        const depth = side.upright ? length : length + 1;
        let deep = outsideCorners;
        for (let k = 0; deep && k < depth; k++) {
          for (let j = 0; deep && j < length; j++) {
            deep = inside(c + ac * j - oc * k, r + ar * j - or * k);
          }
        }
        if (!deep) {
          continue;
        }
        for (let j = 0; j < length; j++) {
          let lastC = c + ac * j;
          let lastR = r + ar * j;
          let pc = lastC + oc;
          let pr = lastR + or;
          while (within(pc, pr) && !inside(pc, pr)) {
            strip[pr * columns + pc] = 1;
            lastC = pc;
            lastR = pr;
            pc += oc;
            pr += or;
          }
          if (!within(pc, pr)) {
            open[lastR * columns + lastC] |= side.bit;
          }
        }
      }
    }
  }
  const width = columns * pxPerHalf;
  const height = rows * pxPerHalf;
  const far = (width + height) * 4;
  const cellOf = (x: number, y: number) =>
    Math.floor(y / pxPerHalf) * columns + Math.floor(x / pxPerHalf);
  const heights = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const cell = cellOf(x, y);
      heights[y * width + x] =
        strip[cell] || inside(cell % columns, Math.floor(cell / columns)) ? far : 0;
    }
  }
  // Off the picture: outside, unless a wing goes on past the edge there.
  const beyond = (x: number, y: number) => {
    const across = x < 0 ? 8 : x >= width ? 2 : 0;
    const down = y < 0 ? 1 : y >= height ? 4 : 0;
    if ((across && down) || !(across || down)) {
      return 0;
    }
    const cell = cellOf(Math.min(width - 1, Math.max(0, x)), Math.min(height - 1, Math.max(0, y)));
    return open[cell] & (across | down) ? far : 0;
  };
  chessboard(heights, width, height, beyond);
  const facets = roofFacets(heights, width, height, beyond);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (strip[cellOf(x, y)]) {
        heights[y * width + x] = 0;
        facets[y * width + x] = Facet.None;
      }
    }
  }
  return { width, height, heights, facets, rise: Float32Array.from(heights) };
}

/**
 * The pyramid hip roof: the hipped roof of the footprint stretched to a square, squeezed back. On a rectangle its four
 * slopes meet in one point over the middle, the long sides' slopes gentler than the short ones'; on any other footprint
 * it is a hipped roof with its ridges shortened. The courses lie as far apart on every slope, seen from above.
 */
export function pyramidField(design: BuildingDesign, pxPerHalf: number): RoofField {
  const { columns, rows, inside } = footprint(design);
  const width = columns * pxPerHalf;
  const height = rows * pxPerHalf;
  const side = Math.max(width, height);
  const square = new Int32Array(side * side);
  const far = side * 2;
  for (let sy = 0; sy < side; sy++) {
    const row = Math.floor(Math.floor((sy * height) / side) / pxPerHalf);
    for (let sx = 0; sx < side; sx++) {
      const column = Math.floor(Math.floor((sx * width) / side) / pxPerHalf);
      square[sy * side + sx] = inside(column, row) ? far : 0;
    }
  }
  chessboard(square, side, side);
  const across = side / width;
  const down = side / height;
  const heights = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(side - 1, Math.floor((y + 0.5) * down));
    for (let x = 0; x < width; x++) {
      if (inside(Math.floor(x / pxPerHalf), Math.floor(y / pxPerHalf))) {
        const sx = Math.min(side - 1, Math.floor((x + 0.5) * across));
        heights[y * width + x] = Math.max(1, square[sy * side + sx]);
      }
    }
  }
  const facets = roofFacets(heights, width, height);
  const rise = new Float32Array(width * height);
  for (let i = 0; i < rise.length; i++) {
    const facet = facets[i];
    rise[i] = heights[i] / (facet === Facet.North || facet === Facet.South ? down : across);
  }
  return { width, height, heights, facets, rise };
}

/**
 * The shed roof: one slope over the whole building, down to the top of the picture (to the left on a building taller
 * than it is wide), so it faces the light.
 */
export function shedField(design: BuildingDesign, pxPerHalf: number): RoofField {
  const { columns, rows, inside } = footprint(design);
  const width = columns * pxPerHalf;
  const height = rows * pxPerHalf;
  const tall = height > width;
  const heights = new Int32Array(width * height);
  const facets = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (inside(Math.floor(x / pxPerHalf), Math.floor(y / pxPerHalf))) {
        heights[y * width + x] = (tall ? x : y) + 1;
        facets[y * width + x] = tall ? Facet.West : Facet.North;
      }
    }
  }
  return { width, height, heights, facets, rise: Float32Array.from(heights) };
}

/** How the courses of each kind of roof are laid: their depth, the width of a tile (0 for thatch), in squares. */
const COURSES: Record<string, { depth: number; tile: number }> = {
  thatch: { depth: 0.09, tile: 0 },
  shingles: { depth: 0.12, tile: 0.18 },
  slate: { depth: 0.1, tile: 0.22 },
  tiles: { depth: 0.11, tile: 0.16 },
};

/** Light from the top left: how much lighter (or darker) each slope is. */
const LIGHT: Record<Facet, number> = {
  [Facet.None]: 0,
  [Facet.North]: 0.14,
  [Facet.West]: 0.06,
  [Facet.East]: -0.06,
  [Facet.South]: -0.14,
};

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A number from 0 to 1 for the two whole numbers and the seed, the same each time. */
function hash(a: number, b: number, seed: number): number {
  let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(seed, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The roof's picture: each slope lit from the top left, laid in courses of its material along lines of equal height
 * (thatch in streaks, the others in tiles of slightly different shades) or of logs running down it, dark along its
 * ridges, hips and valleys and at its eaves and gable ends, under snow if it has some, and with holes where a ruined
 * roof has fallen in. A sod roof is grass over its logs, but for a log along the eaves holding the turf and patches
 * where the grass is thin.
 */
export function roofPicture(
  design: BuildingDesign,
  look: RoofLook,
  pxPerHalf = PX_PER_SQUARE / 2,
): RoofPicture {
  const shape = look.roofShape ?? 'hipped';
  const field = roofField(design, pxPerHalf, shape);
  const { width, height, heights, facets, rise } = field;
  const scale = (pxPerHalf * 2) / PX_PER_SQUARE;
  const kind = look.roofKind;
  const sod = kind === 'sod';
  const logs = sod || kind === 'logs';
  const courses = COURSES[kind] ?? COURSES['thatch'];
  const depth = Math.max(2, courses.depth * PX_PER_SQUARE * scale);
  const tile = courses.tile * PX_PER_SQUARE * scale;
  const log = Math.max(3, LOG_WIDTH * PX_PER_SQUARE * scale);
  // A ruin's holes lie where they would in a hipped roof, whatever its shape: well within the walls. A roof of logs
  // loses pieces of logs instead.
  const holes =
    look.condition !== 'ruined'
      ? null
      : logs
        ? gapDistances(field, logGapsOf(design, look.seed), scale, log)
        : holeDistances(
            design,
            shape === 'hipped' ? heights : roofHeights(design, pxPerHalf).heights,
            width,
            height,
            pxPerHalf,
            look.seed,
          );
  // A shed roof's capping along its upper edge: as wide as a ridge's.
  const capping = Math.max(2, Math.round(PX_PER_SQUARE * 0.12 * scale));
  const tall = height > width;
  const [br, bg, bb] = rgb(look.roof.color);
  const [ir, ig, ib] = rgb(look.roof.ink);
  const [wr, wg, wb] = rgb(LOG_WOOD.color);
  const [wir, wig, wib] = rgb(LOG_WOOD.ink);
  const [dr, dg, db] = rgb(DRY_GRASS);
  const off = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height || heights[y * width + x] === 0;
  /** Within two pixels of the roof's edge, straight across or down: at its eaves or a gable end. */
  const atEdge = (x: number, y: number) =>
    off(x - 1, y) ||
    off(x + 1, y) ||
    off(x, y - 1) ||
    off(x, y + 1) ||
    off(x - 2, y) ||
    off(x + 2, y) ||
    off(x, y - 2) ||
    off(x, y + 2);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const h = heights[i];
      const hole = holes ? holes[i] : Infinity;
      if (h === 0 || hole === 0) {
        continue;
      }
      const facet = facets[i] as Facet;
      const up = rise[i];
      const along = facet === Facet.North || facet === Facet.South ? x : y;
      // How much lighter or darker, and how much of the ink, this pixel takes; and whether it shows the logs under
      // a sod roof's grass, in their own colors.
      let light = LIGHT[facet];
      let ink = 0;
      let wood = false;
      let turf = false;
      let dry = 0;
      if (logs) {
        if (sod) {
          const tuft =
            up < log ? null : grass(x / scale, y / scale, look.seed + 41, look.condition);
          if (up < log) {
            // The log along the eaves that holds the turf: round across, up the slope.
            const t = up / log;
            light += 0.12 - Math.abs(t - 0.35) * 0.5;
            light += (hash(Math.floor(along / (log * 0.7)), facet, look.seed + 9) - 0.5) * 0.08;
            if (up > log - 1) {
              ink = 0.55;
            }
            wood = true;
          } else if (tuft !== null) {
            turf = true;
            light = LIGHT[facet] * 0.8 + tuft.light;
            dry = tuft.dry;
          } else {
            wood = true;
          }
        }
        if (!turf && !(sod && up < log)) {
          // Logs side by side, each running down the slope: round across, its bark streaked along it.
          const position = along / log;
          const n = Math.floor(position);
          const t = position - n;
          light += 0.12 - Math.abs(t - 0.35) * 0.5;
          light += (hash(n, facet, look.seed + 5) - 0.5) * 0.14;
          light += (hash(n, Math.floor(up / (log * 0.7)), look.seed + 6) - 0.5) * 0.08;
          if (along % log < 1) {
            ink = 0.6;
          }
        }
      } else {
        const course = Math.floor(up / depth);
        if (tile > 0) {
          const shift = (course % 2) * (tile / 2);
          const piece = Math.floor((along + shift) / tile);
          light += (hash(course, piece, look.seed) - 0.5) * 0.16;
          if ((along + shift) % tile < 1) {
            ink = Math.max(ink, 0.35);
          }
        } else {
          light += (hash(course, Math.floor(along / 3), look.seed) - 0.5) * 0.24;
        }
        if (up % depth < 1) {
          ink = Math.max(ink, tile > 0 ? 0.5 : 0.3);
        }
      }
      // Ridges, hips and valleys: where the slope turns.
      for (const [nx, ny] of [
        [x + 1, y],
        [x, y + 1],
      ]) {
        if (nx < width && ny < height) {
          const j = ny * width + nx;
          if (heights[j] > 0 && facets[j] !== facet) {
            // Soft where grass grows over it.
            ink = Math.max(ink, turf ? 0.3 : 0.65);
          }
        }
      }
      if (shape === 'hipped' ? h <= 2 : atEdge(x, y)) {
        ink = Math.max(ink, 0.45);
      }
      if (shape === 'shed' && (tall ? off(x + capping, y) : off(x, y + capping))) {
        light -= 0.3;
        ink = Math.max(ink, off(tall ? x + 1 : x, tall ? y : y + 1) ? 0.65 : 0.2);
      }
      if (hole <= 4) {
        // Charred and broken round a hole.
        ink = Math.max(ink, 0.7);
      }
      let r = tone(wood ? wr : br + (dr - br) * dry, light);
      let g = tone(wood ? wg : bg + (dg - bg) * dry, light);
      let b = tone(wood ? wb : bb + (db - bb) * dry, light);
      if (look.snow) {
        const cover = facet === Facet.North || facet === Facet.West ? 0.82 : 0.62;
        r = r + (242 - r) * cover;
        g = g + (246 - g) * cover;
        b = b + (250 - b) * cover;
        ink *= 0.45;
      }
      const k = i * 4;
      data[k] = r + ((wood ? wir : ir) - r) * ink;
      data[k + 1] = g + ((wood ? wig : ig) - g) * ink;
      data[k + 2] = b + ((wood ? wib : ib) - b) * ink;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}

/** A color channel lighter (amount > 0) or darker (amount < 0), by up to 1. */
function tone(channel: number, amount: number): number {
  return amount >= 0 ? channel + (255 - channel) * amount : channel * (1 + amount);
}

/**
 * Where a ruined roof of logs (bare or under grass) has lost pieces of its logs, fallen into the building, at full
 * size: one to three, more on a bigger roof, each up to two squares long, its middle at least a square in from the
 * outer walls (or half a square on a small building) and none close to another.
 */
export function logGapsOf(
  design: BuildingDesign,
  seed: number,
): { x: number; y: number; length: number }[] {
  const { columns, rows, inside } = footprint(design);
  const half = PX_PER_SQUARE / 2;
  const cells = deepCells(design);
  const rand = random(seed + 131);
  let squares = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      squares += inside(c, r) ? 0.25 : 0;
    }
  }
  const count = wholeBetween(rand, 1, Math.min(3, 1 + Math.floor(squares / 8)));
  const gaps: { x: number; y: number; length: number }[] = [];
  for (let tries = 0; cells.length && gaps.length < count && tries < count * 12; tries++) {
    const [c, r] = cells[Math.floor(rand() * cells.length)];
    const x = (c + between(rand, 0.25, 0.75)) * half;
    const y = (r + between(rand, 0.25, 0.75)) * half;
    if (gaps.some((g) => Math.hypot(g.x - x, g.y - y) < PX_PER_SQUARE * 1.5)) {
      continue;
    }
    gaps.push({ x, y, length: PX_PER_SQUARE * between(rand, 0.7, 2) });
  }
  return gaps;
}

/**
 * The half squares of the footprint at least a square in from its outer walls, or, on a building too small to have
 * any, half a square in.
 */
function deepCells(design: BuildingDesign): [number, number][] {
  const { columns, rows, inside } = footprint(design);
  const by = (reach: number) => {
    const cells: [number, number][] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let deep = true;
        for (let dr = -reach; deep && dr <= reach; dr++) {
          for (let dc = -reach; deep && dc <= reach; dc++) {
            deep = inside(c + dc, r + dr);
          }
        }
        if (deep) {
          cells.push([c, r]);
        }
      }
    }
    return cells;
  };
  const deep = by(2);
  return deep.length ? deep : by(1);
}

/**
 * For a ruined roof of logs: each pixel's chessboard distance to the nearest gap (see {@link logGapsOf}), 0 in one. A gap
 * is the piece of the log through its middle, along the slope there, its broken ends jagged.
 */
function gapDistances(
  field: RoofField,
  gaps: readonly { x: number; y: number; length: number }[],
  scale: number,
  log: number,
): Int32Array {
  const { width, height, heights, facets, rise } = field;
  const far = width + height;
  const distance = new Int32Array(width * height).fill(far);
  const tooth = PX_PER_SQUARE * 0.08 * scale;
  for (const gap of gaps) {
    const gx = Math.min(width - 1, Math.round(gap.x * scale));
    const gy = Math.min(height - 1, Math.round(gap.y * scale));
    const middle = gy * width + gx;
    if (heights[middle] === 0) {
      continue;
    }
    const facet = facets[middle];
    const upright = facet === Facet.North || facet === Facet.South;
    const n = Math.floor((upright ? gx : gy) / log);
    const reach = (gap.length * scale) / 2;
    const from = Math.floor(n * log);
    const to = Math.ceil((n + 1) * log);
    const near = Math.ceil(reach + tooth + 2);
    for (let a = from; a < to; a++) {
      for (let b = (upright ? gy : gx) - near; b <= (upright ? gy : gx) + near; b++) {
        const x = upright ? a : b;
        const y = upright ? b : a;
        if (x < 0 || y < 0 || x >= width || y >= height) {
          continue;
        }
        const i = y * width + x;
        const t = a / log - n;
        if (t < 0 || t >= 1 || facets[i] !== facet) {
          continue;
        }
        // A zigzag across the log: two teeth.
        const jag = (Math.abs(((t * 4) % 2) - 1) - 0.5) * 2 * tooth;
        if (Math.abs(rise[i] - rise[middle]) <= reach + jag) {
          distance[i] = 0;
        }
      }
    }
  }
  chessboard(distance, width, height, () => far);
  return distance;
}

/**
 * For a ruined roof: each pixel's chessboard distance to the nearest hole, 0 in a hole. The holes are drawn as for a
 * generated house (see {@link roofHoles}), and kept only where they lie well within the roof.
 */
function holeDistances(
  design: BuildingDesign,
  heights: Int32Array,
  width: number,
  height: number,
  pxPerHalf: number,
  seed: number,
): Int32Array {
  const scale = (pxPerHalf * 2) / PX_PER_SQUARE;
  const eave = PX_PER_SQUARE * 0.15;
  // The holes are made at the full size of the picture, then scaled to this one.
  const polygons = roofHoles(width / scale, height / scale, eave, seed + 101)
    .map((hole) => hole.map((p) => ({ x: p.x * scale, y: p.y * scale })))
    .filter((hole) =>
      hole.every((p) => {
        const x = Math.min(width - 1, Math.max(0, Math.round(p.x)));
        const y = Math.min(height - 1, Math.max(0, Math.round(p.y)));
        return heights[y * width + x] > eave * scale;
      }),
    );
  const far = width + height;
  const distance = new Int32Array(width * height).fill(far);
  // Each hole filled row by row: between the crossings of its edges, in pairs.
  for (const hole of polygons) {
    for (let y = 0; y < height; y++) {
      const crossings: number[] = [];
      for (let i = 0; i < hole.length; i++) {
        const a = hole[i];
        const b = hole[(i + 1) % hole.length];
        if (a.y <= y + 0.5 !== b.y <= y + 0.5) {
          crossings.push(a.x + ((y + 0.5 - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
      }
      crossings.sort((p, q) => p - q);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        const from = Math.max(0, Math.ceil(crossings[k] - 0.5));
        const to = Math.min(width - 1, Math.floor(crossings[k + 1] - 0.5));
        for (let x = from; x <= to; x++) {
          distance[y * width + x] = 0;
        }
      }
    }
  }
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? far : distance[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      distance[i] = Math.min(
        distance[i],
        at(x - 1, y) + 1,
        at(x - 1, y - 1) + 1,
        at(x, y - 1) + 1,
        at(x + 1, y - 1) + 1,
      );
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      distance[i] = Math.min(
        distance[i],
        at(x + 1, y) + 1,
        at(x + 1, y + 1) + 1,
        at(x, y + 1) + 1,
        at(x - 1, y + 1) + 1,
      );
    }
  }
  return distance;
}

/**
 * Draws the designed building's roof over its whole footprint, casting its shadow, with a chimney stack over each
 * hearth and, if asked, smoke drifting from it. Where there is no offscreen canvas (tests), only the
 * chimneys and smoke are drawn.
 */
export function drawDesignedRoof(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: RoofLook,
  smoke: boolean,
): void {
  const { columns, rows } = footprint(design);
  const width = columns * (PX_PER_SQUARE / 2);
  const height = rows * (PX_PER_SQUARE / 2);
  const layer =
    typeof OffscreenCanvas === 'undefined'
      ? null
      : new OffscreenCanvas(width, height).getContext('2d');
  // Made only where there is something to draw it on: a large roof's pixels take a while.
  if (layer) {
    const picture = roofPicture(design, look);
    const image = layer.createImageData(width, height);
    image.data.set(picture.data);
    layer.putImageData(image, 0, 0);
    withCastShadow(ctx, PX_PER_SQUARE * 0.12, () => ctx.drawImage(layer.canvas, 0, 0));
  }
  if (look.roofKind === 'sod' && look.condition !== 'kept') {
    // One or two small bushes rooted in an old sod roof, well within it and clear of its gaps.
    const cells = deepCells(design);
    const gaps = look.condition === 'ruined' ? logGapsOf(design, look.seed) : [];
    const grow = random(look.seed + 171);
    for (
      let i = 0, n = wholeBetween(grow, 1, 2), tries = 0;
      cells.length && i < n && tries < 12;
      tries++
    ) {
      const [c, r] = cells[Math.floor(grow() * cells.length)];
      const x = (c + 0.5) * (PX_PER_SQUARE / 2);
      const y = (r + 0.5) * (PX_PER_SQUARE / 2);
      if (gaps.some((g) => Math.hypot(g.x - x, g.y - y) < PX_PER_SQUARE)) {
        continue;
      }
      roofBush(ctx, x, y, PX_PER_SQUARE * between(grow, 0.26, 0.4), look.seed + 173 + i, look.snow);
      i++;
    }
  }
  const rand = random(look.seed + 53);
  const ink = Math.max(1.5, PX_PER_SQUARE * 0.02);
  const s = PX_PER_SQUARE * 0.4;
  const places = chimneyPlaces(design);
  for (const c of places) {
    withCastShadow(ctx, s * 0.35, () => {
      ctx.beginPath();
      ctx.rect(c.x - s / 2, c.y - s / 2, s, s);
      ctx.fillStyle = shade(look.walls.chimney, (rand() - 0.5) * 0.1);
      ctx.fill();
    });
    ctx.beginPath();
    ctx.rect(c.x - s / 2, c.y - s / 2, s, s);
    ctx.strokeStyle = softInk(shade(look.walls.chimney, -0.65), 0.55);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(c.x - s * 0.22, c.y - s * 0.22, s * 0.44, s * 0.44);
    ctx.fillStyle = look.condition === 'ruined' ? '#3a3632' : '#1a1512';
    ctx.fill();
    if (look.snow) {
      ctx.beginPath();
      ctx.rect(c.x - s / 2, c.y - s / 2, s, s * 0.22);
      ctx.fillStyle = rgba('#f4f8fb', 0.9);
      ctx.fill();
    }
  }
  if (!smoke || look.condition === 'ruined') {
    return;
  }
  for (const c of places) {
    for (let k = 0; k < 4; k++) {
      const r = PX_PER_SQUARE * (0.12 + k * 0.05);
      const x = c.x + PX_PER_SQUARE * 0.22 * k;
      const y = c.y - PX_PER_SQUARE * 0.18 * k;
      // Only within the picture: a puff that would cross its edge is left out.
      if (x - r * 1.1 < 0 || y - r * 1.1 < 0 || x + r * 1.1 > width || y + r * 1.1 > height) {
        break;
      }
      traceLobed(ctx, cloud(x, y, r, wholeBetween(rand, 5, 7), 1, rand));
      ctx.fillStyle = rgba('#cfcbc4', 0.55 - k * 0.1);
      ctx.fill();
    }
  }
}
