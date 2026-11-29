import { Stroke, Wall } from '../../core/models';
import { distanceToPolyline, distanceToSegment, Segment, wallPieceAt } from '../geometry';
import { Point2 } from '../pinch';

/** The first door, secret door or window within {@code slack} (board pixels) of {@code p}, if any. */
export function doorAt(walls: readonly Wall[], p: Point2, slack: number): Wall | undefined {
  return walls.find(
    (w) => w.kind !== 'WALL' && distanceToSegment(p.x, p.y, w.x1, w.y1, w.x2, w.y2) <= slack,
  );
}

/**
 * The wall, door or window nearest to {@code p} within {@code slack} of it (or of the edge of a wall drawn
 * {@code halfWidth} either side of its line), for the wall select tool; undefined when none is that near.
 */
export function wallAt(
  walls: readonly Wall[],
  p: Point2,
  slack: number,
  halfWidth: (wall: Wall) => number,
): Wall | undefined {
  let nearest: { wall: Wall; distance: number } | undefined;
  for (const wall of walls) {
    const distance =
      distanceToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2) - halfWidth(wall);
    if (distance <= slack && (!nearest || distance < nearest.distance)) {
      nearest = { wall, distance };
    }
  }
  return nearest?.wall;
}

/** A rectangle on the board, its sides in board pixels. */
export interface BoardRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The walls, doors and windows of which any part lies in {@code rect}, for a box drawn with the wall select tool. */
export function wallsTouching(walls: readonly Wall[], rect: BoardRect): Wall[] {
  return walls.filter((wall) => segmentTouches(wall, rect));
}

/** Whether any part of the segment lies in the rectangle (Liang–Barsky: what is left of it, clipped to each side). */
function segmentTouches(
  { x1, y1, x2, y2 }: Segment,
  { left, top, right, bottom }: BoardRect,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let from = 0;
  let to = 1;
  for (const [p, q] of [
    [-dx, x1 - left],
    [dx, right - x1],
    [-dy, y1 - top],
    [dy, bottom - y1],
  ]) {
    if (p === 0) {
      if (q < 0) {
        return false;
      }
      continue;
    }
    const r = q / p;
    if (p < 0) {
      from = Math.max(from, r);
    } else {
      to = Math.min(to, r);
    }
    if (from > to) {
      return false;
    }
  }
  return true;
}

/**
 * What the wall eraser takes at {@code p}: every wall, door and window within {@code slack} of it (or of the edge of
 * a wall drawn {@code halfWidth} either side of its line), whole. With {@code piece} (the part eraser) only the nearest
 * plain wall, and of that only the stretch between the walls crossing it (doors and windows are left alone). Walls in
 * {@code skip} (asked to be removed already) are passed over.
 */
export function wallsToErase(
  walls: readonly Wall[],
  p: Point2,
  slack: number,
  piece: boolean,
  skip: ReadonlySet<string>,
  halfWidth: (wall: Wall) => number = () => 0,
): { wall: Wall; segment: Segment }[] {
  const near = walls
    .filter((w) => !skip.has(w.id))
    .map((wall) => ({
      wall,
      distance: distanceToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2),
    }))
    .filter(({ wall, distance }) => distance <= slack + halfWidth(wall));
  if (!piece) {
    return near.map(({ wall }) => ({ wall, segment: wall }));
  }
  const nearest = near
    .filter(({ wall }) => wall.kind === 'WALL')
    .sort((a, b) => a.distance - b.distance)[0]?.wall;
  if (!nearest) {
    return [];
  }
  const others = walls.filter((w) => w.id !== nearest.id);
  return [{ wall: nearest, segment: wallPieceAt(nearest, others, p.x, p.y) }];
}

/**
 * The drawing nearest to {@code p} within {@code slack} of its edge (as wide as it is drawn) of those the viewer may
 * change ({@link mayErase}), for the line select tool; undefined when none is that near.
 */
export function strokeAt(
  strokes: readonly Stroke[],
  p: Point2,
  slack: number,
  isGm: boolean,
): Stroke | undefined {
  let nearest: { stroke: Stroke; distance: number } | undefined;
  for (const stroke of strokes) {
    if (!mayErase(stroke, isGm)) {
      continue;
    }
    const distance = distanceToPolyline(p.x, p.y, stroke.points) - stroke.width / 2;
    if (distance <= slack && (!nearest || distance < nearest.distance)) {
      nearest = { stroke, distance };
    }
  }
  return nearest?.stroke;
}

/** The drawings the viewer may change with any part in {@code rect}, for a box drawn with the line select tool. */
export function strokesTouching(
  strokes: readonly Stroke[],
  rect: BoardRect,
  isGm: boolean,
): Stroke[] {
  return strokes.filter((stroke) => {
    if (!mayErase(stroke, isGm)) {
      return false;
    }
    const p = stroke.points;
    if (p.length === 2) {
      return segmentTouches({ x1: p[0], y1: p[1], x2: p[0], y2: p[1] }, rect);
    }
    for (let i = 0; i + 3 < p.length; i += 2) {
      if (segmentTouches({ x1: p[i], y1: p[i + 1], x2: p[i + 2], y2: p[i + 3] }, rect)) {
        return true;
      }
    }
    return false;
  });
}

/** Whether the eraser may take a drawing, or parts of it: players only erase drawings made by players. */
export function mayErase(stroke: Stroke, isGm: boolean): boolean {
  return isGm || stroke.playerDrawn;
}

/**
 * The drawings the eraser takes at {@code p}: those a ring of {@code radius} around it touches, of those
 * {@code erasable} allows. Players only erase drawings made by players.
 */
export function strokesToErase(
  strokes: readonly Stroke[],
  p: Point2,
  radius: number,
  isGm: boolean,
  erasable: (id: string) => boolean,
): Stroke[] {
  return strokes.filter(
    (stroke) =>
      erasable(stroke.id) &&
      mayErase(stroke, isGm) &&
      distanceToPolyline(p.x, p.y, stroke.points) <= stroke.width / 2 + radius,
  );
}
