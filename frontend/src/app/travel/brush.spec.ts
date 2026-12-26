import { describe, expect, it } from 'vitest';
import { PLAIN_LAND } from '../../testing/travel-map';
import { alike, Brush, covered, FIRST_BRUSH, painted, pickedUp } from './brush';
import { FOREST, HILLS, NO_VEGETATION, SEA } from './land-kinds';
import { LandGrid } from './land-grid';
import { USUAL_HEIGHT } from './land';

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

  it('keeps a height set by hand when the terrain is painted over', () => {
    const high = { ...PLAIN_LAND, altitude: 900 };
    expect(painted(high, brush({ terrain: HILLS })).altitude).toBe(900);
    expect(painted(high, brush({ what: 'height', height: null })).altitude).toBe(USUAL_HEIGHT);
    expect(painted(high, brush({ what: 'height', height: 50 }))).toEqual({ ...high, altitude: 50 });
  });
});

describe('pickedUp', () => {
  it('takes what the hex has, and the brush in hand', () => {
    const hex = { terrain: HILLS, vegetation: FOREST, altitude: 900, lines: 0 };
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
    expect([0, 1, 2].map((reach) => covered(grid, middle, reach).length)).toEqual([1, 7, 19]);
    expect(covered(grid, 0, 1).length).toBeLessThan(7);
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
});
