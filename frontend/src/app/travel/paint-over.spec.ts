import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { HexShape } from '../core/hexes';
import { LandGrid } from './land-grid';
import { pictureOver, PictureThrough, rowsFor } from './paint-over';

describe('a picture painted over', () => {
  it.each<[HexShape, number, number]>([
    ['HEX_FLAT', 30, 20],
    ['HEX_POINTY', 24, 36],
    ['HEX_FLAT', 5, 5],
  ])(
    'gives a %s map as many hexes down as it has the proportions of: %s by %s',
    (shape, across, down) => {
      const { width, height } = new LandGrid(shape, across, down);
      expect(rowsFor(shape, across, { width: width * 3, height: height * 3 })).toBe(down);
    },
  );

  it('gives at least one, however wide it is', () => {
    expect(rowsFor('HEX_FLAT', 5, { width: 10_000, height: 10 })).toBe(1);
  });

  it('is as large as fits on the board, in the middle of it', () => {
    const grid = new LandGrid('HEX_FLAT', 10, 10);
    const wide = pictureOver(grid, 'pic', { width: grid.width * 2, height: grid.height });
    expect(wide).toEqual({
      imageId: 'pic',
      scale: 0.5,
      x: 0,
      y: Math.round(grid.height / 4),
    });
    expect(pictureOver(grid, 'pic', { width: 1e6, height: 1e6 }).scale).toBe(0.01);
  });
});

describe('how much of it shows', () => {
  beforeEach(() => localStorage.clear());

  it('is at first more land than picture, and later as it was left in this browser', () => {
    expect(TestBed.inject(PictureThrough).percent()).toBeLessThan(50);
    TestBed.inject(PictureThrough).set(80);
    TestBed.inject(PictureThrough).set(200); // out of reach
    TestBed.resetTestingModule();
    expect(TestBed.inject(PictureThrough).percent()).toBe(80);
  });
});
