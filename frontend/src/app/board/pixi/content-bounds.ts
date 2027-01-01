import { wallPoints } from '../../core/walls';
import type { BoardBox } from '../rect';
import { boundsOf, pointsOf } from '../floor-geometry';
import { rotatedHalfExtents } from '../object-footprint';
import type { RenderState } from './board-api';
import { GRID_SIZE, NOTE_HEIGHT, NOTE_WIDTH, tokenRadius } from './board-context';

/**
 * The area covered by everything placed on the board, for Fit to content: tokens, notes, objects, walls, drawings and
 * floors. Not the map's picture: it is the background, which the board's edge cuts off where it reaches past it. Null
 * when nothing is on the board.
 */
export function contentBoundsOf(
  state: Pick<RenderState, 'tokens' | 'notes' | 'objects' | 'walls' | 'strokes' | 'floors'>,
): BoardBox | null {
  let bounds: BoardBox | null = null;
  const add = (left: number, top: number, right: number, bottom: number): void => {
    bounds = bounds
      ? {
          left: Math.min(bounds.left, left),
          top: Math.min(bounds.top, top),
          right: Math.max(bounds.right, right),
          bottom: Math.max(bounds.bottom, bottom),
        }
      : { left, top, right, bottom };
  };
  for (const token of state.tokens) {
    const radius = tokenRadius(token.size);
    add(token.x - radius, token.y - radius, token.x + radius, token.y + radius);
  }
  for (const note of state.notes) {
    add(
      note.x - NOTE_WIDTH / 2,
      note.y - NOTE_HEIGHT / 2,
      note.x + NOTE_WIDTH / 2,
      note.y + NOTE_HEIGHT / 2,
    );
  }
  for (const object of state.objects) {
    const { halfWidth, halfHeight } = rotatedHalfExtents(object, GRID_SIZE);
    add(object.x - halfWidth, object.y - halfHeight, object.x + halfWidth, object.y + halfHeight);
  }
  for (const wall of state.walls) {
    const points = wallPoints(wall);
    for (let i = 0; i < points.length; i += 2) {
      add(points[i], points[i + 1], points[i], points[i + 1]);
    }
  }
  for (const stroke of state.strokes) {
    for (let i = 0; i + 1 < stroke.points.length; i += 2) {
      add(stroke.points[i], stroke.points[i + 1], stroke.points[i], stroke.points[i + 1]);
    }
  }
  for (const floor of state.floors) {
    const { left, top, width, height } = boundsOf(pointsOf(floor.points));
    add(left, top, left + width, top + height);
  }
  return bounds;
}
