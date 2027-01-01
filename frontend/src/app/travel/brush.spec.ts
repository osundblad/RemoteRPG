import { describe, expect, it } from 'vitest';
import { PLAIN_LAND } from '../../testing/travel-map';
import {
  alike,
  bareLand,
  Brush,
  erased,
  FIRST_BRUSH,
  LAYERS,
  painted,
  PaintWhat,
  pickedUp,
} from './brush';
import {
  ARCHIPELAGO,
  FOREST,
  HILLS,
  LAKE,
  NO_VEGETATION,
  PLAIN,
  REEF,
  SEA,
  SHALLOWS,
} from './land-kinds';
import { LandGrid } from './land-grid';
import { hexesOf, USUAL_HEIGHT } from './land';

const brush = (fields: Partial<Brush>): Brush => ({ ...FIRST_BRUSH, ...fields });

describe('painted', () => {
  it('paints terrain and vegetation together, leaving either as it is when asked', () => {
    const wood = { ...PLAIN_LAND, vegetation: FOREST };
    expect(painted(wood, brush({ terrain: HILLS, vegetation: null }))).toEqual({
      ...wood,
      terrain: HILLS,
    });
    expect(painted(PLAIN_LAND, brush({ terrain: null, vegetation: FOREST }))).toEqual(wood);
  });

  it('lets nothing grow on water, painted or already there', () => {
    const wood = { ...PLAIN_LAND, vegetation: FOREST };
    expect(painted(wood, brush({ terrain: SEA, vegetation: null })).vegetation).toBe(NO_VEGETATION);
    const sea = { ...PLAIN_LAND, terrain: SEA };
    expect(painted(sea, brush({ terrain: null, vegetation: FOREST }))).toEqual(sea);
  });

  it.each([SEA, SHALLOWS, LAKE, ARCHIPELAGO])(
    'puts a reef in water (%i), never on land',
    (terrain) => {
      const water = { ...PLAIN_LAND, terrain };
      const reef = { ...water, vegetation: REEF };
      expect(painted(water, brush({ terrain: null, vegetation: REEF }))).toEqual(reef);
      expect(painted(PLAIN_LAND, brush({ terrain: null, vegetation: REEF }))).toEqual(PLAIN_LAND);
      expect(painted(reef, brush({ terrain: PLAIN, vegetation: null })).vegetation).toBe(
        NO_VEGETATION,
      );
    },
  );

  it('lets anything grow on the islands of an archipelago, which has no roads', () => {
    const wood = { ...PLAIN_LAND, vegetation: FOREST, sideRoads: 0b1 };
    expect(painted(wood, brush({ terrain: ARCHIPELAGO, vegetation: null }))).toEqual({
      ...wood,
      terrain: ARCHIPELAGO,
      sideRoads: 0,
    });
  });

  it('keeps a height set by hand when the terrain is painted over', () => {
    const high = { ...PLAIN_LAND, altitude: 900 };
    expect(painted(high, brush({ terrain: HILLS })).altitude).toBe(900);
    expect(painted(high, brush({ what: 'height', height: null })).altitude).toBe(USUAL_HEIGHT);
    expect(painted(high, brush({ what: 'height', height: 50 }))).toEqual({ ...high, altitude: 50 });
  });
});

describe('a hex painted', () => {
  it('counts as painted though it looks the same, but not for its height', () => {
    const bare = { ...PLAIN_LAND, painted: 0 };
    const same = brush({ terrain: null, vegetation: null });
    expect(painted(bare, same)).toEqual(PLAIN_LAND);
    expect(painted(bare, brush({ what: 'height', height: 5 })).painted).toBe(0);
  });

  it('loses the roads along its sides when it becomes water', () => {
    const shore = { ...PLAIN_LAND, sideRoads: 5 };
    expect(painted(shore, brush({ terrain: HILLS })).sideRoads).toBe(5);
    expect(painted(shore, brush({ terrain: SEA })).sideRoads).toBe(0);
  });
});

describe('erasing', () => {
  const wood = { ...PLAIN_LAND, terrain: HILLS, vegetation: FOREST, altitude: 900, sideRoads: 5 };

  it('gives a hex back the terrain the map was made of, on every map that knows it', () => {
    const bare = bareLand('SEA', 2, () => PLAIN_LAND);
    expect(erased(wood, 'land', bare)).toEqual({
      ...wood,
      terrain: SEA,
      vegetation: NO_VEGETATION,
      sideRoads: 0, // no roads on water
      painted: 0,
    });
  });

  it('goes by the hexes not painted yet on an older map, or takes plain', () => {
    const sea = { ...PLAIN_LAND, terrain: SEA, painted: 0 };
    expect(bareLand(null, 2, (hex) => (hex ? sea : PLAIN_LAND)).terrain).toBe(SEA);
    const plain = bareLand(undefined, 2, () => wood);
    expect(plain).toEqual({ terrain: PLAIN_LAND.terrain, vegetation: NO_VEGETATION });
    expect(erased(wood, 'land', plain).sideRoads).toBe(5);
  });

  it('gives a hex the usual height, and leaves its land', () => {
    const bare = bareLand('SEA', 1, () => PLAIN_LAND);
    expect(erased(wood, 'height', bare)).toEqual({ ...wood, altitude: USUAL_HEIGHT });
  });
});

describe('pickedUp', () => {
  it('takes what the hex has, and the brush in hand', () => {
    const hex = { ...PLAIN_LAND, terrain: HILLS, vegetation: FOREST, altitude: 900 };
    expect(pickedUp(hex, brush({ how: 'pick' }))).toMatchObject({
      how: 'brush',
      terrain: HILLS,
      vegetation: FOREST,
      height: null,
    });
    expect(pickedUp(hex, brush({ what: 'height', how: 'pick' })).height).toBe(900);
    expect(pickedUp(PLAIN_LAND, brush({ what: 'height', height: 3 })).height).toBeNull();
  });
});

describe('the hexes painted', () => {
  const grid = new LandGrid('HEX_FLAT', 8, 6);

  it('are 1, 7 or 19, and only those on the map', () => {
    const middle = 2 * 8 + 3;
    expect([0, 1, 2].map((reach) => grid.around(middle, reach).length)).toEqual([1, 7, 19]);
    expect(grid.around(0, 1).length).toBeLessThan(7);
  });

  it('are with a fill those that look the same and hang together', () => {
    // A row of hills across the map: only what is above it is filled.
    const at = (index: number) =>
      Math.floor(index / 8) === 2 || Math.floor(index / 8) === 3
        ? { ...PLAIN_LAND, terrain: HILLS }
        : PLAIN_LAND;
    const filled = alike(grid, at, 0);
    expect(filled.sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
  });

  it('are over a picture not both the painted and those that show it', () => {
    const at = (index: number) => ({ ...PLAIN_LAND, painted: index < 8 ? 1 : 0 });
    expect(alike(grid, at, 0)).toHaveLength(48);
    expect(alike(grid, at, 0, true)).toHaveLength(8);
  });
});

describe('the largest stroke', () => {
  /** The most bytes the server takes as one command (`ClientFrames.MAX_COMMAND`), less room for its headers. */
  const MOST = 128 * 1024 - 1024;
  /** The most hexes a map has: 100 across and down (`TravelGrid.MAX_SIDE`). */
  const ALL = new Map(Array.from({ length: 100 * 100 }, (_, hex) => [hex, PLAIN_LAND] as const));

  it.each(Object.keys(LAYERS) as PaintWhat[])('is sent as one command (%s)', (what) => {
    expect(JSON.stringify(hexesOf(ALL, LAYERS[what])).length).toBeLessThan(MOST);
  });
});
