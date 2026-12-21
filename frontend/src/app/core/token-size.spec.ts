import { describe, expect, it } from 'vitest';
import { hexCenter, hexFootprint, nearestHexCorner } from './hexes';
import { footprintCenters, footprintSquares, sizeOf, sizeText, TOKEN_SIZES } from './token-size';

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
    expect(footprintCenters(105, 35, 1, 70)).toEqual([{ x: 105, y: 35 }]);
    expect(footprintCenters(105, 35, 0.5, 70)).toEqual([{ x: 105, y: 35 }]);
    // A 2 by 2 token on the grid corner (140, 70) covers the squares from (70, 0) to (210, 140).
    expect(footprintCenters(140, 70, 2, 70)).toEqual([
      { x: 105, y: 35 },
      { x: 105, y: 105 },
      { x: 175, y: 35 },
      { x: 175, y: 105 },
    ]);
    expect(footprintCenters(105, 105, 3, 70)).toHaveLength(9);
  });

  it('on hexes looks at the middles of the hexes a token takes, moved along with it off them, as the server does', () => {
    const corner = nearestHexCorner('HEX_POINTY', 300, 300);
    const three = footprintCenters(corner.x, corner.y, 2, 70, 'HEX_POINTY');
    const middles = hexFootprint('HEX_POINTY', corner.x, corner.y, 2).map((h) =>
      hexCenter('HEX_POINTY', h),
    );
    expect(three).toHaveLength(3);
    three.forEach((c, i) => {
      expect(c.x).toBeCloseTo(middles[i].x, 9);
      expect(c.y).toBeCloseTo(middles[i].y, 9);
    });
    const middle = hexCenter('HEX_FLAT', { q: 2, r: 1 });
    expect(footprintCenters(middle.x, middle.y, 1, 70, 'HEX_FLAT')).toEqual([middle]);
    expect(footprintCenters(middle.x + 10, middle.y - 5, 3, 70, 'HEX_FLAT')).toHaveLength(7);
    expect(footprintCenters(middle.x + 10, middle.y - 5, 3, 70, 'HEX_FLAT')).toContainEqual({
      x: middle.x + 10,
      y: middle.y - 5,
    });
  });
});
