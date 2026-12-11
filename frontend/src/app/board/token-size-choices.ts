import type { SquareScale } from '../core/models';
import { sizeText, TOKEN_SIZES } from '../core/token-size';
import type { SegmentOption } from '../ui/segmented-control';
import { lengthText } from './distances';

/**
 * The sizes a token may be, as a segmented control's choices: "½" to "4", each telling on hover how many squares it
 * covers and, when the map's squares have a length, how wide that is ("2 × 2 squares · 3 m across").
 */
export function tokenSizeChoices(square: SquareScale): SegmentOption<number>[] {
  return TOKEN_SIZES.map((size) => {
    const squares =
      size === 0.5 ? '½ square' : size === 1 ? '1 square' : `${size} × ${size} squares`;
    const length = lengthText(size, square);
    return {
      value: size,
      label: squares,
      text: sizeText(size),
      title: length ? `${squares} · ${length} across` : squares,
    };
  });
}
