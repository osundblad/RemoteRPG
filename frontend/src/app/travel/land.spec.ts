import { describe, expect, it } from 'vitest';
import { PLAIN_LAND, travelMap } from '../../testing/travel-map';
import { hexNeighbors, HexShape } from '../core/hexes';
import { FOREST, heightOf, HILLS, SEA } from './land-kinds';
import { hexesOf, Land, unpainted, USUAL_HEIGHT } from './land';
import { LandGrid } from './land-grid';

const SHAPES: readonly HexShape[] = ['HEX_FLAT', 'HEX_POINTY'];

describe('LandGrid', () => {
  it.each(SHAPES)('numbers the hexes row by row and finds them again (%s)', (shape) => {
    const grid = new LandGrid(shape, 8, 6);
    for (let index = 0; index < grid.size; index++) {
      expect(grid.index(grid.hex(index))).toBe(index);
    }
    expect(grid.index({ q: -1, r: 0 })).toBe(-1);
    expect(grid.index({ q: 0, r: 8 })).toBe(-1);
  });

  // The same hexes as the server's TravelGridTests has, so that both sides mean the same by a number.
  it('has the hex below in the next row, whichever way the hexes lie', () => {
    expect(new LandGrid('HEX_FLAT', 8, 6).hex(9)).toEqual({ q: 1, r: 1 });
    expect(new LandGrid('HEX_POINTY', 8, 6).hex(17)).toEqual({ q: 0, r: 2 });
  });

  it.each(SHAPES)('keeps what lies between two neighbors in one of them (%s)', (shape) => {
    const grid = new LandGrid(shape, 8, 6);
    const middle = 2 * 8 + 3;
    const places = hexNeighbors(grid.hex(middle)).map((hex) => {
      const next = grid.index(hex);
      const place = grid.between(middle, next, 'river');
      expect(place).toEqual(grid.between(next, middle, 'river'));
      expect(grid.between(middle, next, 'road')).toEqual({
        index: place!.index,
        bit: place!.bit << 3,
      });
      return `${place!.index}/${place!.bit}`;
    });
    expect(new Set(places).size).toBe(6);
    expect(grid.between(0, 5, 'river')).toBeNull();
  });
});

describe('Land', () => {
  it('reads the layers, heights below the sea too', () => {
    const land = Land.of(
      travelMap({ 3: { terrain: SEA, altitude: -20 }, 4: { altitude: 750, lines: 0b100001 } }),
    );
    expect(land.at(3)).toEqual({ ...PLAIN_LAND, terrain: SEA, altitude: -20 });
    expect(land.at(4)).toEqual({ ...PLAIN_LAND, altitude: 750, lines: 0b100001 });
    expect(land.at(5)).toEqual(PLAIN_LAND);
  });

  it('gives a hex the usual height of its terrain unless it has one of its own', () => {
    expect(heightOf({ terrain: HILLS, altitude: USUAL_HEIGHT })).toBe(400);
    expect(heightOf({ terrain: HILLS, altitude: 900 })).toBe(900);
  });

  it('paints the layers given, leaving the others and the map it was given', () => {
    const before = travelMap({ 5: { vegetation: FOREST } });
    const after = Land.painted(
      before,
      hexesOf(new Map([[5, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']),
    );

    expect(Land.of(after).at(5)).toEqual({ ...PLAIN_LAND, terrain: HILLS, vegetation: FOREST });
    expect(after.vegetation).toBe(before.vegetation);
    expect(Land.of(before).at(5).terrain).toBe(PLAIN_LAND.terrain);
    // What it says of itself is what it was painted with.
    expect(Land.of({ ...after }).at(5)).toEqual(Land.of(after).at(5));
  });

  it('knows what takes a painting back', () => {
    const before = travelMap({ 5: { altitude: 750 } });
    const paint = hexesOf(new Map([[5, { ...PLAIN_LAND, altitude: -3 }]]), ['altitude']);
    const back = unpainted(before, paint);

    expect(Object.keys(back)).toEqual(['hexes', 'altitude']);
    expect(Land.painted(Land.painted(before, paint), back)).toEqual(before);
  });

  it('fits the painting of a whole map of the largest size in one message to the server', () => {
    const all = new Map(Array.from({ length: 10_000 }, (_, i) => [i, PLAIN_LAND] as const));
    const command = JSON.stringify(hexesOf(all, ['terrain', 'vegetation']));
    expect(command.length).toBeLessThan(120 * 1024); // its MAX_MESSAGE is 128 KB
  });
});
