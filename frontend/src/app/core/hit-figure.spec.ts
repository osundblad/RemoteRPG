import { describe, expect, it } from 'vitest';
import { fits, freeSpot, HUMANOID, inGrid, overlap, usedArea } from './hit-figure';
import { HitLocation, HitLocationBox } from './models';

const at = (box: HitLocationBox | null, name = 'L'): HitLocation => ({
  id: null,
  number: null,
  name,
  rolls: [{ from: 1, to: 1 }],
  box,
});

describe('hit location figure', () => {
  it('has boxes overlapping only when they share a cell', () => {
    expect(overlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 1, w: 2, h: 2 })).toBe(true);
    expect(overlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 2, y: 0, w: 2, h: 2 })).toBe(false);
    expect(overlap({ x: 0, y: 0, w: 2, h: 2 }, { x: 0, y: 2, w: 2, h: 2 })).toBe(false);
  });

  it('keeps boxes inside the 14 by 10 grid', () => {
    expect(inGrid({ x: 6, y: 8, w: 2, h: 2 })).toBe(true);
    expect(inGrid({ x: 12, y: 0, w: 2, h: 1 })).toBe(true);
    expect(inGrid({ x: 13, y: 0, w: 2, h: 1 })).toBe(false);
    expect(inGrid({ x: 0, y: 9, w: 1, h: 2 })).toBe(false);
    expect(inGrid({ x: -1, y: 0, w: 1, h: 1 })).toBe(false);
    expect(inGrid({ x: 0, y: 0, w: 0, h: 1 })).toBe(false);
  });

  it('snaps boxes to half cells', () => {
    expect(inGrid({ x: 0.5, y: 8.5, w: 1.5, h: 1.5 })).toBe(true);
    expect(inGrid({ x: 0.25, y: 0, w: 1, h: 1 })).toBe(false);
    expect(inGrid({ x: 0, y: 0, w: 0.5, h: 1 })).toBe(false);
    expect(overlap({ x: 0, y: 0, w: 1.5, h: 1 }, { x: 1.5, y: 0, w: 1, h: 1 })).toBe(false);
    expect(freeSpot(1, 1, [at({ x: 0, y: 0, w: 6.5, h: 1 })])).toEqual({
      x: 6.5,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(usedArea([at({ x: 0, y: 0, w: 1, h: 2.5 })])).toEqual({ x: 0, y: 0, w: 1, h: 2.5 });
  });

  it('lays out a humanoid without overlaps', () => {
    const locations = HUMANOID.map((b) => at(b));
    expect(locations.every((l, i) => fits(l.box!, locations, i))).toBe(true);
    expect(usedArea(locations)).toEqual({ x: 0, y: 0, w: 8, h: 9 });
  });

  it('finds the first free spot, row by row', () => {
    const locations = [at({ x: 0, y: 0, w: 2, h: 2 }), at(null)];
    expect(freeSpot(2, 2, locations)).toEqual({ x: 2, y: 0, w: 2, h: 2 });
    const full = [at({ x: 0, y: 0, w: 14, h: 10 })];
    expect(freeSpot(1, 1, full)).toBeNull();
  });

  it('finds the area the boxes cover, without the empty grid around them', () => {
    expect(usedArea([at(null)])).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(
      usedArea([at({ x: 2, y: 1.5, w: 2, h: 2 }), at({ x: 3, y: 4, w: 2.5, h: 1 }), at(null)]),
    ).toEqual({ x: 2, y: 1.5, w: 3.5, h: 3.5 });
  });
});
