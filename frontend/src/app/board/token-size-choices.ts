import { hexFootprint, hexSpot, isHexes } from '../core/hexes';
import type { GridShape, SquareScale } from '../core/models';
import { sizeText, TOKEN_SIZES } from '../core/token-size';
import type { SegmentOption } from '../ui/segmented-control';
import { lengthText } from './distances';

/** For choosing a size where no map gives the squares a length, as in a party. */
export const NO_SCALE: SquareScale = { size: 1, unit: '' };

/**
 * The sizes a token may be, as a segmented control's choices: "½" to "4", each telling on hover how many squares it
 * covers and, when the map's squares have a length, how wide that is ("2 × 2 squares · 3 m across"). On a hex map the
 * hexes it takes: 1, 3, 7 or 12 ("3 hexes · 3 m across").
 */
export function tokenSizeChoices(
  square: SquareScale,
  shape: GridShape = 'SQUARES',
): SegmentOption<number>[] {
  return TOKEN_SIZES.map((size) => {
    const squares = isHexes(shape)
      ? hexesText(shape, size)
      : size === 0.5
        ? '½ square'
        : size === 1
          ? '1 square'
          : `${size} × ${size} squares`;
    const length = lengthText(size, square);
    return {
      value: size,
      label: squares,
      text: sizeText(size),
      title: length ? `${squares} · ${length} across` : squares,
    };
  });
}

/** How many hexes a token of this size takes on a hex map, in words: "½ hex", "1 hex", "3 hexes". */
function hexesText(shape: GridShape, size: number): string {
  if (size === 0.5) {
    return '½ hex';
  }
  const spot = hexSpot(shape, 0, 0, size);
  const hexes = hexFootprint(shape, spot.x, spot.y, size).length;
  return hexes === 1 ? '1 hex' : `${hexes} hexes`;
}
