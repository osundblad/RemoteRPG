import { Point2 } from '../pinch';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;

/** A view of the board: the zoom, and where the board's origin is on the screen (canvas pixels). */
export interface View {
  scale: number;
  x: number;
  y: number;
}

/** A rectangle of the board: its top left corner and its size, in board pixels. */
export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the board's canvas sits on the page, how large it is, and how large the window is. */
export interface Placement {
  left: number;
  top: number;
  width: number;
  height: number;
  windowWidth: number;
  windowHeight: number;
}

/**
 * The view with the board point {@code (centerX, centerY)} at the centre of a canvas of {@code width} by
 * {@code height}, at the zoom asked for as far as the limits allow.
 */
export function centredView(
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  scale: number,
): View {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
  return { scale: clamped, x: width / 2 - centerX * clamped, y: height / 2 - centerY * clamped };
}

/** The view that shows the whole board, centred, with a small margin around it. */
export function fittedView(width: number, height: number, board: WorldRect): View {
  const scale = Math.max(
    MIN_ZOOM,
    Math.min(MAX_ZOOM, Math.min(width / board.width, height / board.height) * 0.95),
  );
  return {
    scale,
    x: (width - board.width * scale) / 2 - board.x * scale,
    y: (height - board.height * scale) / 2 - board.y * scale,
  };
}

/**
 * The view after the mouse wheel turned by {@code deltaY} over the canvas point {@code (px, py)}: zoomed in or out,
 * with the board point under the pointer staying under it.
 */
export function wheelView(view: View, px: number, py: number, deltaY: number): View {
  const newScale = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.scale * Math.exp(-deltaY * 0.0015)));
  const ratio = newScale / view.scale;
  return { scale: newScale, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

/**
 * How far the board's origin moves when the canvas changes size: when a side panel opens or closes, or the tab bar
 * appears, the map stays where it is on the screen; when the window changes size, the middle of the view stays put
 * instead of the top left corner.
 */
export function resizeShift(previous: Placement, now: Placement): { dx: number; dy: number } {
  if (now.windowWidth === previous.windowWidth && now.windowHeight === previous.windowHeight) {
    return { dx: -(now.left - previous.left), dy: -(now.top - previous.top) };
  }
  return { dx: (now.width - previous.width) / 2, dy: (now.height - previous.height) / 2 };
}

/**
 * Where on a canvas of {@code width} by {@code height} the arrow to the screen point {@code s} outside it sits:
 * {@code margin} in from the edge, on the line from the centre towards the point, and the direction it points in
 * (radians, clockwise from the right).
 */
export function edgeArrow(
  s: Point2,
  width: number,
  height: number,
  margin: number,
): { x: number; y: number; angle: number } {
  const cx = width / 2;
  const cy = height / 2;
  const dx = s.x - cx;
  const dy = s.y - cy;
  const k = Math.min(
    (cx - margin) / Math.max(Math.abs(dx), 1e-6),
    (cy - margin) / Math.max(Math.abs(dy), 1e-6),
  );
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}
