import type { Floor } from '../core/models';
import type { Point2 } from './pinch';
import { GRID_SIZE } from './pixi/board-context';

/** The most corners a floor may have; the server takes no more (FloorValues.MAX_CORNERS). */
export const MAX_FLOOR_CORNERS = 200;
/** The smallest floor the server takes, in square board pixels: a tenth of a square by a tenth. */
const MIN_FLOOR_AREA = (GRID_SIZE / 10) ** 2;
/** Corners nearer each other than this many board pixels are one. */
const SAME_POINT = 0.5;

/** A texture's place on the board: what takes its pixels to board pixels, as a canvas and Pixi both have it. */
export interface TextureMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/** A flat list of corners (x0, y0, x1, y1, ...) as points. */
export function pointsOf(flat: readonly number[]): Point2[] {
  const points: Point2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    points.push({ x: flat[i], y: flat[i + 1] });
  }
  return points;
}

/** Points as a flat list, as a floor has its corners. */
export function flatOf(points: readonly Point2[]): number[] {
  return points.flatMap((p) => [p.x, p.y]);
}

/** The area of a polygon; negative when its corners run the other way round. */
export function signedArea(polygon: readonly Point2[]): number {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += polygon[j].x * polygon[i].y - polygon[i].x * polygon[j].y;
  }
  return sum / 2;
}

/** Whether a point is in a polygon (even-odd, as the fog of war has it). */
export function inPolygon(polygon: readonly Point2[], p: Point2): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** The box around a polygon. */
export function boundsOf(polygon: readonly Point2[]): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const xs = polygon.map((p) => p.x);
  const ys = polygon.map((p) => p.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

const same = (a: Point2, b: Point2) => Math.hypot(a.x - b.x, a.y - b.y) < SAME_POINT;

const cross = (a: Point2, b: Point2, c: Point2) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/**
 * The polygon without corners that are none: the same one twice, one on the straight line between its neighbours, and
 * the tip of a line drawn out and back again.
 */
export function tidied(polygon: readonly Point2[]): Point2[] {
  let points = [...polygon];
  for (;;) {
    const kept = points.filter((p, i) => {
      const before = points[(i + points.length - 1) % points.length];
      const after = points[(i + 1) % points.length];
      const length = Math.hypot(after.x - before.x, after.y - before.y);
      // How far the corner is off the line between its neighbours; one between the same point twice is a tip.
      return (
        !same(before, p) &&
        length >= SAME_POINT &&
        Math.abs(cross(before, after, p)) / length > 0.01
      );
    });
    if (kept.length === points.length) {
      return points;
    }
    if (points.length <= 3) {
      return [];
    }
    // One at a time: a corner left out may make its neighbour one.
    const first = points.findIndex((p) => !kept.includes(p));
    points = points.filter((_, i) => i !== first);
  }
}

/** Whether a polygon is one the server takes as a floor, but for its sides crossing. */
export function isFloor(polygon: readonly Point2[]): boolean {
  return (
    polygon.length >= 3 &&
    polygon.length <= MAX_FLOOR_CORNERS &&
    Math.abs(signedArea(polygon)) >= MIN_FLOOR_AREA
  );
}

/** Whether two sides of a polygon cross, rather than only touch. */
export function crossesItself(polygon: readonly Point2[]): boolean {
  const n = polygon.length;
  const apart = (a: Point2, b: Point2, c: Point2, d: Point2) =>
    Math.sign(cross(a, b, c)) * Math.sign(cross(a, b, d)) < 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      const [a, b, c, d] = [polygon[i], polygon[(i + 1) % n], polygon[j], polygon[(j + 1) % n]];
      if ((j + 1) % n !== i && apart(a, b, c, d) && apart(c, d, a, b)) {
        return true;
      }
    }
  }
  return false;
}

/** Where a line from {@code from} to {@code to} first meets the line a-b, as a part of it from 0 to 1; null if nowhere. */
function meets(from: Point2, to: Point2, a: Point2, b: Point2): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const denominator = dx * ey - dy * ex;
  // A corner that the new line passes through, or ends on, is met even where rounding puts it just beside.
  let t: number | null = null;
  for (const p of [a, b]) {
    const at = ((p.x - from.x) * dx + (p.y - from.y) * dy) / length ** 2;
    const off = Math.abs((p.x - from.x) * dy - (p.y - from.y) * dx) / length;
    if (off < SAME_POINT && at > 0 && at < 1 + SAME_POINT / length) {
      t = Math.min(t ?? 1, at, 1);
    }
  }
  if (Math.abs(denominator) > 1e-9) {
    const at = ((a.x - from.x) * ey - (a.y - from.y) * ex) / denominator;
    const along = ((a.x - from.x) * dy - (a.y - from.y) * dx) / denominator;
    const slack = SAME_POINT / length;
    if (at > 0 && at <= 1 + slack && along >= 0 && along <= 1) {
      t = Math.min(t ?? 1, at, 1);
    }
  }
  return t;
}

/**
 * An outline drawn corner by corner, with one more. The outline closes by itself where the new line first meets an
 * earlier one, at a corner or anywhere along it: {@code closed} is then the polygon, without the lines drawn before that
 * point. Otherwise {@code corners} is the outline so far.
 */
export function withCorner(
  corners: readonly Point2[],
  p: Point2,
): { corners: Point2[]; closed: Point2[] | null } {
  const last = corners.at(-1);
  if (!last) {
    return { corners: [p], closed: null };
  }
  if (same(last, p)) {
    return { corners: [...corners], closed: null };
  }
  let first: { t: number; line: number } | null = null;
  // Not the line that ends at the last corner, where the new one starts.
  for (let i = 0; i + 2 < corners.length; i++) {
    const t = meets(last, p, corners[i], corners[i + 1]);
    if (t !== null && (!first || t < first.t)) {
      first = { t, line: i };
    }
  }
  if (first) {
    const at = {
      x: last.x + (p.x - last.x) * first.t,
      y: last.y + (p.y - last.y) * first.t,
    };
    const round = (v: number) => Math.round(v * 100) / 100;
    const closed = tidied([{ x: round(at.x), y: round(at.y) }, ...corners.slice(first.line + 1)]);
    if (isFloor(closed)) {
      return { corners: [], closed };
    }
  }
  return { corners: [...corners, p], closed: null };
}

/** The outline closed back to its first corner, or where that line meets it before; null while it is no floor yet. */
export function closedOutline(corners: readonly Point2[]): Point2[] | null {
  return corners.length < 3 ? null : withCorner(corners, corners[0]).closed;
}

/** The rectangle between two opposite corners, or null when it is too small for a floor. */
export function rectangle(a: Point2, b: Point2): Point2[] | null {
  const polygon = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  return isFloor(polygon) ? polygon : null;
}

/** The uppermost floor at a point, or null; the floors are listed bottom first. */
export function floorAt(floors: readonly Floor[], p: Point2): Floor | null {
  for (let i = floors.length - 1; i >= 0; i--) {
    if (inPolygon(pointsOf(floors[i].points), p)) {
      return floors[i];
    }
  }
  return null;
}

/** What says where a floor's texture lies. */
export type TexturePlace = Pick<
  Floor,
  'points' | 'tileSquares' | 'rotation' | 'offsetX' | 'offsetY'
>;

/**
 * Where a floor's texture, {@code width} by {@code height} pixels, lies on the board: a repeat starts at the floor's
 * offset, which is the board's and not the floor's, so floors beside each other with the same texture continue each
 * other. It is moved whole repeats towards the floor, which changes nothing, as numbers far from 0 are less exact on some
 * graphics chips.
 */
export function textureMatrix(floor: TexturePlace, width: number, height: number): TextureMatrix {
  const scale = (floor.tileSquares * GRID_SIZE) / width;
  const radians = (floor.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const acrossX = cos * scale * width;
  const acrossY = sin * scale * width;
  const downX = -sin * scale * height;
  const downY = cos * scale * height;
  const x = (floor.points[0] ?? 0) - floor.offsetX;
  const y = (floor.points[1] ?? 0) - floor.offsetY;
  const across = Math.floor((x * cos + y * sin) / (scale * width));
  const down = Math.floor((y * cos - x * sin) / (scale * height));
  return {
    a: cos * scale,
    b: sin * scale,
    c: -sin * scale,
    d: cos * scale,
    tx: floor.offsetX + across * acrossX + down * downX,
    ty: floor.offsetY + across * acrossY + down * downY,
  };
}
