import type { MapInfo } from '../core/models';
import type { Point } from '../core/point';

/** A rectangle: its top left corner, its width and its height, in board pixels unless its use says otherwise. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A box in board pixels, by its edges: its left, top, right and bottom. */
export interface BoardBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The part of a map that is board: from its origin, its width and height, in board pixels. */
export type Board = Pick<MapInfo, 'originX' | 'originY' | 'worldWidth' | 'worldHeight'>;

/** How far two rectangles may reach into each other and still count as only sharing an edge, against rounding. */
const EDGE = 0.5;

/** Whether two rectangles share more than an edge. */
export function overlaps(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width - EDGE &&
    b.x < a.x + a.width - EDGE &&
    a.y < b.y + b.height - EDGE &&
    b.y < a.y + a.height - EDGE
  );
}

/** Whether {@code inner} lies wholly inside {@code outer}, its edges included. */
export function contains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/** Whether a point lies inside the rectangle, its edges included. */
export function containsPoint(rect: Rect, p: Point): boolean {
  return (
    p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height
  );
}

/** Whether two boxes have any point in common, their edges included: boxes that only touch meet. */
export function boxesMeet(a: BoardBox, b: BoardBox): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/** The board of a map as a rectangle. */
export function boardRect(board: Board): Rect {
  return { x: board.originX, y: board.originY, width: board.worldWidth, height: board.worldHeight };
}
