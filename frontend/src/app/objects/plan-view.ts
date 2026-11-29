import { wheelView } from '../board/pixi/view-maths';
import { bounds, BuildingDesign, WORKSPACE } from './building-design';
import type { PreviewFrame } from './object-renderer';
import { PinchStart, pinchView, Point2 } from '../board/pinch';

/**
 * How the building designer's plan is shown: the zoom, and where the workspace's top left corner is on the canvas
 * (canvas pixels). A canvas point is the workspace point times the zoom, plus that offset.
 */
export interface PlanView {
  scale: number;
  x: number;
  y: number;
}

/** The whole workspace, fitted to the canvas. */
export const FITTED: PlanView = { scale: 1, x: 0, y: 0 };

/** The plan zooms in at most this far: six times its fitted size. */
export const MAX_PLAN_ZOOM = 6;

/** How far past the workspace's edges the plan moves, in squares (of the plan, as zoomed). */
export const PLAN_MARGIN = 3;

/**
 * The view kept within its limits on a canvas {@code size} pixels across: zoomed between fitted and
 * {@link MAX_PLAN_ZOOM}, and moved no further than {@link PLAN_MARGIN} squares past the workspace's edges, so it never
 * leaves the canvas.
 */
export function clampedView(view: PlanView, size: number): PlanView {
  const scale = Math.max(1, Math.min(MAX_PLAN_ZOOM, view.scale));
  const margin = PLAN_MARGIN * (size / WORKSPACE) * scale;
  const least = size - size * scale - margin;
  return {
    scale,
    x: Math.max(least, Math.min(margin, view.x)),
    y: Math.max(least, Math.min(margin, view.y)),
  };
}

/** The view zoomed to {@code scale} round the canvas point {@code (px, py)}, which stays where it is if it can. */
export function zoomedView(
  view: PlanView,
  px: number,
  py: number,
  scale: number,
  size: number,
): PlanView {
  const next = Math.max(1, Math.min(MAX_PLAN_ZOOM, scale));
  const ratio = next / view.scale;
  return clampedView(
    { scale: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio },
    size,
  );
}

/** The view after the mouse wheel turned by {@code deltaY} over the canvas point: zoomed in or out round it. */
export function wheeledView(
  view: PlanView,
  px: number,
  py: number,
  deltaY: number,
  size: number,
): PlanView {
  // As the board zooms with the wheel, within the plan's limits.
  return clampedView(wheelView(view, px, py, deltaY, 1, MAX_PLAN_ZOOM), size);
}

/** The view moved by {@code (dx, dy)} canvas pixels, as far as it goes. */
export function pannedView(view: PlanView, dx: number, dy: number, size: number): PlanView {
  return clampedView({ ...view, x: view.x + dx, y: view.y + dy }, size);
}

/** The view while two fingers pinch, as on the board (see {@link pinchView}), within the plan's limits. */
export function pinchedView(
  start: PinchStart,
  distance: number,
  middle: Point2,
  size: number,
): PlanView {
  return clampedView(pinchView(start, distance, middle, 1, MAX_PLAN_ZOOM), size);
}

/** The workspace point (canvas pixels of the fitted plan) shown at the canvas point. */
export function planPoint(view: PlanView, px: number, py: number): Point2 {
  return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
}

/** What a preview shows to match the plan of the design, {@code size} canvas pixels across, in its view. */
export function planFrame(view: PlanView, size: number, design: BuildingDesign): PreviewFrame {
  const box = bounds(design)!;
  const square = (size / WORKSPACE) * view.scale;
  return {
    squares: size / square,
    left: -view.x / square,
    top: -view.y / square,
    // The design is in half squares.
    x: (box.left + box.right) / 4,
    y: (box.top + box.bottom) / 4,
  };
}

/** Whether two views are the same. */
export function sameView(a: PlanView, b: PlanView): boolean {
  return a.scale === b.scale && a.x === b.x && a.y === b.y;
}
