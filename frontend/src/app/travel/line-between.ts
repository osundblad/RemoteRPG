import { Hex, hexCenter, hexCorners, HexShape } from '../core/hexes';
import { LandGrid, LineKind } from './land-grid';
import type { Piece } from './road-lines';

/** Where a river between two neighbors runs, along the side they share, or a road, from middle to middle. */
export function lineBetween(grid: LandGrid, a: number, b: number, kind: LineKind): Piece {
  return kind === 'road'
    ? [hexCenter(grid.shape, grid.hex(a)), hexCenter(grid.shape, grid.hex(b))]
    : sideBetween(grid.shape, grid.hex(a), grid.hex(b));
}

/** The side two neighboring hexes share, by its ends. */
export function sideBetween(shape: HexShape, a: Hex, b: Hex): Piece {
  const from = hexCenter(shape, a);
  const to = hexCenter(shape, b);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const [first, second] = hexCorners(shape, a)
    .map((corner) => ({ corner, away: Math.hypot(corner.x - middle.x, corner.y - middle.y) }))
    .sort((c, d) => c.away - d.away);
  return [first.corner, second.corner];
}
