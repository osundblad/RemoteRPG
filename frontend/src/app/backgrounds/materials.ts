import { clamp01, smoothstep } from '../objects/math';
import {
  addPerlinSlope,
  cellsIn,
  cellular,
  fbm,
  perlin,
  Slope,
  unitHash,
  warp,
  wrapped,
} from '../objects/noise';

/**
 * The materials a map background can be made of. Each one gives the color of any board pixel from its position and a
 * seed alone, so a background of any size is one continuous picture: no tiles, no seams and nothing that repeats.
 * Positions are board pixels, 70 to a square, so stones, bricks and planks keep their size on every map. Floors use the
 * same materials as tiles that repeat seamlessly, each material at a period of {@link TILE} pixels.
 */

/** A color as red, green and blue from 0 to 255; materials write into one to avoid allocating per pixel. */
export type Rgb = [number, number, number];

/** What kind of ground a material is; the background dialog groups the materials by it. */
export type MaterialGroup = 'ground' | 'floor' | 'liquid';

/** One material: its name and the color it has at each board pixel. */
export interface Material {
  readonly id: string;
  readonly label: string;
  readonly group: MaterialGroup;
  /**
   * Writes the color at board pixel (x, y) into {@code out}; the same position and seed always give the same color. With
   * a {@code period} ({@link TILE}) it repeats after that far both ways; 0 never repeats.
   */
  pixel(x: number, y: number, seed: number, out: Rgb, period?: number): void;
  /**
   * The part of the tile the material's swatch shows, for one whose corner does not tell what it is: from where, and
   * how many squares across. Without one it is the tile's corner.
   */
  readonly swatch?: { readonly x: number; readonly y: number; readonly squares: number };
  /**
   * Which version of the material's floor tile this is, 1 unless it says: one more when its look changes, so that
   * floors laid with the earlier one keep their picture.
   */
  readonly tileVersion?: number;
}

/** Board pixels per square, as on the board. */
export const SQUARE = 70;

/**
 * After how many pixels a floor's tile repeats: 16 squares, so that nothing stands out for coming back. Bricks, planks
 * and their rows fit in it a whole number of times, as they must.
 */
export const TILE = 16 * SQUARE;

/** A #rrggbb color as numbers. */
export function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The color {@code t} (0 to 1) of the way along evenly spaced color stops. */
function ramp(stops: readonly Rgb[], t: number, out: Rgb): void {
  const scaled = clamp01(t) * (stops.length - 1);
  const i = Math.min(Math.floor(scaled), stops.length - 2);
  const f = scaled - i;
  const a = stops[i];
  const b = stops[i + 1];
  out[0] = a[0] + (b[0] - a[0]) * f;
  out[1] = a[1] + (b[1] - a[1]) * f;
  out[2] = a[2] + (b[2] - a[2]) * f;
}

/** Mixes {@code color} into {@code out} by {@code t} (0 keeps out, 1 is the color). */
function blend(out: Rgb, color: Rgb, t: number): void {
  out[0] += (color[0] - out[0]) * t;
  out[1] += (color[1] - out[1]) * t;
  out[2] += (color[2] - out[2]) * t;
}

/** Makes {@code out} lighter (positive) or darker (negative) by a fraction of itself. */
function brighten(out: Rgb, amount: number): void {
  const f = 1 + amount;
  out[0] *= f;
  out[1] *= f;
  out[2] *= f;
}

/** Which speck of about {@code size} pixels a position is in, counted within the period if there is one. */
function speck(x: number, size: number, period: number): number {
  if (!period) {
    return Math.floor(x / size);
  }
  const count = cellsIn(period, size);
  return wrapped(Math.floor((x * count) / period), count);
}

/** Fine grain: a random brightness per {@code size}-pixel speck, from -1 to 1. */
function grain(x: number, y: number, size: number, seed: number, period: number): number {
  return unitHash(speck(x, size, period), speck(y, size, period), seed) * 2 - 1;
}

/** Settings of a natural ground: color stops from low to high noise and how its texture looks. */
interface GroundLook {
  /** Colors along the noise, from its low to its high values. */
  colors: readonly string[];
  /** Wavelength of the color variation, in pixels. */
  scale: number;
  /** How strongly the noise spreads over the colors. */
  contrast: number;
  /** Strength of the per-speck grain. */
  grain: number;
  /** Size of a grain speck, in pixels. */
  grainSize: number;
  /** Strength of the fine mottling on top of the large variation. */
  detail: number;
}

/** A natural ground: warped fractal noise over a color ramp, with mottling and grain. */
function ground(
  id: string,
  label: string,
  look: GroundLook,
  extra?: (x: number, y: number, seed: number, out: Rgb, period: number) => void,
): Material {
  const stops = look.colors.map(rgb);
  return {
    id,
    label,
    group: 'ground',
    pixel(x, y, seed, out, period = 0) {
      const p = warp(x, y, look.scale * 1.5, look.scale * 0.3, seed, period);
      const n = fbm(p.x, p.y, look.scale, seed, 5, period);
      ramp(stops, 0.5 + n * look.contrast, out);
      brighten(
        out,
        perlin(x, y, look.scale / 6, seed + 17, period) * look.detail +
          grain(x, y, look.grainSize, seed + 23, period) * look.grain,
      );
      extra?.(x, y, seed, out, period);
    },
  };
}

const GRASS_BLADE = rgb('#9fbf4a');
const SAND_SHADOW = rgb('#a88a55');
/** How many ripples of sand there are in a {@link TILE} either way: nearly as many as without a period. */
const TILE_RIPPLES = { x: 28, y: 80 };
const MUD_WATER = rgb('#4a4030');
const MUD_SHINE = rgb('#8a8070');
const SNOW_SHADOW = rgb('#a9bfd8');
const PEBBLES = ['#7d7a72', '#9a958a', '#6b6a66', '#a89a84', '#857e70'].map(rgb);
const GRAVEL_GAP = rgb('#3e3a33');
const ROCK_CRACK = rgb('#3a3936');

/** Grass: green mottling with light blade tips scattered through it. */
const GRASS = ground(
  'grass',
  'Grass',
  {
    colors: ['#3f5a22', '#4f6e2a', '#5f7f30', '#7a8f3c'],
    scale: 220,
    contrast: 1.1,
    grain: 0.12,
    grainSize: 2,
    detail: 0.12,
  },
  (x, y, seed, out, period) => {
    const blades = unitHash(speck(x, 2, period), speck(y, 3, period), seed + 41);
    if (blades > 0.93) {
      blend(out, GRASS_BLADE, (blades - 0.93) * 6);
    }
  },
);

/** Dirt: brown earth with small dark clods. */
const DIRT = ground('dirt', 'Dirt', {
  colors: ['#5a4330', '#6e5238', '#7f6244', '#8e7253'],
  scale: 180,
  contrast: 1.2,
  grain: 0.1,
  grainSize: 2,
  detail: 0.15,
});

/** Sand: pale and soft, with wind ripples. */
const SAND = ground(
  'sand',
  'Sand',
  {
    colors: ['#c9a96e', '#d8bb80', '#e3c993', '#ecd7a6'],
    scale: 260,
    contrast: 0.9,
    grain: 0.05,
    grainSize: 1,
    detail: 0.05,
  },
  (x, y, seed, out, period) => {
    const bend = perlin(x, y, 160, seed + 51, period) * 40;
    const ripple = Math.sin(
      period
        ? (2 * Math.PI * (TILE_RIPPLES.x * x + TILE_RIPPLES.y * y)) / period + bend * 0.45
        : (x * 0.35 + y + bend) * 0.45,
    );
    blend(out, SAND_SHADOW, smoothstep(0.6, 1, ripple) * 0.25);
  },
);

/** Mud: dark wet earth with shiny puddles. */
const MUD = ground(
  'mud',
  'Mud',
  {
    colors: ['#3d3122', '#4c3c29', '#5b4931', '#66543a'],
    scale: 160,
    contrast: 1.3,
    grain: 0.08,
    grainSize: 2,
    detail: 0.18,
  },
  (x, y, seed, out, period) => {
    const wet = fbm(x, y, 120, seed + 61, 3, period);
    const puddle = smoothstep(0.2, 0.28, wet);
    if (puddle > 0) {
      blend(out, MUD_WATER, puddle * 0.7);
      blend(out, MUD_SHINE, smoothstep(0.5, 1, perlin(x, y, 18, seed + 63, period)) * puddle * 0.3);
    }
  },
);

/** Snow: white with soft blue shadows and a little sparkle. */
const SNOW = ground(
  'snow',
  'Snow',
  {
    colors: ['#dfe7f0', '#eaf0f6', '#f4f7fa', '#fbfcfd'],
    scale: 240,
    contrast: 1,
    grain: 0.02,
    grainSize: 1,
    detail: 0.03,
  },
  (x, y, seed, out, period) => {
    const drift = fbm(x + 37, y, 140, seed + 71, 3, period);
    blend(out, SNOW_SHADOW, smoothstep(0.1, 0.45, drift) * 0.35);
    if (unitHash(speck(x, 1, period), speck(y, 1, period), seed + 73) > 0.997) {
      brighten(out, 0.08);
    }
  },
);

/** Gravel: small stones of mixed colors, packed tight with dark gaps. */
const GRAVEL: Material = {
  id: 'gravel',
  label: 'Gravel',
  group: 'ground',
  pixel(x, y, seed, out, period = 0) {
    const p = warp(x, y, 14, 3, seed, period);
    const c = cellular(p.x, p.y, 8, seed + 81, 1, period);
    const tone = unitHash(c.cellX, c.cellY, seed + 83);
    const stone = PEBBLES[Math.floor(tone * PEBBLES.length)];
    out[0] = stone[0];
    out[1] = stone[1];
    out[2] = stone[2];
    // Lit from the top left: a pebble is lighter on the side towards the light, darker away from it.
    const lit = (0.45 - c.f1) * 0.9 + perlin(x, y, 150, seed + 85, period) * 0.12;
    brighten(out, lit + grain(x, y, 1, seed + 87, period) * 0.05);
    blend(out, GRAVEL_GAP, (1 - smoothstep(0.02, 0.12, c.f2 - c.f1)) * 0.8);
  },
};

/** Rock: bare gray stone with dark cracks. */
const ROCK = ground(
  'rock',
  'Rock',
  {
    colors: ['#5f5e5a', '#76746e', '#8b8982', '#a19e96'],
    scale: 200,
    contrast: 1.3,
    grain: 0.06,
    grainSize: 1,
    detail: 0.2,
  },
  (x, y, seed, out, period) => {
    // Cracks follow the borders of large warped cells, broken up where a second noise is low.
    const p = warp(x, y, 60, 25, seed + 91, period);
    const c = cellular(p.x, p.y, 160, seed + 93, 0.9, period);
    const crack = 1 - smoothstep(0.003, 0.012, c.f2 - c.f1);
    const broken = smoothstep(-0.1, 0.2, perlin(x, y, 110, seed + 95, period));
    blend(out, ROCK_CRACK, crack * broken * 0.8);
  },
);

/** Settings of a cave's floor, drawn as in a cartoon: flat colors and ink. */
interface CaveLook {
  /** The color of each level of the floor, from the lowest to the highest. */
  levels: readonly string[];
  /** What cracks, outlines and shadows are drawn with, and the edges that catch the light. */
  ink: string;
  light: string;
  swatch: { x: number; y: number; squares: number };
}

/** About how large the squares are that hold one pebble each, or none, in pixels. */
const PEBBLE_CELL = 36;

/** Where a cave floor's pixel is from the pebble nearby. */
interface Pebble {
  /** How far inside the pebble's edge, and inside its shadow's, in pixels; negative outside. */
  inside: number;
  shadow: number;
  /** How far toward the light from the pebble's middle: from -1 to 1 at its edges. */
  toLight: number;
}

/** How far inside a pebble of about the radius {@code r} a point is, from its middle; {@code turn} gives its shape. */
function insidePebble(dx: number, dy: number, r: number, turn: number): number {
  const angle = Math.atan2(dy, dx);
  const bumps = 0.13 * Math.cos(2 * angle + turn) + 0.06 * Math.cos(3 * angle + turn * 5);
  return r * (1 + bumps) - Math.hypot(dx, dy);
}

/** The pebble of the point's square; null where there is none. It and its shadow keep within the square. */
function cavePebble(x: number, y: number, seed: number, period: number): Pebble | null {
  const size = period ? period / cellsIn(period, PEBBLE_CELL) : PEBBLE_CELL;
  const column = speck(x, size, period);
  const row = speck(y, size, period);
  // In drifts, with few between them.
  const drift = perlin((column + 0.5) * size, (row + 0.5) * size, 170, seed + 161, period);
  if (unitHash(column, row, seed + 162) >= 0.05 + 0.4 * smoothstep(0, 0.35, drift)) {
    return null;
  }
  const big = unitHash(column, row, seed + 163);
  const r = 3 + 5.5 * big * big;
  const room = size / 2 - r * 1.2 - 3.5;
  const dx = x - (Math.floor(x / size) + 0.5) * size;
  const dy = y - (Math.floor(y / size) + 0.5) * size;
  const px = dx - (unitHash(column, row, seed + 164) * 2 - 1) * room;
  const py = dy - (unitHash(column, row, seed + 165) * 2 - 1) * room;
  const turn = unitHash(column, row, seed + 166) * 2 * Math.PI;
  return {
    inside: insidePebble(px, py, r, turn),
    shadow: insidePebble(px - 2, py - 2.4, r, turn),
    toLight: (-px * 0.67 - py * 0.74) / r,
  };
}

/**
 * How far a point is from the edge of a crack, in pixels, and how much the crack's edge there catches the light (0 to
 * 1); null where none is near.
 */
function caveCrack(
  x: number,
  y: number,
  seed: number,
  period: number,
): { distance: number; lit: number } | null {
  // They come and go, along the borders of large cells, and thin out toward their ends.
  const there = smoothstep(0.02, 0.35, perlin(x, y, 150, seed + 181, period));
  if (there <= 0) {
    return null;
  }
  const between = (px: number, py: number) => {
    const p = warp(px, py, 48, 15, seed + 182, period);
    const q = warp(p.x, p.y, 15, 3.5, seed + 183, period);
    const c = cellular(q.x, q.y, 210, seed + 184, 0.95, period);
    return c.f2 - c.f1;
  };
  const here = between(x, y);
  if (here > 0.12) {
    return null;
  }
  // How fast it grows tells how far the border is, so that a crack is as wide at any angle of its cells.
  const dx = between(x + 1, y) - here;
  const dy = between(x, y + 1) - here;
  return {
    distance: here / Math.max(Math.hypot(dx, dy), 0.004) - there * 2.1,
    // The far edge from the light does, and not where the crack is too thin to have one.
    lit: dx + dy > 0 ? smoothstep(0.35, 0.8, there) : 0,
  };
}

/** How much of a pixel is on the near side of an edge {@code distance} pixels away, negative past it: a soft edge. */
function covered(distance: number): number {
  return clamp01(0.5 - distance);
}

/**
 * The floor of a cave, drawn as in a cartoon: a few levels in flat colors, with a thin line under each ledge, and
 * cracks and pebbles in ink, lit from the top left. The ledges' lines are fainter than the cracks', so that nobody
 * takes them for walls. Everything lies by position and seed alone, the same whatever the look: so a dark part with a
 * soft edge, laid on a lighter cave floor, goes over into it with no crack broken off.
 */
function caveFloor(id: string, label: string, look: CaveLook): Material {
  const levels = look.levels.map(rgb);
  const ink = rgb(look.ink);
  const light = rgb(look.light);
  const top = levels.length - 1;
  return {
    id,
    label,
    group: 'ground',
    tileVersion: 2,
    swatch: look.swatch,
    pixel(x, y, seed, out, period = 0) {
      // The height, at a point moved by noise, and how it slopes there. The fine part of the move chips the ledges;
      // in the height itself it would leave small patches by them.
      const moveX: Slope = { value: 0, dx: 0, dy: 0 };
      const moveY: Slope = { value: 0, dx: 0, dy: 0 };
      addPerlinSlope(x, y, 130, seed + 151, period, 30, moveX);
      addPerlinSlope(x, y, 130, seed + 152, period, 30, moveY);
      addPerlinSlope(x, y, 34, seed + 153, period, 8, moveX);
      addPerlinSlope(x, y, 34, seed + 154, period, 8, moveY);
      const height: Slope = { value: 0, dx: 0, dy: 0 };
      addPerlinSlope(x + moveX.value, y + moveY.value, 290, seed + 155, period, 2.1, height);
      addPerlinSlope(x + moveX.value, y + moveY.value, 120, seed + 156, period, 0.5, height);
      const riseX = height.dx * (1 + moveX.dx) + height.dy * moveY.dx;
      const riseY = height.dx * moveX.dy + height.dy * (1 + moveY.dy);
      const steep = Math.hypot(riseX, riseY) + 1e-6;

      // The level, and how many pixels away the ledges down from it and up from it are.
      const at = height.value + levels.length / 2;
      const level = Math.max(0, Math.min(top, Math.floor(at)));
      const down = level > 0 ? (at - level) / steep : Infinity;
      const up = level < top ? (level + 1 - at) / steep : Infinity;
      const color = levels[level];
      out[0] = color[0];
      out[1] = color[1];
      out[2] = color[2];
      if (up < 0.5) {
        blend(out, levels[level + 1], covered(up));
      } else if (down < 0.5) {
        blend(out, levels[level - 1], covered(down));
      }
      // Worn patches, a shade lighter.
      blend(out, light, smoothstep(0.16, 0.2, fbm(x, y, 60, seed + 191, 2, period)) * 0.08);
      // The ledge's upper edge catches the light where it faces it, and it throws a shadow where it does not.
      const shaded = (-riseX * 0.67 - riseY * 0.74) / steep;
      blend(out, light, covered(down - 2.5) * 0.35 * clamp01(0.3 - shaded));
      blend(out, ink, (1 - smoothstep(1, 8, up)) * 0.16 * clamp01(0.3 + shaded));
      blend(out, ink, covered(up - 1) * 0.4);

      const crack = caveCrack(x, y, seed, period);
      if (crack) {
        blend(out, light, covered(crack.distance - 1.6) * 0.4 * crack.lit);
        blend(out, ink, covered(crack.distance) * 0.85);
      }

      const pebble = cavePebble(x, y, seed, period);
      if (pebble) {
        blend(out, ink, covered(-pebble.shadow) * 0.35);
        const stone: Rgb = [...levels[top]];
        blend(stone, light, smoothstep(0.25, 0.4, pebble.toLight) * 0.55);
        blend(stone, ink, smoothstep(0.25, 0.4, -pebble.toLight) * 0.25);
        blend(stone, ink, covered(pebble.inside - 1.4) * 0.8);
        blend(out, stone, covered(-pebble.inside));
      }
    },
  };
}

/** Cave floor: worn gray limestone. */
const CAVE_FLOOR = caveFloor('cave-floor', 'Cave floor', {
  levels: ['#6c6961', '#79766d', '#868379', '#939085'],
  ink: '#35322e',
  light: '#b9b5a8',
  swatch: { x: 330, y: 235, squares: 2 },
});

/** Dark cave floor: the same in a dark, neutral gray; not so dark that the grid is lost on it. */
const DARK_CAVE_FLOOR = caveFloor('dark-cave-floor', 'Dark cave floor', {
  levels: ['#424244', '#4c4c4e', '#575759', '#626264'],
  ink: '#1d1d1f',
  light: '#868689',
  swatch: { x: 330, y: 235, squares: 2 },
});

/** Settings of a floor of laid stones: the stone colors, mortar, and how big and how irregular the stones are. */
interface StoneLook {
  colors: readonly string[];
  mortar: string;
  /** Size of a stone, in pixels. */
  size: number;
  /** 0 for a square grid of stones, 1 for fully irregular ones. */
  jitter: number;
  /** Width of the mortar between stones, in cells. */
  joint: number;
  /** How much brighter the middle of a stone is than its rim (rounded cobbles). */
  dome: number;
}

/** A floor of laid stones: one color per stone, worn texture, and mortar where two stones meet. */
function stones(id: string, label: string, look: StoneLook): Material {
  const palette = look.colors.map(rgb);
  const mortar = rgb(look.mortar);
  return {
    id,
    label,
    group: 'floor',
    pixel(x, y, seed, out, period = 0) {
      const p = warp(x, y, look.size * 0.8, look.size * 0.08, seed, period);
      const c = cellular(p.x, p.y, look.size, seed + 101, look.jitter, period);
      const stone = palette[Math.floor(unitHash(c.cellX, c.cellY, seed + 103) * palette.length)];
      out[0] = stone[0];
      out[1] = stone[1];
      out[2] = stone[2];
      const shade = (unitHash(c.cellX, c.cellY, seed + 105) - 0.5) * 0.2;
      brighten(
        out,
        shade +
          (0.4 - c.f1) * look.dome +
          fbm(x, y, look.size * 0.6, seed + 107, 3, period) * 0.12 +
          grain(x, y, 1, seed + 109, period) * 0.04,
      );
      const edge = c.f2 - c.f1;
      brighten(out, -(1 - smoothstep(look.joint, look.joint * 3, edge)) * 0.25);
      blend(out, mortar, 1 - smoothstep(look.joint * 0.5, look.joint, edge));
    },
  };
}

/** Flagstones: large, irregular slabs. */
const FLAGSTONES = stones('flagstones', 'Flagstones', {
  colors: ['#8a8a86', '#7c7b76', '#94918a', '#6f6e6a'],
  mortar: '#3b3a37',
  size: 48,
  jitter: 0.75,
  joint: 0.035,
  dome: 0.1,
});

/** Cobblestones: small, rounded stones. */
const COBBLESTONES = stones('cobblestones', 'Cobblestones', {
  colors: ['#77736b', '#857f74', '#6a675f', '#8f8a7f', '#7b6f62'],
  mortar: '#35322c',
  size: 17,
  jitter: 0.6,
  joint: 0.07,
  dome: 0.5,
});

/** Settings of a floor laid in courses: rows of bricks or planks of set sizes. */
interface CourseLook {
  colors: readonly string[];
  gap: string;
  /** Height of a course, in pixels. */
  height: number;
  /** Shortest and longest piece, in pixels; equal for bricks. */
  minLength: number;
  maxLength: number;
  /** Width of the gap between pieces, in pixels. */
  joint: number;
  /** Whether the pieces show wood grain. */
  wood: boolean;
}

/** Where a piece of a course starts and ends along x, and which piece it is (within the period, if there is one). */
function pieceAt(
  x: number,
  row: number,
  look: CourseLook,
  seed: number,
  period: number,
): { start: number; end: number; index: number } {
  const pieces = period / look.maxLength;
  const within = (index: number) => (period ? wrapped(index, pieces) : index);
  if (look.minLength === look.maxLength) {
    const offset = (row & 1) * look.minLength * 0.5;
    const index = Math.floor((x + offset) / look.minLength);
    const start = index * look.minLength - offset;
    return { start, end: start + look.minLength, index: within(index) };
  }
  // Pieces of varying lengths: each block of maxLength holds one joint at a random place in it.
  const block = Math.floor(x / look.maxLength);
  const jointAt = (b: number) =>
    b * look.maxLength + unitHash(within(b), row, seed) * (look.maxLength - look.minLength);
  let index = block;
  let start = jointAt(block);
  if (x < start) {
    index = block - 1;
    start = jointAt(block - 1);
  }
  return { start, end: jointAt(index + 1), index: within(index) };
}

/** A floor of courses: bricks or planks in rows, one color per piece, with dark gaps between. */
function courses(id: string, label: string, look: CourseLook): Material {
  const palette = look.colors.map(rgb);
  const gap = rgb(look.gap);
  return {
    id,
    label,
    group: 'floor',
    pixel(x, y, seed, out, period = 0) {
      const course = Math.floor(y / look.height);
      const top = y - course * look.height;
      const row = period ? wrapped(course, period / look.height) : course;
      const piece = pieceAt(x, row, look, seed + 111, period);
      const tone = unitHash(piece.index, row, seed + 113);
      const color = palette[Math.floor(tone * palette.length)];
      out[0] = color[0];
      out[1] = color[1];
      out[2] = color[2];
      if (look.wood) {
        // Within a period each row has a grain of its own, as the grain alone would come back every four squares.
        const along = x + piece.index * 97 + (period ? unitHash(row, 0, seed + 127) * period : 0);
        const level = row * look.height + top;
        const across = level + perlin(along, row * 31, 60, seed + 115, period) * 4;
        const ring = Math.sin(across * 1.3 + perlin(along, across, 25, seed + 117, period) * 3);
        brighten(out, ring * 0.06 + perlin(along, level * 4, 40, seed + 119, period) * 0.08);
      } else {
        brighten(
          out,
          fbm(x, y, 14, seed + 121, 2, period) * 0.1 + grain(x, y, 1, seed + 123, period) * 0.05,
        );
      }
      brighten(out, (unitHash(piece.index, row, seed + 125) - 0.5) * 0.12);
      const edge = Math.min(x - piece.start, piece.end - x, top, look.height - top);
      brighten(out, -(1 - smoothstep(look.joint, look.joint * 3, edge)) * 0.2);
      blend(out, gap, 1 - smoothstep(look.joint * 0.5, look.joint, edge));
    },
  };
}

/**
 * Squared flagstones: stones cut square, of a light gray, laid in courses of varying lengths, as the building
 * designer's stone floors are drawn: courses of 0.4 square, stones of 0.7 to 1.6 of that.
 */
const SQUARED_FLAGSTONES = courses('squared-flagstones', 'Squared flagstones', {
  colors: ['#988f80', '#a49c8c', '#b3ab9b', '#bab3a4', '#aaa292'],
  gap: '#6e695f',
  height: SQUARE * 0.4,
  minLength: 20,
  maxLength: 32,
  joint: 1.2,
  wood: false,
});

/** Brick: red bricks in running bond, four courses to a square. */
const BRICK = courses('brick', 'Brick', {
  colors: ['#8a3f2c', '#9a4a33', '#7c3826', '#a3563b', '#874530'],
  gap: '#6b625a',
  height: SQUARE / 4,
  minLength: SQUARE / 2,
  maxLength: SQUARE / 2,
  joint: 1.5,
  wood: false,
});

/** Wooden planks: four boards to a square, of different lengths. */
const PLANKS = courses('planks', 'Wooden planks', {
  colors: ['#8a6038', '#7a532f', '#94693f', '#6f4a2a', '#9c7045'],
  gap: '#2e2013',
  height: SQUARE / 4,
  minLength: SQUARE * 1.5,
  maxLength: SQUARE * 4,
  joint: 1,
  wood: true,
});

/** Settings of a liquid: its colors and how it glows or glitters. */
interface LiquidLook {
  colors: readonly string[];
  /** The color of the bright lines (light on water, glowing cracks in lava). */
  glint: string;
  /** Wavelength of the color variation, in pixels. */
  scale: number;
  /** Wavelength of the bright lines, in pixels. */
  lines: number;
  /** How strong and how thin the bright lines are. */
  strength: number;
  sharpness: number;
}

/** A liquid: slow color swirls with a net of bright ridged lines. */
function liquid(id: string, label: string, look: LiquidLook): Material {
  const stops = look.colors.map(rgb);
  const glint = rgb(look.glint);
  return {
    id,
    label,
    group: 'liquid',
    pixel(x, y, seed, out, period = 0) {
      const p = warp(x, y, look.scale, look.scale * 0.4, seed, period);
      ramp(stops, 0.5 + fbm(p.x, p.y, look.scale, seed + 131, 4, period) * 1.1, out);
      const q = warp(x, y, look.lines * 1.5, look.lines * 0.5, seed + 133, period);
      const ridge = 1 - Math.abs(perlin(q.x, q.y, look.lines, seed + 135, period));
      const strength =
        look.strength * (0.5 + 0.5 * perlin(x, y, look.scale * 0.7, seed + 137, period));
      blend(out, glint, clamp01(ridge ** look.sharpness * strength));
    },
  };
}

const SHALLOW_WATER = liquid('shallow-water', 'Shallow water', {
  colors: ['#2f6f78', '#3b8088', '#4a9196', '#5aa2a2'],
  glint: '#bfe6e2',
  scale: 220,
  lines: 40,
  strength: 0.5,
  sharpness: 10,
});

const DEEP_WATER = liquid('deep-water', 'Deep water', {
  colors: ['#0f2a45', '#163655', '#1d4264', '#245072'],
  glint: '#6f9cc0',
  scale: 260,
  lines: 70,
  strength: 0.35,
  sharpness: 14,
});

const LAVA = liquid('lava', 'Lava', {
  colors: ['#1c0b06', '#2e120a', '#3f1a0c', '#5a240e'],
  glint: '#ffb238',
  scale: 180,
  lines: 55,
  strength: 1.4,
  sharpness: 8,
});

const ICE_CRACK = rgb('#f4fbff');
const ICE_DEPTH = rgb('#5d8fb0');
const ICE_STOPS = ['#9cc3dc', '#add0e4', '#c0dcec', '#d4e8f3'].map(rgb);

/** Ice: pale blue with deep patches and a net of white cracks. */
const ICE: Material = {
  id: 'ice',
  label: 'Ice',
  group: 'liquid',
  pixel(x, y, seed, out, period = 0) {
    const p = warp(x, y, 200, 70, seed, period);
    ramp(ICE_STOPS, 0.5 + fbm(p.x, p.y, 240, seed + 141, 4, period) * 1.1, out);
    blend(out, ICE_DEPTH, smoothstep(0.15, 0.5, fbm(x, y, 300, seed + 143, 3, period)) * 0.5);
    const q = warp(x, y, 30, 6, seed + 145, period);
    const c = cellular(q.x, q.y, 90, seed + 147, 0.9, period);
    blend(out, ICE_CRACK, (1 - smoothstep(0.004, 0.02, c.f2 - c.f1)) * 0.8);
    brighten(out, perlin(x, y, 12, seed + 149, period) * 0.03);
  },
};

/** Every material, grouped as the dialog shows them. */
export const MATERIALS: readonly Material[] = [
  GRASS,
  DIRT,
  SAND,
  MUD,
  SNOW,
  GRAVEL,
  ROCK,
  CAVE_FLOOR,
  DARK_CAVE_FLOOR,
  FLAGSTONES,
  SQUARED_FLAGSTONES,
  COBBLESTONES,
  BRICK,
  PLANKS,
  SHALLOW_WATER,
  DEEP_WATER,
  LAVA,
  ICE,
];

/** The groups in the order the dialog shows them, with their headings. */
export const MATERIAL_GROUPS: readonly { group: MaterialGroup; label: string }[] = [
  { group: 'ground', label: 'Ground' },
  { group: 'floor', label: 'Floors' },
  { group: 'liquid', label: 'Liquids' },
];

/** The material with the given id; grass when there is none. */
export function materialById(id: string): Material {
  return MATERIALS.find((m) => m.id === id) ?? GRASS;
}
