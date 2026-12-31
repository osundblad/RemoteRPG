import { describe, expect, it } from 'vitest';
import { hexAt, hexCenter, hexCorners, HexShape } from '../core/hexes';
import { LandGrid } from './land-grid';
import { placePoint, spotAt } from './site-places';

const HEX = 2 * 8 + 3;

describe.each<HexShape>(['HEX_FLAT', 'HEX_POINTY'])('a site on a %s map', (shape) => {
  const grid = new LandGrid(shape, 8, 6);
  const middle = hexCenter(shape, grid.hex(HEX));
  const corners = hexCorners(shape, grid.hex(HEX));
  const towards = (corner: number, part: number) => ({
    x: middle.x + (corners[corner].x - middle.x) * part,
    y: middle.y + (corners[corner].y - middle.y) * part,
  });

  it('stands in the middle, or inside its own hex near the corner', () => {
    expect(placePoint(shape, grid.hex(HEX), 0)).toEqual(middle);
    for (let place = 1; place <= 6; place++) {
      const { x, y } = placePoint(shape, grid.hex(HEX), place);
      expect(grid.index(hexAt(shape, x, y))).toBe(HEX);
      expect({ x, y }).not.toEqual(middle);
    }
  });

  it('goes to the middle, or the corner pointed at', () => {
    expect(spotAt(grid, towards(1, 0.3), 1)).toEqual({ hex: HEX, place: 0 });
    corners.forEach((_, i) =>
      expect(spotAt(grid, towards(i, 0.9), 1)).toEqual({ hex: HEX, place: i + 1 }),
    );
    expect(spotAt(grid, towards(1, 0.9), 0.4)).toEqual({ hex: HEX, place: 0 });
    expect(spotAt(grid, { x: -300, y: -300 }, 1)).toBeNull();
  });

  it('reaches every corner, whichever of its hexes is pointed at', () => {
    for (const hex of grid.around(HEX, 1)) {
      const center = hexCenter(shape, grid.hex(hex));
      hexCorners(shape, grid.hex(hex)).forEach((corner, i) => {
        const near = {
          x: center.x + (corner.x - center.x) * 0.95,
          y: center.y + (corner.y - center.y) * 0.95,
        };
        expect(spotAt(grid, near, 1)).toEqual({ hex, place: i + 1 });
      });
    }
  });
});
