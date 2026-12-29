import { describe, expect, it } from 'vitest';
import { PLAIN_LAND, travelSite } from '../../testing/travel-map';
import { hexAt, hexCenter, hexCorners, HexShape } from '../core/hexes';
import { LandGrid } from './land-grid';
import { ARCHIPELAGO, SEA } from './land-kinds';
import { placePoint, spotAt } from './site-places';

const plain = () => PLAIN_LAND;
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
    expect(spotAt(grid, plain, [], towards(1, 0.3), 1)).toEqual({ hex: HEX, place: 0 });
    corners.forEach((_, i) =>
      expect(spotAt(grid, plain, [], towards(i, 0.9), 1)).toEqual({ hex: HEX, place: i + 1 }),
    );
    expect(spotAt(grid, plain, [], towards(1, 0.9), 0.4)).toEqual({ hex: HEX, place: 0 });
    expect(spotAt(grid, plain, [], { x: -300, y: -300 }, 1)).toBeNull();
  });

  it('goes to another corner than one a neighbor’s site has', () => {
    const neighbor = grid
      .around(HEX, 1)
      .find(
        (hex) =>
          hex !== HEX &&
          hexCorners(shape, grid.hex(hex)).some(
            (c) => Math.hypot(c.x - corners[2].x, c.y - corners[2].y) < 1,
          ),
      )!;
    const place =
      1 +
      hexCorners(shape, grid.hex(neighbor)).findIndex(
        (c) => Math.hypot(c.x - corners[2].x, c.y - corners[2].y) < 1,
      );
    const spot = spotAt(grid, plain, [travelSite({ hex: neighbor, place })], towards(2, 0.9), 1)!;
    expect(spot.hex).toBe(HEX);
    expect([0, 3]).not.toContain(spot.place);
  });

  it('goes ashore from a corner of water, but stays in the middle of it and out at sea', () => {
    const sea = { ...PLAIN_LAND, terrain: SEA };
    const alone = (hex: number) => (hex === HEX ? sea : PLAIN_LAND);
    const harbor = spotAt(grid, alone, [], towards(2, 0.9), 1)!;
    expect(harbor.hex).not.toBe(HEX);
    const there = hexCorners(shape, grid.hex(harbor.hex))[harbor.place - 1];
    expect(Math.hypot(there.x - corners[2].x, there.y - corners[2].y)).toBeLessThan(1);
    expect(spotAt(grid, alone, [], middle, 1)).toEqual({ hex: HEX, place: 0 });
    expect(spotAt(grid, () => sea, [], towards(2, 0.9), 1)).toEqual({ hex: HEX, place: 3 });
    const islands = (hex: number) => (hex === HEX ? { ...sea, terrain: ARCHIPELAGO } : PLAIN_LAND);
    expect(spotAt(grid, islands, [], towards(2, 0.9), 1)).toEqual({ hex: HEX, place: 3 });
  });
});
