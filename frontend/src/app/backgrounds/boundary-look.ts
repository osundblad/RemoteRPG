import { smoothstep } from '../objects/math';
import { cellular, fbm, perlin, unitHash } from '../objects/noise';
import { BoundaryStyle } from './design';
import { Rgb, SQUARE } from './materials';

/** How far apart a fence's posts are, along it, in board pixels. */
const POST_SPACING = SQUARE;

/**
 * A boundary at a pixel, seen from above: how much of the pixel it covers (0 to 1), its color written into {@code out}.
 * {@code u} is the length along its line to the pixel and {@code v} how far across it (one side negative), in board
 * pixels; {@code hw} its half width there; (x, y) the pixel's board position, for what lies in the world rather than
 * along the line (a hedge's leaves). The light comes from the top left, as everywhere on the map.
 */
export function boundaryPixel(
  style: BoundaryStyle,
  u: number,
  v: number,
  hw: number,
  x: number,
  y: number,
  seed: number,
  out: Rgb,
): number {
  switch (style) {
    case 'fence':
      return fence(u, v, hw, seed, out);
    case 'stone-wall':
      return stoneWall(u, v, hw, seed, out);
    case 'hedge':
      return hedge(u, v, hw, x, y, seed, out);
  }
}

/** How much of a pixel a fence's posts and its rail cover, each from 0 to 1. */
function fenceParts(
  u: number,
  v: number,
  hw: number,
): { post: number; rail: number; toPost: number } {
  const postHalf = Math.max(3, hw);
  const railHalf = Math.max(1.2, hw * 0.38);
  const across = Math.abs(v);
  const along = ((u % POST_SPACING) + POST_SPACING) % POST_SPACING;
  const toPost = Math.min(along, POST_SPACING - along);
  const post =
    (1 - smoothstep(postHalf - 1, postHalf + 0.5, across)) *
    (1 - smoothstep(postHalf - 1, postHalf + 0.5, toPost));
  const rail = 1 - smoothstep(railHalf - 0.8, railHalf + 0.5, across);
  return { post, rail, toPost };
}

/**
 * How much of a boundary casts a shadow from a pixel (in its coordinates, as {@link boundaryPixel}): what stands on the
 * ground ({@code raised} false: a wall, a hedge, a fence's posts), whose shadow runs from its foot to its full length,
 * or what is raised above it (a fence's rail), whose shadow lies only that far off.
 */
export function shadowCover(
  style: BoundaryStyle,
  u: number,
  v: number,
  hw: number,
  x: number,
  y: number,
  seed: number,
  raised: boolean,
): number {
  if (style === 'fence') {
    const parts = fenceParts(u, v, hw);
    return raised ? parts.rail : parts.post;
  }
  return raised ? 0 : boundaryPixel(style, u, v, hw, x, y, seed, SCRATCH);
}

/** A color written and not wanted: a shadow needs only how much is covered. */
const SCRATCH: Rgb = [0, 0, 0];

/** A wooden fence: square posts at intervals and two rails along it, the grain running along. */
function fence(u: number, v: number, hw: number, seed: number, out: Rgb): number {
  const { post, rail, toPost } = fenceParts(u, v, hw);
  const across = Math.abs(v);
  const railHalf = Math.max(1.2, hw * 0.38);
  const cover = Math.max(post, rail);
  if (cover <= 0) {
    return 0;
  }
  const grain = 14 * perlin(u, v * 6, 14, seed);
  if (post >= rail) {
    // A post's top: darker end grain, rings round its middle.
    const ring = 6 * Math.sin(Math.sqrt(toPost * toPost + across * across) * 1.6);
    out[0] = 92 + grain * 0.5 + ring;
    out[1] = 66 + grain * 0.4 + ring * 0.8;
    out[2] = 42 + grain * 0.3 + ring * 0.6;
  } else {
    // A rail: lit on its top-left edge.
    const lit = 1 + 0.18 * (-v / railHalf);
    out[0] = (130 + grain) * lit;
    out[1] = (98 + grain * 0.8) * lit;
    out[2] = (64 + grain * 0.6) * lit;
  }
  return cover;
}

/** A dry stone wall: stones of greys and browns laid without mortar, dark between, lit from the top left. */
function stoneWall(u: number, v: number, hw: number, seed: number, out: Rgb): number {
  const edge = hw * (0.88 + 0.16 * fbm(u, 0, 40, seed + 1, 2));
  const across = Math.abs(v);
  const cover = 1 - smoothstep(edge - 1, edge + 1, across);
  if (cover <= 0) {
    return 0;
  }
  const size = Math.max(6, hw * 0.75);
  const c = cellular(u, v, size, seed, 0.85);
  const tone = unitHash(c.cellX, c.cellY, seed + 2);
  const warm = unitHash(c.cellX, c.cellY, seed + 3);
  const grey = 118 + tone * 58;
  // Rounded stones: lighter in their middles, and on the side towards the light.
  const dome = (1 - 0.4 * Math.min(1, c.f1)) * (1 + 0.12 * (-v / Math.max(1, hw)));
  const gap = smoothstep(0.05, 0.13, c.f2 - c.f1);
  out[0] = (grey + warm * 14) * dome * gap + 40 * (1 - gap);
  out[1] = (grey + warm * 6) * dome * gap + 37 * (1 - gap);
  out[2] = (grey - warm * 8) * dome * gap + 35 * (1 - gap);
  return cover;
}

/** A hedge: a lumpy band of leaves, rounded, lighter towards the light, with dark gaps. */
function hedge(
  u: number,
  v: number,
  hw: number,
  x: number,
  y: number,
  seed: number,
  out: Rgb,
): number {
  const edge = hw * (0.82 + 0.28 * fbm(u, v, 18, seed + 1, 3));
  const across = Math.abs(v);
  const cover = 1 - smoothstep(edge - 1.5, edge + 1, across);
  if (cover <= 0) {
    return 0;
  }
  const leaves = 0.5 + 0.5 * fbm(x, y, 7, seed + 3, 3);
  const round = 1 - 0.38 * (v / Math.max(1, hw)) ** 2 + 0.14 * (-v / Math.max(1, hw));
  const gap = smoothstep(-0.55, -0.3, fbm(x, y, 3.5, seed + 5, 2));
  out[0] = (36 + leaves * 52) * round * (0.45 + 0.55 * gap);
  out[1] = (66 + leaves * 76) * round * (0.45 + 0.55 * gap);
  out[2] = (28 + leaves * 32) * round * (0.45 + 0.55 * gap);
  return cover;
}

/** Where a boundary's shadow falls from it, in board pixels for each square of its height: to the bottom right. */
export const SHADOW_PER_HEIGHT = 0.7 * SQUARE;
