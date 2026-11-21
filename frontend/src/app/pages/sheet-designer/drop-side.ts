import { DropSide } from '../../core/sheet-layout';

/** How near an edge, as a part of the component's size, the pointer is to drop beside it rather than into a box. */
export const EDGE = 0.25;

/**
 * Where a dragged component goes when dropped at (x, y) over a component taking up {@code rect}: beside it on the
 * nearest edge, or into it when it is a box and the pointer is away from its edges (always for the sheet itself).
 */
export function dropSideAt(
  x: number,
  y: number,
  rect: { left: number; top: number; width: number; height: number },
  isBox: boolean,
  isSheet: boolean,
): DropSide {
  if (isSheet) {
    return 'inside';
  }
  const fx = rect.width ? (x - rect.left) / rect.width : 0.5;
  const fy = rect.height ? (y - rect.top) / rect.height : 0.5;
  const distances: [DropSide, number][] = [
    ['left', fx],
    ['right', 1 - fx],
    ['top', fy],
    ['bottom', 1 - fy],
  ];
  const [side, distance] = distances.reduce((best, d) => (d[1] < best[1] ? d : best));
  return isBox && distance > EDGE ? 'inside' : side;
}
