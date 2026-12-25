import type { Point } from '../core/point';

/**
 * Which part of a picture a token shows: a circle on it, in the picture's own pixels. In the token maker the circle
 * stays where it is on the screen and the picture moves behind it, so moving the picture right moves the circle left
 * on it, and zooming in makes the circle smaller.
 */
export interface Circle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** A picture's width and height in pixels. */
export interface PictureSides {
  readonly width: number;
  readonly height: number;
}

/** The smallest circle, in the picture's pixels, where the picture is large enough for it. */
const MIN_RADIUS = 8;
/** How much a turn of the mouse wheel zooms, as on the board. */
const WHEEL_ZOOM = 0.0015;

/** Where a new picture starts: the largest circle on it, in the middle, but at the top of a tall one (a portrait). */
export function startCircle({ width, height }: PictureSides): Circle {
  const r = Math.min(width, height) / 2;
  return { x: width / 2, y: height > width ? r : height / 2, r };
}

/** The circle kept on the picture: its middle on it, and no larger than what holds the whole picture. */
export function clampedCircle(circle: Circle, { width, height }: PictureSides): Circle {
  const largest = Math.hypot(width, height) / 2;
  const smallest = Math.min(MIN_RADIUS, Math.min(width, height) / 2);
  return {
    x: Math.max(0, Math.min(width, circle.x)),
    y: Math.max(0, Math.min(height, circle.y)),
    r: Math.max(smallest, Math.min(largest, circle.r)),
  };
}

/** The circle after its radius became {@code r}, the picture's point {@code at} staying where it is on the screen. */
export function zoomedCircle(circle: Circle, at: Point, r: number, sides: PictureSides): Circle {
  const next = clampedCircle({ ...circle, r }, sides).r;
  const ratio = next / circle.r;
  return clampedCircle(
    { x: at.x - (at.x - circle.x) * ratio, y: at.y - (at.y - circle.y) * ratio, r: next },
    sides,
  );
}

/** The circle after the mouse wheel turned by {@code deltaY} over the picture's point {@code at}. */
export function wheeledCircle(
  circle: Circle,
  at: Point,
  deltaY: number,
  sides: PictureSides,
): Circle {
  return zoomedCircle(circle, at, circle.r * Math.exp(deltaY * WHEEL_ZOOM), sides);
}

/** Whether two circles are the same. */
export function sameCircle(a: Circle, b: Circle): boolean {
  return a.x === b.x && a.y === b.y && a.r === b.r;
}

/** How the picture is shown behind the circle: the circle's middle and radius on the canvas, in its pixels. */
export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/** The picture's point shown at a point of the canvas. */
export function pictureAt(circle: Circle, frame: Frame, at: Point): Point {
  const scale = circle.r / frame.radius;
  return { x: circle.x + (at.x - frame.x) * scale, y: circle.y + (at.y - frame.y) * scale };
}

/** Where on the canvas a point of the picture is shown. */
export function shownAt(circle: Circle, frame: Frame, at: Point): Point {
  const scale = frame.radius / circle.r;
  return { x: frame.x + (at.x - circle.x) * scale, y: frame.y + (at.y - circle.y) * scale };
}

/** Whether the circle takes in so little of the picture that the token is blown up, and may look blurry. */
export function looksBlurry(circle: Circle, size: number): boolean {
  return circle.r * 2 < size * 0.7;
}
