import { Stroke, Wall } from '../../core/models';
import { circleSegments, Segment } from '../geometry';
import { Point2 } from '../pinch';
import { GRID_SIZE } from './board-context';

/** Walls snap to half squares so they line up with the grid and with each other. */
export const WALL_SNAP = GRID_SIZE / 2;
/** About how long each segment of a circle wall is: half a square. */
const CIRCLE_SEGMENT_LENGTH = GRID_SIZE / 2;

/** {@code p} on the nearest half-square corner, or with {@code free} on the nearest whole board pixel. */
export function snapToWallGrid(p: Point2, free: boolean): Point2 {
  const snap = (v: number) => (free ? Math.round(v) : Math.round(v / WALL_SNAP) * WALL_SNAP);
  return { x: snap(p.x), y: snap(p.y) };
}

/** {@code p} moved onto the nearest horizontal, vertical or 45° line through {@code from}, on whole board pixels. */
export function lockAngle(from: Point2, p: Point2): Point2 {
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step;
  const length = (p.x - from.x) * Math.cos(angle) + (p.y - from.y) * Math.sin(angle);
  return {
    x: Math.round(from.x + Math.cos(angle) * length),
    y: Math.round(from.y + Math.sin(angle) * length),
  };
}

/**
 * The end of a drawn line (with {@code target} 'wall': of a wall or door) within {@code radius} of {@code p},
 * nearest first; never the point being drawn from ({@code anchor}).
 */
export function nearestLineEnd(
  target: 'line' | 'wall',
  board: { walls: readonly Wall[]; strokes: readonly Stroke[] },
  p: Point2,
  radius: number,
  anchor: Point2 | null,
): Point2 | null {
  const ends: [number, number][] =
    target === 'wall'
      ? board.walls.flatMap((w): [number, number][] => [
          [w.x1, w.y1],
          [w.x2, w.y2],
        ])
      : board.strokes.flatMap((s): [number, number][] => {
          const n = s.points.length;
          return [
            [s.points[0], s.points[1]],
            [s.points[n - 2], s.points[n - 1]],
          ];
        });
  let best: Point2 | null = null;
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

/** The ring of wall segments a circle wall from {@code centre} through {@code edge} is built from. */
export function circleOf(centre: Point2, edge: Point2): Segment[] {
  const radius = Math.hypot(edge.x - centre.x, edge.y - centre.y);
  return circleSegments(centre.x, centre.y, radius, CIRCLE_SEGMENT_LENGTH);
}
