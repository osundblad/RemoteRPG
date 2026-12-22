import type { Point } from '../../core/point';
import type { Rect } from '../rect';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;

/**
 * A view of the board, or of what another canvas that zooms and pans shows: the zoom, and where the board's origin (the
 * content's top left corner) is on the screen, in canvas pixels.
 */
export interface View {
  scale: number;
  x: number;
  y: number;
}

/** A rectangle of the board: its top left corner and its size, in board pixels. */
export type WorldRect = Rect;

/** A rectangle of the canvas, in its pixels. */
export type ScreenRect = Rect;

/** How far the panels lying over the board reach in from the canvas's left and right edges, in canvas pixels. */
export interface Covered {
  left: number;
  right: number;
}

/** Nothing lies over the board. */
export const UNCOVERED: Covered = { left: 0, right: 0 };

/** The narrowest part of the canvas taken for the view; with less left between the panels, the whole canvas is. */
const MIN_VISIBLE_WIDTH = 120;

/**
 * The part of a canvas of {@code width} by {@code height} that the panels leave in sight: what the view is fitted and
 * centered in. When the panels leave no more than a sliver, the whole canvas is taken instead.
 */
export function visibleArea(width: number, height: number, covered: Covered): ScreenRect {
  const left = Math.max(0, covered.left);
  const visible = width - left - Math.max(0, covered.right);
  return visible < MIN_VISIBLE_WIDTH
    ? { x: 0, y: 0, width, height }
    : { x: left, y: 0, width: visible, height };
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
 * The view with the board point {@code (centerX, centerY)} at the center of a canvas of {@code width} by
 * {@code height}, at the zoom asked for as far as the limits allow.
 */
export function centerdView(
  width: number,
  height: number,
  centerX: number,
  centerY: number,
  scale: number,
): View {
  const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
  return { scale: clamped, x: width / 2 - centerX * clamped, y: height / 2 - centerY * clamped };
}

/** The view that shows the whole board, centered, with a small margin around it. */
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
 * with the board point under the pointer staying under it, within the zoom limits ({@code min} to {@code max}: the
 * board's unless given, as the building designer's plan has its own).
 */
export function wheelView(
  view: View,
  px: number,
  py: number,
  deltaY: number,
  min = MIN_ZOOM,
  max = MAX_ZOOM,
): View {
  const newScale = Math.max(min, Math.min(max, view.scale * Math.exp(-deltaY * 0.0015)));
  const ratio = newScale / view.scale;
  return { scale: newScale, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

/**
 * How far the board's origin moves when the canvas changes size: when the tab bar appears, the map stays where it is
 * on the screen; when the window changes size, the middle of the view stays put
 * instead of the top left corner.
 */
export function resizeShift(previous: Placement, now: Placement): { dx: number; dy: number } {
  if (now.windowWidth === previous.windowWidth && now.windowHeight === previous.windowHeight) {
    return { dx: -(now.left - previous.left), dy: -(now.top - previous.top) };
  }
  return { dx: (now.width - previous.width) / 2, dy: (now.height - previous.height) / 2 };
}

/**
 * Where in the part of the canvas in sight, {@code area}, the arrow to the screen point {@code s} outside it sits:
 * {@code margin} in from its edge, on the line from its center towards the point, and the direction it points in
 * (radians, clockwise from the right).
 */
export function edgeArrow(
  s: Point,
  area: ScreenRect,
  margin: number,
): { x: number; y: number; angle: number } {
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  const dx = s.x - cx;
  const dy = s.y - cy;
  const k = Math.min(
    (area.width / 2 - margin) / Math.max(Math.abs(dx), 1e-6),
    (area.height / 2 - margin) / Math.max(Math.abs(dy), 1e-6),
  );
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}
