import type { Point } from '../../core/point';

/** Turning a token or object by dragging is free; with Alt held it snaps to this many degrees. */
export const ROTATE_SNAP_DEGREES = 15;

/** An angle in degrees as 0 (inclusive) to 360 (exclusive). */
export function normalizeDegrees(degrees: number): number {
  const normalized = degrees % 360;
  // + 0 turns -0 (from -360, say) into 0.
  return normalized < 0 ? normalized + 360 : normalized + 0;
}

/** The direction of {@code pointer} from {@code center}, in degrees clockwise from straight up. */
export function angleFrom(center: Point, pointer: Point): number {
  return (Math.atan2(pointer.y - center.y, pointer.x - center.x) * 180) / Math.PI + 90;
}

/**
 * Where a turn has got to: the rotation it {@code start}ed from, turned by as much as the pointer has gone round the
 * center since it was grabbed (at the angle {@code grab}; it is at {@code pointer} now). In steps of
 * {@link ROTATE_SNAP_DEGREES} with {@code snap}; to a hundredth of a degree, from 0 to 360.
 */
export function turnedAngle(start: number, grab: number, pointer: number, snap: boolean): number {
  let angle = start + pointer - grab;
  if (snap) {
    angle = Math.round(angle / ROTATE_SNAP_DEGREES) * ROTATE_SNAP_DEGREES;
  }
  return normalizeDegrees(Math.round(angle * 100) / 100);
}
