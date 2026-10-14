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

/** The whole squares to add on each side so that {@code content} fits on the board. Nothing is ever taken away. */
export function growthToFit(map: MapInfo, content: Bounds | null): BoardGrowth {
  if (!content) {
    return NO_GROWTH;
  }
  const right = map.originX + map.worldWidth;
  const bottom = map.originY + map.worldHeight;
  return {
    left: squaresBeyond(map.originX - content.minX),
    top: squaresBeyond(map.originY - content.minY),
    right: squaresBeyond(content.maxX - right),
    bottom: squaresBeyond(content.maxY - bottom),
  };
}

function squaresBeyond(pixels: number): number {
  // A sliver of less than a pixel (rounding in the picture's scale) is not worth a whole square.
  return pixels > 0.5 ? Math.ceil((pixels - 0.5) / SQUARE_PX) : 0;
}

export function isGrowing(growth: BoardGrowth): boolean {
  return growth.left + growth.top + growth.right + growth.bottom > 0;
}
