/** A point on the screen (canvas pixels) or the board (board pixels). */
export interface Point2 {
  x: number;
  y: number;
}

/** Where a pinch began: how far apart the two fingers were, the board point between them, and the zoom then. */
export interface PinchStart {
  distance: number;
  /** The board point between the fingers when the pinch began; it stays between them as they move. */
  boardPoint: Point2;
  scale: number;
}

/** The view a pinch gives: the zoom, and where the board's origin is on the screen. */
export interface PinchView {
  scale: number;
  x: number;
  y: number;
}

/** The distance between two fingers and the point halfway between them. */
export function fingers(a: Point2, b: Point2): { distance: number; middle: Point2 } {
  return {
    distance: Math.hypot(a.x - b.x, a.y - b.y),
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  };
}

/**
 * The view while two fingers pinch: zoomed by how much farther apart (or closer) they are than when the pinch began,
 * within {@code min} and {@code max}, with the board point that was between them staying between them, so moving the
 * fingers together also pans.
 */
export function pinchView(
  start: PinchStart,
  distance: number,
  middle: Point2,
  min: number,
  max: number,
): PinchView {
  const ratio = start.distance > 0 ? distance / start.distance : 1;
  const scale = Math.min(max, Math.max(min, start.scale * ratio));
  return {
    scale,
    x: middle.x - start.boardPoint.x * scale,
    y: middle.y - start.boardPoint.y * scale,
  };
}
