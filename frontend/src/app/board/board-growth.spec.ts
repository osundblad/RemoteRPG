import { describe, expect, it } from 'vitest';
import { MapInfo } from '../core/models';
import { changesSize, growthForAnchor, growthToFit, NO_GROWTH } from './board-growth';

/** A map of ten by ten squares from (0, -70). */
const map = { originX: 0, originY: -70, worldWidth: 700, worldHeight: 700 } as MapInfo;

describe('growthForAnchor', () => {
  it('adds the squares on the side away from the anchored part', () => {
    expect(growthForAnchor(3, 2, { column: 0, row: 0 })).toEqual({
      left: 0,
      top: 0,
      right: 3,
      bottom: 2,
    });
    expect(growthForAnchor(3, 2, { column: 2, row: 2 })).toEqual({
      left: 3,
      top: 2,
      right: 0,
      bottom: 0,
    });
  });

  it('splits them around a centered anchor, the odd one going right or down', () => {
    expect(growthForAnchor(3, 4, { column: 1, row: 1 })).toEqual({
      left: 1,
      top: 2,
      right: 2,
      bottom: 2,
    });
    expect(growthForAnchor(1, 1, { column: 1, row: 1 })).toEqual({
      left: 0,
      top: 0,
      right: 1,
      bottom: 1,
    });
  });

  it('adds nothing for no squares, or a negative number of them', () => {
    expect(growthForAnchor(0, -2, { column: 1, row: 1 })).toEqual(NO_GROWTH);
  });
});

describe('growthToFit', () => {
  it('leaves an empty board as it is', () => {
    expect(growthToFit(map, null)).toEqual(NO_GROWTH);
  });

  it('adds whole squares where something sticks out', () => {
    expect(growthToFit(map, { left: -10, top: -70, right: 845, bottom: 630 })).toEqual({
      left: 1,
      top: 0,
      right: 3,
      bottom: 0,
    });
  });

  it('removes the empty rows and columns at the edges', () => {
    expect(growthToFit(map, { left: 140, top: 0, right: 350, bottom: 500 })).toEqual({
      left: -2,
      top: -1,
      right: -5,
      bottom: -1,
    });
  });

  it('ignores a sliver of less than a pixel either way', () => {
    expect(growthToFit(map, { left: -0.4, top: -69.6, right: 700.4, bottom: 629.6 })).toEqual(
      NO_GROWTH,
    );
  });

  it('keeps at least one square of a board with something at a single point', () => {
    const growth = growthToFit(map, { left: 280, top: 210, right: 280, bottom: 210 });

    expect(growth).toEqual({ left: -4, top: -4, right: -5, bottom: -5 });
    expect(700 + (growth.left + growth.right) * 70).toBe(70);
  });
});

describe('changesSize', () => {
  it('is true when any side changes', () => {
    expect(changesSize(NO_GROWTH)).toBe(false);
    expect(changesSize({ ...NO_GROWTH, bottom: -1 })).toBe(true);
  });
});
