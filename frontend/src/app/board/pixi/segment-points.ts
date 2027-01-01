import type { FederatedPointerEvent, Graphics } from 'pixi.js';
import { Floor, GridShape, Stroke, Wall } from '../../core/models';
import { gridSnap } from '../grid-snap';
import { circleSegments, ellipseSegments, Segment } from '../geometry';
import { pointsOf } from '../floor-geometry';
import type { Point } from '../../core/point';
import { BoardContext, GRID_SIZE } from './board-context';
import { catchesWallEnds, isDoorTool, snapsToGridByDefault } from './tools';
import { nearestOnWall } from '../freehand-line';

/** Walls snap to half squares so they line up with the grid and with each other. */
export const WALL_SNAP = GRID_SIZE / 2;
/** About how long each segment of a circle wall is: half a square. */
const CIRCLE_SEGMENT_LENGTH = GRID_SIZE / 2;

/**
 * {@code p} on the nearest half-square corner (on a hex map, the nearest corner or side middle of a hex), or with
 * {@code free} on the nearest whole board pixel.
 */
export function snapToWallGrid(p: Point, free: boolean, shape: GridShape = 'SQUARES'): Point {
  return free ? { x: Math.round(p.x), y: Math.round(p.y) } : gridSnap(shape).point(p.x, p.y);
}

/** {@code p} moved onto the nearest horizontal, vertical or 45° line through {@code from}, on whole board pixels. */
export function lockAngle(from: Point, p: Point): Point {
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step;
  const length = (p.x - from.x) * Math.cos(angle) + (p.y - from.y) * Math.sin(angle);
  return {
    x: Math.round(from.x + Math.cos(angle) * length),
    y: Math.round(from.y + Math.sin(angle) * length),
  };
}

/** How near the end of a line Ctrl snaps to it, in screen pixels. */
export const LINE_END_SNAP_PX = 12;
/** The farthest from a wall's end it catches a point with no key held, in board pixels: a quarter of a square. */
export const CATCH_REACH = GRID_SIZE / 4;
/** Rings what a point snaps to. */
const SNAP_RING_COLOR = 0x4a90d9;

/** What Ctrl snaps a point to: the end of a drawn line, of a wall or door, or of those or a floor's corner. */
export type SnapTarget = 'line' | 'wall' | 'floor';

/**
 * Where a line's, wall's or floor's point lands, and what it snapped to other than the grid. Ctrl (Cmd on a Mac) puts
 * it exactly on the end of a nearby line (wall, floor's corner), before any other snapping. A straight wall's or a door's
 * point does so without a key, where the end is nearer than the grid's point ({@link catchesWallEnds}), so that walls
 * off the grid can be joined; a door's also anywhere along a wall that bends, which the grid has nothing to do with. Alt
 * flips the tool's snapping to the half-square grid, and catches nothing. A point that is not snapped keeps the line from {@code anchor} horizontal, vertical or at 45° while Shift is held; snapping wins
 * when both apply.
 */
export function placedPoint(
  board: BoardContext,
  e: FederatedPointerEvent,
  target: SnapTarget,
  anchor: Point | null,
): { point: Point; snap: Point | null } {
  const { view, viewer } = board;
  const p = view.toBoard(e.global);
  const state = board.state();
  // Nobody sees where a wall that goes all round starts
  const walls = (state?.walls ?? []).filter((w) => w.x1 !== w.x2 || w.y1 !== w.y2);
  const endWithin = (radius: number) =>
    nearestLineEnd(
      target,
      {
        walls,
        strokes: state?.strokes ?? [],
        floors: state?.floors ?? [],
      },
      p,
      radius,
      anchor,
    );
  const reach = LINE_END_SNAP_PX / view.scale;
  const snap = e.ctrlKey || e.metaKey ? endWithin(reach) : null;
  if (snap) {
    return { point: snap, snap };
  }
  const toGrid = snapsToGridByDefault(viewer.tool) !== e.altKey;
  // Shift makes the circle wall an ellipse, and the room tool has no angle to lock
  const locks = viewer.tool !== 'circle-wall' && viewer.tool !== 'room-wall';
  const placed =
    !toGrid && e.shiftKey && anchor && locks
      ? lockAngle(anchor, p)
      : snapToWallGrid(p, !toGrid, viewer.gridShape);
  const point = { x: view.clampX(placed.x), y: view.clampY(placed.y) };
  if (toGrid && catchesWallEnds(viewer.tool)) {
    const near = Math.min(reach, CATCH_REACH);
    const end = endWithin(near);
    const bent = isDoorTool(viewer.tool)
      ? nearestOnWall(
          (state?.walls ?? []).filter((w) => w.kind === 'WALL' && w.bends?.length),
          p,
          near,
        )
      : null;
    if (bent) {
      const on = end ?? { x: hundredth(bent.x), y: hundredth(bent.y) };
      return { point: on, snap: on };
    }
    // An end on the grid's own point is as near as that point: nothing to catch, nor to ring
    if (end && Math.hypot(p.x - end.x, p.y - end.y) < Math.hypot(p.x - point.x, p.y - point.y)) {
      return { point: end, snap: end };
    }
  }
  return { point, snap: null };
}

/** Two decimals, as the server keeps a wall's points. */
function hundredth(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Rings the point the next one will snap to, on top of whatever the preview shows; {@code unit} is a screen pixel. */
export function drawSnapRing(preview: Graphics, snap: Point | null, unit: number): void {
  if (snap) {
    preview.circle(snap.x, snap.y, 8 * unit).stroke({ width: 2 * unit, color: SNAP_RING_COLOR });
  }
}

/**
 * The end of a drawn line (with {@code target} 'wall': of a wall or door, with 'floor': or a floor's corner) within {@code radius} of {@code p},
 * nearest first; never the point being drawn from ({@code anchor}).
 */
export function nearestLineEnd(
  target: SnapTarget,
  board: { walls: readonly Wall[]; strokes: readonly Stroke[]; floors?: readonly Floor[] },
  p: Point,
  radius: number,
  anchor: Point | null,
): Point | null {
  const ends: [number, number][] =
    target !== 'line'
      ? [
          ...board.walls.flatMap((w): [number, number][] => [
            [w.x1, w.y1],
            [w.x2, w.y2],
          ]),
          ...(target === 'floor'
            ? (board.floors ?? []).flatMap((f) =>
                pointsOf(f.points).map((p): [number, number] => [p.x, p.y]),
              )
            : []),
        ]
      : board.strokes.flatMap((s): [number, number][] => {
          const n = s.points.length;
          return [
            [s.points[0], s.points[1]],
            [s.points[n - 2], s.points[n - 1]],
          ];
        });
  let best: Point | null = null;
  let bestDistance = radius;
  for (const [x, y] of ends) {
    if (anchor && Math.hypot(x - anchor.x, y - anchor.y) < 0.5) {
      continue;
    }
    const distance = Math.hypot(p.x - x, p.y - y);
    if (distance <= bestDistance) {
      best = { x, y };
      bestDistance = distance;
    }
  }
  return best;
}

/** The ring of wall segments a circle wall from {@code center} through {@code edge} is built from. */
export function circleOf(center: Point, edge: Point): Segment[] {
  const radius = Math.hypot(edge.x - center.x, edge.y - center.y);
  return circleSegments(center.x, center.y, radius, CIRCLE_SEGMENT_LENGTH);
}

/**
 * The ring of wall segments of an ellipse wall (the circle wall with Shift) around {@code center}, fitting the box from
 * it to {@code corner}: its radii are how far the corner is across and down. Empty when it is flat.
 */
export function ellipseOf(center: Point, corner: Point): Segment[] {
  return ellipseSegments(
    center.x,
    center.y,
    Math.abs(corner.x - center.x),
    Math.abs(corner.y - center.y),
    CIRCLE_SEGMENT_LENGTH,
  );
}
