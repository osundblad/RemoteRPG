import { describe, expect, it } from 'vitest';
import { footprintCentres, footprintSquares, sizeOf, sizeText, TOKEN_SIZES } from './token-size';

describe('token sizes', () => {
  it('are ½ to 4 squares across, 1 for a token from before sizes', () => {
    expect(TOKEN_SIZES).toEqual([0.5, 1, 2, 3, 4]);
    expect(sizeOf({})).toBe(1);
    expect(sizeOf({ size: 3 })).toBe(3);
    expect(sizeText(0.5)).toBe('½');
    expect(sizeText(4)).toBe('4');
  });

  it('take whole squares, a ½ token still its one', () => {
    expect(TOKEN_SIZES.map(footprintSquares)).toEqual([1, 1, 2, 3, 4]);
  });

  it('are looked at in the middle of each square of the footprint, a token of one square in its own', () => {
    expect(footprintCentres(105, 35, 1, 70)).toEqual([{ x: 105, y: 35 }]);
    expect(footprintCentres(105, 35, 0.5, 70)).toEqual([{ x: 105, y: 35 }]);
    // A 2 by 2 token on the grid corner (140, 70) covers the squares from (70, 0) to (210, 140).
    expect(footprintCentres(140, 70, 2, 70)).toEqual([
      { x: 105, y: 35 },
      { x: 105, y: 105 },
      { x: 175, y: 35 },
      { x: 175, y: 105 },
    ]);
    expect(footprintCentres(105, 105, 3, 70)).toHaveLength(9);
  });
});
