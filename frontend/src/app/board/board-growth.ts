import { BoardGrowth, MapInfo } from '../core/models';

/** Pixels per board square; the server and the board use the same number. */
export const SQUARE_PX = 70;

/** A rectangle in board pixels. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Which part of the board stays put when it grows: 0 = left/top, 1 = centre, 2 = right/bottom. */
export type AnchorPart = 0 | 1 | 2;

export interface Anchor {
  column: AnchorPart;
  row: AnchorPart;
}

export const NO_GROWTH: BoardGrowth = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Splits the added squares over the sides so the anchored part of the board stays put. With the anchor in the
 * centre an odd number cannot be split evenly: the extra square goes right (or down).
 */
export function growthForAnchor(addColumns: number, addRows: number, anchor: Anchor): BoardGrowth {
  const [left, right] = split(addColumns, anchor.column);
  const [top, bottom] = split(addRows, anchor.row);
  return { left, top, right, bottom };
}

function split(added: number, part: AnchorPart): [number, number] {
  if (added <= 0) {
    return [0, 0];
  }
  if (part === 0) {
    return [0, added];
  }
  if (part === 2) {
    return [added, 0];
  }
  const before = Math.floor(added / 2);
  return [before, added - before];
}

/**
 * The whole squares to change on each side so the board just holds {@code content}: added where something sticks
 * out, removed (as a negative number) where whole edge rows or columns are empty. At least one square is always kept.
 * An empty board is left as it is.
 */
export function growthToFit(map: MapInfo, content: Bounds | null): BoardGrowth {
  if (!content) {
    return NO_GROWTH;
  }
  const [left, right] = fitAxis(map.originX, map.worldWidth, content.minX, content.maxX);
  const [top, bottom] = fitAxis(map.originY, map.worldHeight, content.minY, content.maxY);
  return { left, top, right, bottom };
}

function fitAxis(start: number, length: number, min: number, max: number): [number, number] {
  const end = start + length;
  let before = squaresBeyond(start - min) || -emptySquares(min - start) || 0;
  let after = squaresBeyond(max - end) || -emptySquares(end - max) || 0;
  const missing = Math.ceil((SQUARE_PX - (length + (before + after) * SQUARE_PX)) / SQUARE_PX);
  if (missing > 0) {
    const fromAfter = Math.min(missing, -after);
    after += fromAfter;
    before += Math.min(missing - fromAfter, -before);
  }
  return [before, after];
}

// A sliver of less than a pixel (rounding in the picture's scale) is not worth a whole square either way.
function squaresBeyond(pixels: number): number {
  return pixels > 0.5 ? Math.ceil((pixels - 0.5) / SQUARE_PX) : 0;
}

function emptySquares(pixels: number): number {
  return pixels >= -0.5 ? Math.floor((pixels + 0.5) / SQUARE_PX) : 0;
}

export function changesSize(growth: BoardGrowth): boolean {
  return growth.left !== 0 || growth.top !== 0 || growth.right !== 0 || growth.bottom !== 0;
}
