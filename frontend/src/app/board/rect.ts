/** A rectangle in board pixels: its top left corner, its width and its height. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A point in board pixels. */
interface Point {
  x: number;
  y: number;
}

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
