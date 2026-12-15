import { describe, expect, it } from 'vitest';
import {
  elevationDescription,
  elevationMark,
  elevationOf,
  elevationRangeOf,
  keepsOnTheGround,
  levelGap,
  levelsAt,
  levelsOf,
  MAX_ELEVATION,
  movedByLimits,
  nearestLevels,
  rangeText,
  riseText,
  steppedElevation,
  towardRange,
} from './elevation';

const feet = { size: 5, unit: 'ft' };
const noUnit = { size: 1, unit: '' };

describe('elevation', () => {
  it('is on the ground unless given', () => {
    expect(elevationOf({})).toBe(0);
    expect(elevationOf({ elevation: null })).toBe(0);
    expect(elevationOf({ elevation: -2 })).toBe(-2);
  });

  it("marks a PC/NPC off the ground under its name, in the campaign's unit or else in squares", () => {
    expect(elevationMark(8, feet)).toBe('↑ 40 ft');
    expect(elevationMark(-2, { size: 1.5, unit: 'm' })).toBe('↓ 3 m');
    expect(elevationMark(8, noUnit)).toBe('↑ 8 squares');
    expect(elevationMark(1, noUnit)).toBe('↑ 1 square');
    expect(elevationMark(0, feet)).toBeNull();
  });

  it('says how high it is in words, with the squares beside the length', () => {
    expect(elevationDescription(8, feet)).toBe('40 ft above the ground (8 squares)');
    expect(elevationDescription(-2, { size: 1.5, unit: 'm' })).toBe(
      '3 m below the ground (2 squares)',
    );
    expect(elevationDescription(8, noUnit)).toBe('8 squares above the ground');
    expect(elevationDescription(0, feet)).toBeNull();
  });

  it('on a hex map says only the length, or counts hexes when the scale has no unit', () => {
    expect(elevationDescription(8, feet, 'HEX_FLAT')).toBe('40 ft above the ground');
    expect(elevationDescription(-2, noUnit, 'HEX_POINTY')).toBe('2 hexes below the ground');
    expect(elevationMark(8, feet, 'HEX_FLAT')).toBe('↑ 40 ft');
    expect(elevationMark(1, noUnit, 'HEX_FLAT')).toBe('↑ 1 hex');
    expect(riseText(3, noUnit, 'HEX_POINTY')).toBe('3 hexes higher');
    expect(rangeText({ deepest: 10, highest: 4 }, 'HEX_FLAT')).toBe(
      'from 10 hexes below to 4 above the ground',
    );
  });

  it("tells a measure's rise from its start to its end", () => {
    expect(riseText(8, feet)).toBe('40 ft higher');
    expect(riseText(-2, feet)).toBe('10 ft lower');
    expect(riseText(3, noUnit)).toBe('3 squares higher');
    expect(riseText(0, feet)).toBeNull();
  });

  describe("within the map's limits", () => {
    /** A lake 3 squares deep under a sky 5 squares high. */
    const lake = { deepest: 3, highest: 5 };
    const ground = { deepest: 0, highest: 0 };

    it('reads the limits from the map; a map without them keeps everybody on the ground', () => {
      expect(elevationRangeOf({ highestAbove: 5, deepestBelow: 3 })).toEqual(lake);
      expect(elevationRangeOf({})).toEqual(ground);
      expect(elevationRangeOf(null)).toEqual(ground);
      expect(keepsOnTheGround(ground)).toBe(true);
      expect(keepsOnTheGround({ deepest: 0, highest: 1 })).toBe(false);
      expect(keepsOnTheGround({ deepest: 1, highest: 0 })).toBe(false);
    });

    it('steps a square or five, up and down through the ground, as far as the limits', () => {
      expect(steppedElevation(0, 1, lake)).toBe(1);
      expect(steppedElevation(0, -1, lake)).toBe(-1);
      expect(steppedElevation(-1, 1, lake)).toBe(0);
      expect(steppedElevation(4, 1, lake)).toBe(5);
      expect(steppedElevation(5, 1, lake)).toBe(5);
      expect(steppedElevation(-3, -1, lake)).toBe(-3);
      expect(steppedElevation(0, 5, lake)).toBe(5);
      expect(steppedElevation(0, -5, lake)).toBe(-3);
      expect(steppedElevation(0, 5, { deepest: 0, highest: MAX_ELEVATION })).toBe(5);
    });

    it('lands a step of five that would cross the ground on it', () => {
      expect(steppedElevation(2, -5, lake)).toBe(0);
      expect(steppedElevation(-2, 5, lake)).toBe(0);
      expect(steppedElevation(5, -5, lake)).toBe(0);
    });

    it('stops a held key at the ground once; a new press goes on', () => {
      expect(steppedElevation(1, -1, lake, true)).toBe(0);
      expect(steppedElevation(0, -1, lake, true)).toBe(0);
      expect(steppedElevation(0, 1, lake, true)).toBe(0);
      expect(steppedElevation(0, -5, lake, true)).toBe(0);
      expect(steppedElevation(0, -1, lake)).toBe(-1);
      expect(steppedElevation(-1, -1, lake, true)).toBe(-2);
    });

    it('keeps everybody on the ground on a map without room', () => {
      expect(steppedElevation(0, 1, ground)).toBe(0);
      expect(steppedElevation(0, -5, ground)).toBe(0);
    });

    it('from outside the limits, where the GM put it, only goes back toward them', () => {
      expect(steppedElevation(-3, 1, ground)).toBe(-2);
      expect(steppedElevation(-3, -1, ground)).toBe(-3);
      expect(steppedElevation(-3, 5, ground)).toBe(0);
      expect(steppedElevation(8, 1, lake)).toBe(8);
      expect(steppedElevation(8, -1, lake)).toBe(7);
      expect(steppedElevation(-1, 1, ground, true)).toBe(0);
    });

    it("brings a player's height within the limits, or no further out than it is", () => {
      expect(towardRange(0, 4, lake)).toBe(4);
      expect(towardRange(0, 9, lake)).toBe(5);
      expect(towardRange(0, -9, lake)).toBe(-3);
      expect(towardRange(8, 9, lake)).toBe(8);
      expect(towardRange(8, -1, lake)).toBe(-1);
      expect(towardRange(-6, -7, lake)).toBe(-6);
      expect(towardRange(-6, 9, lake)).toBe(5);
      expect(towardRange(-2, 0, ground)).toBe(0);
    });

    it('moves those within the old limits into new ones, and leaves those the GM put outside', () => {
      const shallow = { deepest: 1, highest: 2 };
      expect(movedByLimits(-3, lake, shallow)).toBe(-1);
      expect(movedByLimits(5, lake, shallow)).toBe(2);
      expect(movedByLimits(1, lake, shallow)).toBe(1);
      expect(movedByLimits(0, lake, ground)).toBe(0);
      expect(movedByLimits(-5, lake, shallow)).toBe(-5);
      expect(movedByLimits(8, lake, shallow)).toBe(8);
    });

    it('says how far the map lets them go', () => {
      expect(rangeText(ground)).toBe('on the ground only');
      expect(rangeText({ deepest: 0, highest: 4 })).toBe('up to 4 squares above the ground');
      expect(rangeText({ deepest: 1, highest: 0 })).toBe('down to 1 square below the ground');
      expect(rangeText({ deepest: 10, highest: 4 })).toBe(
        'from 10 squares below to 4 above the ground',
      );
    });
  });

  it('makes a PC/NPC as tall as it is wide, one of ½ a square one square', () => {
    expect(levelsOf(undefined)).toBe(1);
    expect(levelsOf(0.5)).toBe(1);
    expect(levelsOf(3)).toBe(3);
    expect(levelsAt(null)).toEqual({ elevation: 0, levels: 1 });
    expect(levelsAt({ elevation: 4, size: 2 })).toEqual({ elevation: 4, levels: 2 });
  });

  it('measures up and down between the levels of each nearest the other', () => {
    const ogre = { elevation: 0, levels: 2 };
    const bird = { elevation: 2, levels: 1 };
    // A bird hovering two squares up beside an ogre two squares tall: one square from its head.
    expect(nearestLevels(ogre, bird)).toEqual([1, 2]);
    expect(nearestLevels(bird, ogre)).toEqual([2, 1]);
    expect(levelGap(ogre, bird)).toBe(1);
    // Within each other's height: as high.
    expect(nearestLevels(ogre, { elevation: 1, levels: 1 })).toEqual([1, 1]);
    expect(levelGap({ elevation: 0, levels: 1 }, { elevation: -3, levels: 1 })).toBe(3);
  });
});
