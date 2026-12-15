import { describe, expect, it } from 'vitest';
import {
  elevationDescription,
  elevationMark,
  elevationOf,
  levelGap,
  levelsAt,
  levelsOf,
  MAX_ELEVATION,
  nearestLevels,
  riseText,
  steppedElevation,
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

  it("tells a measure's rise from its start to its end", () => {
    expect(riseText(8, feet)).toBe('40 ft higher');
    expect(riseText(-2, feet)).toBe('10 ft lower');
    expect(riseText(3, noUnit)).toBe('3 squares higher');
    expect(riseText(0, feet)).toBeNull();
  });

  it('goes up by a key as far as allowed, and down only as far as the ground', () => {
    expect(steppedElevation(0, 1)).toBe(1);
    expect(steppedElevation(-3, 5)).toBe(2);
    expect(steppedElevation(MAX_ELEVATION - 2, 5)).toBe(MAX_ELEVATION);
    expect(steppedElevation(3, -5)).toBe(0);
    expect(steppedElevation(6, -1)).toBe(5);
    // On the ground or below it (typed there), a key down leaves it where it is.
    expect(steppedElevation(0, -1)).toBe(0);
    expect(steppedElevation(-2, -5)).toBe(-2);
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
