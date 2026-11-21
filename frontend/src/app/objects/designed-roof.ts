import { bounds, BuildingDesign, HALVES } from './building-design';
import { random, wholeBetween } from './noise';
import { rgba, shade } from './object-generator';
import { withCastShadow, softInk } from './realism';
import { cloud, traceLobed } from './shapes';
import { roofHoles } from './buildings';
import { chimneyPlaces, DesignLook } from './designed-building';
import { PX_PER_SQUARE } from './object-generator';

/**
 * The roof of a designed building: hipped, so it follows any footprint. Every part of it slopes down to the nearest
 * outer wall at the same pitch, so its height at a point is the distance to the outside, measured as the larger of
 * the distances across and down (a chessboard distance). On a rectangle that gives a ridge along the middle and hips
 * at the ends; at an inside corner (an L, a T) a valley along the diagonal; round a courtyard a ring.
 */

/** Which way a part of the roof slopes down: towards the top of the picture, the right, the bottom or the left. */
export const Facet = { None: 0, North: 1, East: 2, South: 3, West: 4 } as const;
export type Facet = (typeof Facet)[keyof typeof Facet];

/** How the roof looks: the building's look, and the roof's own. */
export interface RoofLook extends DesignLook {
  roof: { color: string; ink: string };
  roofKind: string;
  snow: boolean;
}

/** A picture of the roof: RGBA pixels, row by row, see-through outside the building and in a ruin's holes. */
export interface RoofPicture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * The height of the roof at each pixel of the picture (the box round the footprint, {@code pxPerHalf} pixels a half
 * square): its chessboard distance to the outside, 1 next to an outer wall, 0 outside.
 */
export function roofHeights(
  design: BuildingDesign,
  pxPerHalf: number,
): { width: number; height: number; heights: Int32Array } {
  const box = bounds(design)!;
  const width = (box.right - box.left) * pxPerHalf;
  const height = (box.bottom - box.top) * pxPerHalf;
  const heights = new Int32Array(width * height);
  const far = width + height;
  for (let y = 0; y < height; y++) {
    const cy = box.top + Math.floor(y / pxPerHalf);
    for (let x = 0; x < width; x++) {
      const cx = box.left + Math.floor(x / pxPerHalf);
      heights[y * width + x] = design.cells[cy * HALVES + cx] === '.' ? 0 : far;
    }
  }
  // Beyond the picture is outside: a neighbour off it counts as 0.
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : heights[y * width + x];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (heights[i] !== 0) {
        heights[i] = Math.min(
          heights[i],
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
      if (heights[i] !== 0) {
        heights[i] = Math.min(
          heights[i],
          at(x + 1, y) + 1,
          at(x + 1, y + 1) + 1,
          at(x, y + 1) + 1,
          at(x - 1, y + 1) + 1,
        );
      }
    }
  }
  return { width, height, heights };
}

/**
 * Which way the roof slopes at each pixel: towards the lower of its neighbours above, right, below and left (above
 * and below first, so a hip runs along the diagonal between the two); None outside.
 */
export function roofFacets(heights: Int32Array, width: number, height: number): Uint8Array {
  const facets = new Uint8Array(width * height);
  const at = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height ? 0 : heights[y * width + x];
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
 * (thatch in streaks, the others in tiles of slightly different shades), dark along its ridges, hips and valleys and
 * at its eaves, under snow if it has some, and with holes where a ruined roof has fallen in.
 */
export function roofPicture(
  design: BuildingDesign,
  look: RoofLook,
  pxPerHalf = PX_PER_SQUARE / 2,
): RoofPicture {
  const { width, height, heights } = roofHeights(design, pxPerHalf);
  const facets = roofFacets(heights, width, height);
  const holes =
    look.condition === 'ruined'
      ? holeDistances(design, heights, width, height, pxPerHalf, look.seed)
      : null;
  const scale = (pxPerHalf * 2) / PX_PER_SQUARE;
  const courses = COURSES[look.roofKind] ?? COURSES['thatch'];
  const depth = Math.max(2, courses.depth * PX_PER_SQUARE * scale);
  const tile = courses.tile * PX_PER_SQUARE * scale;
  const [br, bg, bb] = rgb(look.roof.color);
  const [ir, ig, ib] = rgb(look.roof.ink);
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
      const course = Math.floor(h / depth);
      const along = facet === Facet.North || facet === Facet.South ? x : y;
      // How much lighter or darker, and how much of the ink, this pixel takes.
      let light = LIGHT[facet];
      let ink = 0;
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
      if (h % depth < 1) {
        ink = Math.max(ink, tile > 0 ? 0.5 : 0.3);
      }
      // Ridges, hips and valleys: where the slope turns.
      for (const [nx, ny] of [
        [x + 1, y],
        [x, y + 1],
      ]) {
        if (nx < width && ny < height) {
          const j = ny * width + nx;
          if (heights[j] > 0 && facets[j] !== facet) {
            ink = Math.max(ink, 0.65);
          }
        }
      }
      if (h <= 2) {
        ink = Math.max(ink, 0.45);
      }
      if (hole <= 4) {
        // Charred and broken round a hole.
        ink = Math.max(ink, 0.7);
      }
      let r = tone(br, light);
      let g = tone(bg, light);
      let b = tone(bb, light);
      if (look.snow) {
        const cover = facet === Facet.North || facet === Facet.West ? 0.82 : 0.62;
        r = r + (242 - r) * cover;
        g = g + (246 - g) * cover;
        b = b + (250 - b) * cover;
        ink *= 0.45;
      }
      const k = i * 4;
      data[k] = r + (ir - r) * ink;
      data[k + 1] = g + (ig - g) * ink;
      data[k + 2] = b + (ib - b) * ink;
      data[k + 3] = 255;
    }
  }
  return { width, height, data };
}

/** A colour channel lighter (amount > 0) or darker (amount < 0), by up to 1. */
function tone(channel: number, amount: number): number {
  return amount >= 0 ? channel + (255 - channel) * amount : channel * (1 + amount);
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
 * Draws the designed building's roof over its whole footprint, casting its shadow, with a chimney stack on each
 * chimney's outer wall and, if asked, smoke drifting from it. Where there is no offscreen canvas (tests), only the
 * chimneys and smoke are drawn.
 */
export function drawDesignedRoof(
  ctx: CanvasRenderingContext2D,
  design: BuildingDesign,
  look: RoofLook,
  smoke: boolean,
): void {
  const picture = roofPicture(design, look);
  const layer =
    typeof OffscreenCanvas === 'undefined'
      ? null
      : new OffscreenCanvas(picture.width, picture.height).getContext('2d');
  if (layer) {
    const image = layer.createImageData(picture.width, picture.height);
    image.data.set(picture.data);
    layer.putImageData(image, 0, 0);
    withCastShadow(ctx, PX_PER_SQUARE * 0.12, () => ctx.drawImage(layer.canvas, 0, 0));
  }
  const rand = random(look.seed + 53);
  const ink = Math.max(1.5, PX_PER_SQUARE * 0.02);
  const s = PX_PER_SQUARE * 0.4;
  const places = chimneyPlaces(design, look, PX_PER_SQUARE * 0.35);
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
      if (
        x - r * 1.1 < 0 ||
        y - r * 1.1 < 0 ||
        x + r * 1.1 > picture.width ||
        y + r * 1.1 > picture.height
      ) {
        break;
      }
      traceLobed(ctx, cloud(x, y, r, wholeBetween(rand, 5, 7), 1, rand));
      ctx.fillStyle = rgba('#cfcbc4', 0.55 - k * 0.1);
      ctx.fill();
    }
  }
}
