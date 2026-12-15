import { HEX_WIDTH, hexAt, hexCentre, isHexes } from '../core/hexes';
import type { GridShape } from '../core/models';
import { SQUARE_PX } from './board-growth';

/** Image scale slider range in percent; the server accepts the same range. */
export const MIN_SCALE_PERCENT = 10;
export const MAX_SCALE_PERCENT = 400;
/** The picture can be moved this far (in pixels) in each direction; the server accepts the same. */
export const MAX_IMAGE_OFFSET = 20000;

/** A point on the board, in board pixels. */
export interface BoardPoint {
  x: number;
  y: number;
}

/** Where a map's picture lies on its board: its scale (1 = natural size) and its top-left corner, in pixels. */
export interface PicturePlacement {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** How far the line between the two clicks may lean from a straight line of squares or hexes, in degrees. */
const LEAN_DEGREES = 10;

/**
 * How many squares or hexes apart two points of the board probably are, for the GM to check: as many whole steps as
 * fit between them at the picture's present scale, at least one.
 */
export function stepsGuess(first: BoardPoint, second: BoardPoint): number {
  return Math.max(1, Math.round(Math.hypot(second.x - first.x, second.y - first.y) / SQUARE_PX));
}

/**
 * Whether the line from one point to the other runs along a straight line of the grid's cells, give or take
 * {@link LEAN_DEGREES}: a row or a column of squares, or one of the three ways hexes line up through their sides.
 */
export function alongTheGrid(shape: GridShape, first: BoardPoint, second: BoardPoint): boolean {
  const degrees = (Math.atan2(second.y - first.y, second.x - first.x) * 180) / Math.PI;
  // Squares line up every 90°; pointy-top hexes every 60° from across, flat-top ones every 60° from 30°.
  const every = isHexes(shape) ? 60 : 90;
  const from = shape === 'HEX_FLAT' ? 30 : 0;
  const off = (((degrees - from) % every) + every) % every;
  return Math.min(off, every - off) <= LEAN_DEGREES;
}

/**
 * Where the picture goes so its grid lies on the map's: the GM clicked the middles of two of the picture's cells,
 * {@code steps} cells apart along a straight line, at {@code first} and {@code second} as the picture lies now. The
 * picture is scaled so those middles are as far apart as the map's cells, around the first one, and then moved so the
 * first lies on the middle of the map's square or hex nearest to where it was clicked. The scale is kept to 0.01%
 * and the offset to whole pixels, as the map stores them.
 */
export function linedUp(
  placement: PicturePlacement,
  first: BoardPoint,
  second: BoardPoint,
  steps: number,
  shape: GridShape,
): PicturePlacement {
  const apart = Math.hypot(second.x - first.x, second.y - first.y);
  // A straight line of hexes goes from side to side, a hex's width a step; a row of squares a square's.
  const scale =
    Math.round(
      ((placement.scale * steps * (isHexes(shape) ? HEX_WIDTH : SQUARE_PX)) / apart) * 1e4,
    ) / 1e4;
  // The point of the picture clicked first, in the picture's own pixels.
  const u = (first.x - placement.offsetX) / placement.scale;
  const v = (first.y - placement.offsetY) / placement.scale;
  const middle = cellMiddle(shape, first);
  return {
    scale,
    offsetX: Math.round(middle.x - u * scale),
    offsetY: Math.round(middle.y - v * scale),
  };
}

/** The middle of the square or hex a point of the board is in. */
function cellMiddle(shape: GridShape, p: BoardPoint): BoardPoint {
  if (isHexes(shape)) {
    return hexCentre(shape, hexAt(shape, p.x, p.y));
  }
  return {
    x: Math.floor(p.x / SQUARE_PX) * SQUARE_PX + SQUARE_PX / 2,
    y: Math.floor(p.y / SQUARE_PX) * SQUARE_PX + SQUARE_PX / 2,
  };
}
