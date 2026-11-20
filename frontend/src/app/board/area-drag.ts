import { PlacementArea } from '../core/models';
import { SQUARE_PX } from './board-growth';

/** What part of a placement area is dragged: the whole of it, or one of its corners to resize it. */
export type AreaGrip = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** The board an area must stay on. */
interface Board {
  originX: number;
  originY: number;
  worldWidth: number;
  worldHeight: number;
}

/**
 * The area after dragging {@code grip} by ({@code dx}, {@code dy}) board pixels from where it was at the start: moved
 * whole, or resized from a corner while the opposite corner stays. Its edges snap to the board's squares, it is at
 * least a square each way, and it stays on the board.
 */
export function draggedArea(
  start: PlacementArea,
  grip: AreaGrip,
  dx: number,
  dy: number,
  board: Board,
): PlacementArea {
  const minX = board.originX;
  const minY = board.originY;
  const maxX = board.originX + board.worldWidth;
  const maxY = board.originY + board.worldHeight;
  const snapX = (x: number) => minX + Math.round((x - minX) / SQUARE_PX) * SQUARE_PX;
  const snapY = (y: number) => minY + Math.round((y - minY) / SQUARE_PX) * SQUARE_PX;
  if (grip === 'move') {
    const width = Math.min(start.width, board.worldWidth);
    const height = Math.min(start.height, board.worldHeight);
    return {
      x: clamp(snapX(start.x + dx), minX, maxX - width),
      y: clamp(snapY(start.y + dy), minY, maxY - height),
      width,
      height,
    };
  }
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (grip === 'nw' || grip === 'sw') {
    left = clamp(snapX(left + dx), minX, right - SQUARE_PX);
  } else {
    right = clamp(snapX(right + dx), left + SQUARE_PX, maxX);
  }
  if (grip === 'nw' || grip === 'ne') {
    top = clamp(snapY(top + dy), minY, bottom - SQUARE_PX);
  } else {
    bottom = clamp(snapY(bottom + dy), top + SQUARE_PX, maxY);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
