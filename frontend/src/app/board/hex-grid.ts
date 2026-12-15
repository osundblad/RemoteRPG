import { HEX_RADIUS, HEX_ROW, HEX_WIDTH, hexCorners } from '../core/hexes';
import type { GridShape } from '../core/models';
import type { MapRect } from './pixi/pencil';

/**
 * The sides of the hexes of a hex grid in or a hex from {@code area}, cut off at the edge of {@code board}, as
 * [x1, y1, x2, y2] in map pixels. Each side once: every hex gives three sides in a row (from its top corner round to
 * the right for pointy-top hexes, mirrored for flat-top ones), and its neighbours the other three. The sides come row
 * by row, so the same view always gives the same list.
 */
export function hexGridEdges(shape: GridShape, board: MapRect, area: MapRect = board): number[][] {
  // Worked out for pointy-top hexes; flat-top ones are the same mirrored along the diagonal.
  const flat = shape === 'HEX_FLAT';
  const left = (flat ? area.y : area.x) - HEX_WIDTH;
  const top = (flat ? area.x : area.y) - HEX_ROW;
  const right = left + (flat ? area.height : area.width) + 2 * HEX_WIDTH;
  const bottom = top + (flat ? area.width : area.height) + 2 * HEX_ROW;
  const edges: number[][] = [];
  const firstRow = Math.floor((top - HEX_RADIUS) / HEX_ROW);
  const lastRow = Math.ceil((bottom - HEX_RADIUS) / HEX_ROW);
  for (let r = firstRow; r <= lastRow; r++) {
    const firstColumn = Math.floor((left - HEX_WIDTH / 2) / HEX_WIDTH - r / 2);
    const lastColumn = Math.ceil((right - HEX_WIDTH / 2) / HEX_WIDTH - r / 2);
    for (let q = firstColumn; q <= lastColumn; q++) {
      const corners = hexCorners(shape, { q, r });
      for (const [from, to] of OWN_SIDES) {
        const edge = clipped(
          [corners[from].x, corners[from].y, corners[to].x, corners[to].y],
          board,
        );
        if (edge) {
          edges.push(edge);
        }
      }
    }
  }
  return edges;
}

/** The sides a hex draws, by its corners: top left, top right and right for pointy-top hexes. */
const OWN_SIDES = [
  [5, 0],
  [0, 1],
  [1, 2],
] as const;

/** The part of the line [x1, y1, x2, y2] inside {@code rect} (its edges counting as inside), or null for none. */
function clipped(line: readonly number[], rect: MapRect): number[] | null {
  const [x1, y1, x2, y2] = line;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let from = 0;
  let to = 1;
  const sides: [number, number][] = [
    [-dx, x1 - rect.x],
    [dx, rect.x + rect.width - x1],
    [-dy, y1 - rect.y],
    [dy, rect.y + rect.height - y1],
  ];
  for (const [p, q] of sides) {
    if (p === 0) {
      if (q < 0) {
        return null;
      }
    } else if (p < 0) {
      from = Math.max(from, q / p);
    } else {
      to = Math.min(to, q / p);
    }
  }
  if (from >= to) {
    return null;
  }
  return [x1 + dx * from, y1 + dy * from, x1 + dx * to, y1 + dy * to];
}
