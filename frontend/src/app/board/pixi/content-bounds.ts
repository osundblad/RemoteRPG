import { MapObject } from '../../core/models';
import { Bounds } from '../board-growth';
import { boundsOf, pointsOf } from '../floor-geometry';
import type { RenderState } from './board-api';
import { GRID_SIZE, NOTE_HEIGHT, NOTE_WIDTH, TOKEN_RADIUS } from './board-context';

/** Half the width and height of the box around an object as it is turned, in board pixels. */
export function rotatedHalfExtents(object: MapObject): { halfWidth: number; halfHeight: number } {
  const radians = (object.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const w = (object.width * GRID_SIZE) / 2;
  const h = (object.height * GRID_SIZE) / 2;
  return { halfWidth: w * cos + h * sin, halfHeight: w * sin + h * cos };
}

/**
 * The area covered by everything on the board: tokens, notes, objects, walls, drawings, floors and the picture (of its
 * natural size {@code picture}, null while none is shown) as it is scaled and placed. Null when the board is empty.
 */
export function contentBoundsOf(
  state: Pick<
    RenderState,
    | 'tokens'
    | 'notes'
    | 'objects'
    | 'walls'
    | 'strokes'
    | 'floors'
    | 'imageScale'
    | 'imageOffsetX'
    | 'imageOffsetY'
  >,
  picture: { width: number; height: number } | null,
): Bounds | null {
  let bounds: Bounds | null = null;
  const add = (minX: number, minY: number, maxX: number, maxY: number): void => {
    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, minX),
          minY: Math.min(bounds.minY, minY),
          maxX: Math.max(bounds.maxX, maxX),
          maxY: Math.max(bounds.maxY, maxY),
        }
      : { minX, minY, maxX, maxY };
  };
  for (const token of state.tokens) {
    add(
      token.x - TOKEN_RADIUS,
      token.y - TOKEN_RADIUS,
      token.x + TOKEN_RADIUS,
      token.y + TOKEN_RADIUS,
    );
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
    const { halfWidth, halfHeight } = rotatedHalfExtents(object);
    add(object.x - halfWidth, object.y - halfHeight, object.x + halfWidth, object.y + halfHeight);
  }
  for (const wall of state.walls) {
    add(
      Math.min(wall.x1, wall.x2),
      Math.min(wall.y1, wall.y2),
      Math.max(wall.x1, wall.x2),
      Math.max(wall.y1, wall.y2),
    );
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
  if (picture) {
    const x = state.imageOffsetX;
    const y = state.imageOffsetY;
    add(x, y, x + picture.width * state.imageScale, y + picture.height * state.imageScale);
  }
  return bounds;
}
