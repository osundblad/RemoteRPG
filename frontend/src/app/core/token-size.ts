import { hexCentre, hexFootprint, hexSpot, isHexes } from './hexes';
import type { GridShape, Token } from './models';

/** How many squares across a PC or NPC token may be (as TokenSize on the server), the default 1 among them. */
export const TOKEN_SIZES = [0.5, 1, 2, 3, 4] as const;

/** A token's size, in squares across: 1 for one from before tokens had sizes. */
export function sizeOf(token: Pick<Token, 'size'>): number {
  return token.size ?? 1;
}

/** How many squares across a token's footprint is: a ½ token still takes its one square. */
export function footprintSquares(size: number): number {
  return Math.max(1, size);
}

/**
 * The center of each square of the footprint of a token of this size centered at (x, y), {@code square} pixels wide:
 * the token's own center for one of a square. On hexes the middles of the hexes it would take where it would land
 * ({@link hexFootprint}), moved along with it when it is not on them. What the players' fog looks at, as the server
 * does.
 */
export function footprintCentres(
  x: number,
  y: number,
  size: number,
  square: number,
  shape: GridShape = 'SQUARES',
): { x: number; y: number }[] {
  if (isHexes(shape)) {
    const spot = hexSpot(shape, x, y, size);
    return hexFootprint(shape, x, y, size).map((hex) => {
      const middle = hexCentre(shape, hex);
      return { x: x + middle.x - spot.x, y: y + middle.y - spot.y };
    });
  }
  const across = footprintSquares(size);
  const first = (-(across - 1) / 2) * square;
  const centres: { x: number; y: number }[] = [];
  for (let i = 0; i < across; i++) {
    for (let j = 0; j < across; j++) {
      centres.push({ x: x + first + i * square, y: y + first + j * square });
    }
  }
  return centres;
}

/** How a size reads: "½" for half a square, else the number. */
export function sizeText(size: number): string {
  return size === 0.5 ? '½' : String(size);
}
