import { fbm, perlin, warp } from '../objects/noise';
import { smoothstep } from '../objects/math';
import { designOf, Feature } from './design';
import {
  areaEdge,
  CompiledDesign,
  compileDesign,
  lakeAmplitude,
  Nearest,
  riverAmplitude,
  roadAmplitude,
  ROAD_FRAY,
  SHORE_FRAY,
  SMOOTH,
  nearestFeatures,
  nearestInCell,
  rowCrossings,
  WET,
} from './feature-field';
import { boundaryPixel, SHADOW_PER_HEIGHT, shadowCover } from './boundary-look';
import { widthOf } from './design-edits';
import { Material, materialById, Rgb, SQUARE } from './materials';
import type { BackgroundSettings } from './settings';

/** Wavelength of the patches, in board pixels: a few squares across. */
const PATCH_SCALE = 320;

/**
 * How much of a pixel is covered by the patch material, from 0 to 1, with soft edges. {@code size} scales the patches
 * (1 their usual size, about four squares across): smaller ones are more, covering as much.
 */
export function patchCover(x: number, y: number, amount: number, seed: number, size = 1): number {
  if (amount <= 0) {
    return 0;
  }
  if (amount >= 1) {
    return 1;
  }
  const scale = PATCH_SCALE * size;
  const p = warp(x, y, scale, scale * 0.15, seed + 501);
  // Large, rounded shapes, with a ragged fringe from the fine noise added at their edges.
  const n = fbm(p.x, p.y, scale, seed + 503, 3) + perlin(x, y, 9, seed + 505) * 0.04;
  // The fractal noise is roughly normal around 0 with most values within ±0.5.
  const threshold = (0.5 - amount) * 0.9;
  return smoothstep(threshold - 0.05, threshold + 0.05, n);
}

/** The smooth union of two signed distances (Inigo Quilez's polynomial smooth minimum). */
export function smoothMin(a: number, b: number, k = SMOOTH): number {
  if (a === Infinity) {
    return b;
  }
  if (b === Infinity || Math.abs(a - b) >= k) {
    return Math.min(a, b);
  }
  const h = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
  return b + (a - b) * h - k * h * (1 - h);
}

/**
 * How deep the water is at a signed distance from its edge (negative inside), from 0 (shallow) to 1 (deep): shallow
 * for half its shallows in, deep from one and a half; a stream narrower than that stays shallow all across.
 */
export function deepness(water: number, shallowPx: number): number {
  return shallowPx > 0 ? smoothstep(-shallowPx * 0.5, -shallowPx * 1.5, water) : 1;
}

/** A material's seed for a feature: its own, mixed with the design's, so features of one material differ. */
function seedOf(base: number, feature: Feature): number {
  return (base + Math.imul(feature.seed, 0x9e3779b1)) >>> 0;
}

/** The road surfaces soft enough to be rutted by wheels. */
const RUTTED = new Set(['dirt', 'mud', 'sand', 'gravel', 'snow', 'grass']);

/** The water's colors, the same for every lake and river so they meet without a seam. */
const SHALLOW = materialById('shallow-water');
const DEEP = materialById('deep-water');

/** Mixes {@code other} into {@code color} by {@code share}. */
function mix(color: Rgb, other: Rgb, share: number): void {
  if (share >= 1) {
    color[0] = other[0];
    color[1] = other[1];
    color[2] = other[2];
  } else if (share > 0) {
    color[0] += (other[0] - color[0]) * share;
    color[1] += (other[1] - color[1]) * share;
    color[2] += (other[2] - color[2]) * share;
  }
}

/**
 * Renders part of a compiled design into {@code pixels}: {@code columns} by {@code rows} pixels starting at board
 * position (x0, y0), one pixel per {@code step} board pixels; only rows {@code firstRow} up to {@code endRow}. The
 * color of a pixel depends only on its board position, so any part rendered on its own matches the whole picture
 * exactly. In order: the ground and its patches, the areas (in list order), the roads (one of each material; fords
 * where they cross water), the water (lakes and rivers as one, so a river runs into a lake with one shore), then the
 * boundaries and their shadows; each drawn only where it shows.
 */
export function renderDesign(
  compiled: CompiledDesign,
  pixels: Uint8ClampedArray,
  x0: number,
  y0: number,
  columns: number,
  rows: number,
  step = 1,
  firstRow = 0,
  endRow = rows,
): void {
  const settings = compiled.base;
  const main = materialById(settings.material);
  const patch: Material | null = settings.patch ? materialById(settings.patch) : null;
  const amount = patch ? settings.patchAmount : 0;
  const patchSize = settings.patchSize ?? 1;
  const seed = settings.seed >>> 0;
  const patchSeed = (seed + 0x9e3779b9) >>> 0;
  const waterSeed = (seed + 0x7f4a7c15) >>> 0;
  const color: Rgb = [0, 0, 0];
  const other: Rgb = [0, 0, 0];
  const deeper: Rgb = [0, 0, 0];

  const features = compiled.features;
  const count = features.length;
  const nearest: Nearest[] = features.map(() => ({ distance: Infinity, segment: 0, t: 0 }));
  const found: number[] = [];
  const crossings: number[][] = features.map(() => []);
  const passed = new Int32Array(count);
  const inside = new Uint8Array(count);
  const signed = new Float64Array(count);
  const covers = new Float64Array(count);
  const materials = features.map(({ feature }) =>
    feature.kind === 'area' ? materialById(feature.material) : null,
  );
  const banks = features.map(({ feature }) =>
    (feature.kind === 'lake' || feature.kind === 'river') && feature.bank
      ? materialById(feature.bank)
      : null,
  );
  const seeds = features.map(({ feature }) => seedOf(seed, feature));
  // Roads of one material are one road (their junctions merge); the materials drawn in the order they first come.
  const groupOf = new Int32Array(count).fill(-1);
  const groupIds: string[] = [];
  const groupMaterials: Material[] = [];
  const groupSeeds: number[] = [];
  features.forEach(({ feature }, f) => {
    if (feature.kind === 'road') {
      let g = groupIds.indexOf(feature.material);
      if (g < 0) {
        g = groupIds.length;
        groupIds.push(feature.material);
        groupMaterials.push(materialById(feature.material));
        groupSeeds.push(seeds[f]);
      }
      groupOf[f] = g;
    }
  });
  const groups = groupIds.length;
  const boundaries = features.filter(({ feature }) => feature.kind === 'boundary').length;
  /** Whether boundaries cast shadows: unless the design turns them off. */
  const shadows = settings.shadows !== false;
  const shadowFrom: Nearest = { distance: Infinity, segment: 0, t: 0 };
  /** Each road group's signed distance at the pixel, its cover, and its nearest road with its distance and width. */
  const roadSd = new Float64Array(groups);
  const roadCovers = new Float64Array(groups);
  const roadNear = new Int32Array(groups);
  const roadBest = new Float64Array(groups);
  const roadD = new Float64Array(groups);
  const roadHw = new Float64Array(groups);

  /** Draws a road group at the pixel: its worn verge, then its surface (rutted, if soft). */
  let x = 0;
  let y = 0;
  const drawRoad = (g: number): void => {
    const feature = features[roadNear[g]].feature as Feature & { kind: 'road' };
    const sd = roadSd[g];
    const vergePx = feature.verge * SQUARE;
    if (vergePx > 0 && sd > -1.2 && sd < vergePx * 1.3) {
      const worn =
        1 - smoothstep(0, vergePx, sd + vergePx * 0.3 * fbm(x, y, 30, groupSeeds[g] + 21, 3));
      if (worn > 0) {
        const dark = 1 - 0.18 * worn;
        color[0] *= dark;
        color[1] *= dark;
        color[2] *= dark;
        // Specks of the road's own ground, thinning out away from it.
        const speck =
          smoothstep(
            0.62 - 0.45 * worn,
            0.7 - 0.45 * worn,
            0.5 + 0.5 * fbm(x, y, 6, groupSeeds[g] + 23, 2),
          ) * worn;
        if (speck > 0) {
          groupMaterials[g].pixel(x, y, groupSeeds[g], other);
          mix(color, other, speck * 0.85);
        }
      }
    }
    const cover = roadCovers[g];
    if (cover > 0) {
      groupMaterials[g].pixel(x, y, groupSeeds[g], other);
      const hw = roadHw[g];
      if (RUTTED.has(groupIds[g]) && hw > 0) {
        // Two ruts worn by wheels, either side of the middle.
        const off = (roadD[g] - 0.42 * hw) / (0.08 * hw + 1.5);
        const rut = 0.2 * Math.exp(-off * off);
        other[0] *= 1 - rut;
        other[1] *= 1 - rut;
        other[2] *= 1 - rut;
      }
      mix(color, other, cover);
    }
  };

  /** The half width at a place on a segment. */
  const halfWidth = (s: number, t: number) =>
    compiled.segHw0[s] + (compiled.segHw1[s] - compiled.segHw0[s]) * t;
  /** How far along its line a place on a segment is. */
  const alongAt = (s: number, t: number): number => {
    const dx = compiled.bx[s] - compiled.ax[s];
    const dy = compiled.by[s] - compiled.ay[s];
    return compiled.segU[s] + t * Math.sqrt(dx * dx + dy * dy);
  };
  /** Which side of a segment's line a point is on: 1 or -1. */
  const sideOf = (s: number, px: number, py: number): number => {
    const dx = compiled.bx[s] - compiled.ax[s];
    const dy = compiled.by[s] - compiled.ay[s];
    return dx * (py - compiled.ay[s]) - dy * (px - compiled.ax[s]) < 0 ? -1 : 1;
  };
  /** How much of a boundary, at the point (qx, qy), casts its shadow onto the pixel; 0 where none of it is. */
  const castFrom = (f: number, qx: number, qy: number, raised: boolean): number => {
    if (!nearestInCell(compiled, x, y, qx, qy, f, shadowFrom)) {
      return 0;
    }
    const s = shadowFrom.segment;
    const hw = halfWidth(s, shadowFrom.t);
    if (shadowFrom.distance > 1.2 * hw + 2) {
      return 0;
    }
    const feature = features[f].feature as Feature & { kind: 'boundary' };
    return shadowCover(
      feature.style,
      alongAt(s, shadowFrom.t),
      sideOf(s, qx, qy) * shadowFrom.distance,
      hw,
      qx,
      qy,
      seeds[f],
      raised,
    );
  };

  /**
   * Draws the boundaries at the pixel: their shadows first (a pixel is in shadow where a boundary is at the place the
   * light comes from: its own shape there, a fence's posts and rails, a hedge's lumps), then the boundaries
   * themselves, in list order, in their own coordinates along and across them.
   */
  const drawBoundaries = (): void => {
    for (let f = 0; f < count && shadows; f++) {
      const feature = features[f].feature;
      if (feature.kind !== 'boundary' || feature.height <= 0) {
        continue;
      }
      // The shadow runs from the boundary's foot to its full length: looked for at steps of under half its half
      // width, so it has neither gaps nor steps; what is raised (a fence's rail) casts only at the far end.
      const full = feature.height * SHADOW_PER_HEIGHT;
      const step = Math.max(1.5, (widthOf(feature) * SQUARE * 0.4) / 2);
      const steps = Math.min(32, Math.max(1, Math.ceil((full * Math.SQRT2) / step)));
      let shade = 0;
      for (let k = 1; k <= steps && shade < 1; k++) {
        const offset = (full * k) / steps;
        shade = Math.max(shade, castFrom(f, x - offset, y - offset, false));
        if (k === steps) {
          shade = Math.max(shade, castFrom(f, x - offset, y - offset, true));
        }
      }
      if (shade > 0) {
        const dark = 1 - 0.38 * shade;
        color[0] *= dark;
        color[1] *= dark;
        color[2] *= dark;
      }
    }
    for (let f = 0; f < count; f++) {
      const feature = features[f].feature;
      if (feature.kind !== 'boundary' || !found.includes(f)) {
        continue;
      }
      const near = nearest[f];
      const s = near.segment;
      const hw = halfWidth(s, near.t);
      if (near.distance > 1.2 * hw + 2) {
        continue;
      }
      const cover = boundaryPixel(
        feature.style,
        alongAt(s, near.t),
        sideOf(s, x, y) * near.distance,
        hw,
        x,
        y,
        seeds[f],
        other,
      );
      mix(color, other, cover);
    }
  };

  for (let row = firstRow; row < endRow; row++) {
    y = y0 + row * step;
    let i = row * columns * 4;
    if (count > 0) {
      rowCrossings(compiled, y, crossings);
      passed.fill(0);
    }
    for (let column = 0; column < columns; column++) {
      x = x0 + column * step;
      let fromArea = -1;
      let water = Infinity;
      /** The water the pixel is nearest to (its shallows and bank are the ones drawn); -1 for none. */
      let wet = -1;
      if (count > 0) {
        nearestFeatures(compiled, x, y, nearest, found);
        for (let f = 0; f < count; f++) {
          const list = crossings[f];
          while (passed[f] < list.length && list[passed[f]] <= x) {
            passed[f]++;
          }
          inside[f] = passed[f] & 1;
          const reach = features[f].reach;
          const d = found.includes(f) ? Math.min(nearest[f].distance, reach) : reach;
          signed[f] = inside[f] ? -d : d;
        }
        // The areas' covers, the last one that covers the pixel wholly the first one drawn.
        for (let f = 0; f < count; f++) {
          const feature = features[f].feature;
          covers[f] = 0;
          if (feature.kind === 'area') {
            const sd = signed[f];
            const reach = features[f].reach;
            if (sd <= -reach) {
              covers[f] = 1;
            } else if (sd < reach) {
              const edge = areaEdge(feature);
              // Torn at a few squares' scale and finer; within ±1, so the edge strays no further than its amplitude.
              const n =
                feature.edge === 'soft'
                  ? fbm(x, y, 140, seeds[f], 3)
                  : 0.7 * fbm(x, y, 80, seeds[f], 4) + 0.3 * fbm(x, y, 14, seeds[f] + 7, 2);
              covers[f] = 1 - smoothstep(-edge.soft, edge.soft, sd + edge.amplitude * n);
            }
            if (covers[f] >= 1) {
              fromArea = f;
            }
          } else if (feature.kind === 'lake' || feature.kind === 'river') {
            const reach = features[f].reach;
            let shore: number;
            if (feature.kind === 'lake') {
              const sd = signed[f];
              shore =
                Math.abs(sd) < reach
                  ? sd +
                    lakeAmplitude(feature) * fbm(x, y, 200, seeds[f], 3) +
                    SHORE_FRAY * fbm(x, y, 16, seeds[f] + 3, 2)
                  : sd;
            } else {
              // From the river's line, less its half width there; as far as its reach goes, the same whether found
              // or not, so the grid gives what looking at every segment gives.
              const near = nearest[f];
              const d = found.includes(f) ? near.distance : reach;
              if (d >= reach) {
                shore = reach;
              } else {
                const s = near.segment;
                const hw = compiled.segHw0[s] + (compiled.segHw1[s] - compiled.segHw0[s]) * near.t;
                shore =
                  d -
                  hw +
                  riverAmplitude(feature) * fbm(x, y, 120, seeds[f], 3) +
                  SHORE_FRAY * fbm(x, y, 16, seeds[f] + 3, 2);
              }
            }
            const before = water;
            water = smoothMin(water, shore, SMOOTH);
            if (wet < 0 || shore < before) {
              wet = f;
            }
          }
        }
      }
      let onRoad = 0;
      if (groups > 0) {
        roadSd.fill(Infinity);
        roadNear.fill(-1);
        for (let f = 0; f < count; f++) {
          const g = groupOf[f];
          if (g < 0) {
            continue;
          }
          const feature = features[f].feature as Feature & { kind: 'road' };
          const reach = features[f].reach;
          const near = nearest[f];
          const d = found.includes(f) ? near.distance : reach;
          let sd = reach;
          let hw = 0;
          if (d < reach) {
            const s = near.segment;
            hw = compiled.segHw0[s] + (compiled.segHw1[s] - compiled.segHw0[s]) * near.t;
            sd =
              d -
              hw +
              roadAmplitude(feature) * fbm(x, y, 40, seeds[f], 3) +
              ROAD_FRAY * fbm(x, y, 8, seeds[f] + 5, 2);
          }
          roadSd[g] = smoothMin(roadSd[g], sd, SMOOTH);
          if (roadNear[g] < 0 || sd < roadBest[g]) {
            roadNear[g] = f;
            roadBest[g] = sd;
            roadD[g] = d;
            roadHw[g] = hw;
          }
        }
        for (let g = 0; g < groups; g++) {
          roadCovers[g] = 1 - smoothstep(-1.2, 1.2, roadSd[g]);
          onRoad = Math.max(onRoad, roadCovers[g]);
        }
      }
      // A road through water is a ford: the water over it shallow, and the road showing through.
      const waterCover = wet < 0 ? 0 : (1 - smoothstep(-1.2, 1.2, water)) * (1 - 0.55 * onRoad);
      if (waterCover < 1) {
        if (fromArea < 0) {
          const cover = patch ? patchCover(x, y, amount, seed, patchSize) : 0;
          if (cover < 1) {
            main.pixel(x, y, seed, color);
          }
          if (patch && cover > 0) {
            patch.pixel(x, y, patchSeed, other);
            if (cover >= 1) {
              color[0] = other[0];
              color[1] = other[1];
              color[2] = other[2];
            } else {
              color[0] += (other[0] - color[0]) * cover;
              color[1] += (other[1] - color[1]) * cover;
              color[2] += (other[2] - color[2]) * cover;
            }
          }
        }
        for (let f = Math.max(0, fromArea); f < count; f++) {
          if (covers[f] > 0) {
            materials[f]!.pixel(x, y, seeds[f], other);
            mix(color, other, covers[f]);
          }
        }
        if (wet >= 0 && water > 0) {
          const feature = features[wet].feature as Feature & { kind: 'lake' | 'river' };
          const bank = banks[wet];
          const bankPx = feature.bankWidth * SQUARE;
          if (bank && bankPx > 0 && water < bankPx * 1.4) {
            const ragged = water + bankPx * 0.35 * fbm(x, y, 60, seeds[wet] + 11, 3);
            const share = 1 - smoothstep(bankPx * 0.7, bankPx, ragged);
            if (share > 0) {
              bank.pixel(x, y, seeds[wet] + 13, other);
              mix(color, other, share);
            }
          }
          if (water < WET) {
            const dark = 1 - 0.25 * (1 - smoothstep(0, WET, water));
            color[0] *= dark;
            color[1] *= dark;
            color[2] *= dark;
          }
        }
        for (let g = 0; g < groups; g++) {
          if (roadNear[g] >= 0) {
            drawRoad(g);
          }
        }
      }
      if (waterCover > 0) {
        const feature = features[wet].feature as Feature & { kind: 'lake' | 'river' };
        const shallowPx = feature.shallows * SQUARE;
        const deep = deepness(water, shallowPx) * (1 - onRoad);
        if (deep < 1) {
          SHALLOW.pixel(x, y, waterSeed, other);
        }
        if (deep > 0) {
          DEEP.pixel(x, y, waterSeed, deeper);
          mix(other, deeper, deep);
        }
        // A light rim where the water meets the shore.
        const rim = 0.22 * (1 - smoothstep(0, 4, -water));
        other[0] += (225 - other[0]) * rim;
        other[1] += (235 - other[1]) * rim;
        other[2] += (230 - other[2]) * rim;
        mix(color, other, waterCover);
      }
      if (boundaries > 0) {
        drawBoundaries();
      }
      pixels[i] = color[0];
      pixels[i + 1] = color[1];
      pixels[i + 2] = color[2];
      pixels[i + 3] = 255;
      i += 4;
    }
  }
}

/**
 * Renders part of a background of the ground alone (see {@link renderDesign}): {@code columns} by {@code rows} pixels
 * starting at board position (x0, y0), one pixel per {@code step} board pixels.
 */
export function renderArea(
  settings: BackgroundSettings,
  pixels: Uint8ClampedArray,
  x0: number,
  y0: number,
  columns: number,
  rows: number,
  step = 1,
  firstRow = 0,
  endRow = rows,
): void {
  renderDesign(
    compileDesign(designOf(settings)),
    pixels,
    x0,
    y0,
    columns,
    rows,
    step,
    firstRow,
    endRow,
  );
}
