import { describe, expect, it } from 'vitest';
import { PLAIN_LAND } from '../../testing/travel-map';
import { hexAt, hexCenter, HexShape } from '../core/hexes';
import type { HexLand } from './land';
import { LandGrid, SIDES } from './land-grid';
import { nearestOn, Piece, roadLines, sidePiece, siteRoad } from './road-lines';
import { firstHalf, hasRoad, secondHalf, sideRoadsMeet, wayIn, wholeSide } from './roads';

const HEX = 2 * 8 + 3;
const length = ([a, b]: Piece) => Math.hypot(a.x - b.x, a.y - b.y);

/** The numbers of all the hexes. */
const all = (grid: LandGrid) => Array.from({ length: grid.size }, (_, hex) => hex);

describe.each<HexShape>(['HEX_FLAT', 'HEX_POINTY'])('roads on a %s map', (shape) => {
  const grid = new LandGrid(shape, 8, 6);
  const land = (hexes: Record<number, Partial<HexLand>>) => (index: number) => ({
    ...PLAIN_LAND,
    ...hexes[index],
  });

  it('run along a side inside their own hex, near the neighbor past it', () => {
    for (let side = 0; side < SIDES; side++) {
      const next = grid.next(HEX, side);
      expect(grid.sideTo(HEX, next)).toBe(side);
      const [a, b] = sidePiece(grid, HEX, side);
      const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      expect(grid.index(hexAt(shape, middle.x, middle.y))).toBe(HEX);
      const away = (hex: number) => {
        const { x, y } = hexCenter(shape, grid.hex(hex));
        return Math.hypot(x - middle.x, y - middle.y);
      };
      const nearest = Array.from({ length: SIDES }, (_, s) => grid.next(HEX, s)).sort(
        (one, other) => away(one) - away(other),
      )[0];
      expect(nearest).toBe(next);
    }
  });

  it('meet at each corner across the side between two hexes, by a short piece', () => {
    for (let side = 0; side < SIDES; side++) {
      const next = grid.next(HEX, side);
      const both = land({
        [HEX]: { sideRoads: wholeSide(side) },
        [next]: { sideRoads: wholeSide((side + 3) % SIDES) },
      });
      expect(sideRoadsMeet(grid, both, HEX, next, side)).toHaveLength(2);
      expect(hasRoad(grid, both, HEX, next)).toBe(true);
      const { pieces, bridges } = roadLines(grid, both, all(grid));
      expect(pieces).toHaveLength(4);
      expect(pieces.map(length).filter((long) => long < 20)).toHaveLength(2);
      expect(bridges).toHaveLength(0);
    }
  });

  it('go over a river that runs across them, by a bridge, but not over one they follow', () => {
    const next = grid.next(HEX, 0);
    const river = grid.between(HEX, next, 'river')!;
    const across = land({
      [HEX]: { sideRoads: wholeSide(1), lines: river.bit },
      [next]: { sideRoads: wholeSide(2) },
    });
    expect(river.index).toBe(HEX);
    expect(hasRoad(grid, across, HEX, next)).toBe(true);
    expect(roadLines(grid, across, all(grid)).bridges).toHaveLength(1);

    const along = land({
      [HEX]: { sideRoads: wholeSide(0), lines: river.bit },
      [next]: { sideRoads: wholeSide(3) },
    });
    expect(hasRoad(grid, along, HEX, next)).toBe(false);
    expect(roadLines(grid, along, all(grid)).bridges).toHaveLength(0);
  });

  it('run from a corner in to the middle, where those through the hexes are', () => {
    const inside = land({ [HEX]: { sideRoads: wayIn(2) } });
    const { pieces } = roadLines(grid, inside, all(grid));
    expect(pieces).toHaveLength(1);
    const middle = hexCenter(shape, grid.hex(HEX));
    expect(nearestOn(pieces[0], middle).away).toBeCloseTo(0);
    expect(length(pieces[0])).toBeGreaterThan(30);
    expect(siteRoad(grid, inside, { hex: HEX, place: 0 })).toBeNull();
  });

  it('stop halfway along a side, where one through the hexes crosses it', () => {
    const next = grid.next(HEX, 1);
    const through = grid.between(HEX, next, 'road')!.bit;
    for (const half of [firstHalf(1), secondHalf(1)]) {
      const { pieces } = roadLines(
        grid,
        land({ [HEX]: { sideRoads: half | wayIn(half === firstHalf(1) ? 2 : 3), lines: through } }),
        all(grid),
      );
      const [road, side] = pieces.sort((a, b) => length(b) - length(a)).filter((_, i) => i !== 1);
      expect(length(side)).toBeCloseTo(length(sidePiece(grid, HEX, 1)) / 2);
      expect(Math.min(...side.map((end) => nearestOn(road, end).away))).toBeCloseTo(0);
    }
  });

  it('meet from the middle of one hex to that of the next, at the corner both go to', () => {
    const next = grid.next(HEX, 0);
    const both = land({ [HEX]: { sideRoads: wayIn(2) }, [next]: { sideRoads: wayIn(4) } });
    expect(sideRoadsMeet(grid, both, HEX, next, 0)).toEqual([2]);
    expect(hasRoad(grid, both, next, HEX)).toBe(true);
    const apart = land({ [HEX]: { sideRoads: wayIn(2) }, [next]: { sideRoads: wayIn(5) } });
    expect(hasRoad(grid, apart, HEX, next)).toBe(false);
  });

  it('go from middle to middle over a river by a bridge', () => {
    const next = grid.next(HEX, 1);
    const bits = grid.between(HEX, next, 'river')!.bit | grid.between(HEX, next, 'road')!.bit;
    const { pieces, bridges } = roadLines(grid, land({ [HEX]: { lines: bits } }), all(grid));
    expect(pieces).toHaveLength(1);
    expect(bridges).toHaveLength(1);
    expect(nearestOn(pieces[0], bridges[0].at).away).toBeCloseTo(0);
  });

  it('are joined with the site of their hex, unless it stands on one', () => {
    const next = grid.next(HEX, 1);
    const through = land({ [HEX]: { lines: grid.between(HEX, next, 'road')!.bit } });
    expect(siteRoad(grid, through, { hex: HEX, place: 0 })).toBeNull();
    expect(siteRoad(grid, land({}), { hex: HEX, place: 2 })).toBeNull();
    const far = [1, 2, 3, 4, 5, 6].map((place) => siteRoad(grid, through, { hex: HEX, place }));
    expect(far.filter((piece) => piece && length(piece) > 10).length).toBeGreaterThan(3);
    const side = land({ [HEX]: { sideRoads: wholeSide(0) } });
    expect(siteRoad(grid, side, { hex: HEX, place: 0 })).not.toBeNull();
  });
});
