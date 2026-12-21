import { describe, expect, it } from 'vitest';
import type { Wall } from '../core/models';
import { tokenDrop } from './geometry';
import { firstWallHit, stopsTokens, wallStop } from './wall-stop';

/** A wall down the board at x = 210, the right edge of the third column of squares. */
const WALL = [{ x1: 210, y1: 0, x2: 210, y2: 700 }];
const grid = (x: number, y: number) => tokenDrop(x, y, 'GRID', false, 70);
const half = (x: number, y: number) => tokenDrop(x, y, 'HALF', false, 70);

describe('stopsTokens', () => {
  const wall = (kind: Wall['kind'], doorOpen = false, revealed = false) =>
    ({ id: 'w', x1: 0, y1: 0, x2: 70, y2: 0, kind, doorOpen, revealed }) as Wall;

  it.each([
    ['a wall', wall('WALL'), true],
    ['a closed door', wall('DOOR'), true],
    ['an open door', wall('DOOR', true), false],
    ['a window, closed', wall('WINDOW'), true],
    ['a window, open', wall('WINDOW', true), true],
    ['a secret door not found', wall('SECRET_DOOR'), true],
    ['a found secret door, closed', wall('SECRET_DOOR', false, true), true],
    ['a found secret door, open', wall('SECRET_DOOR', true, true), false],
  ])('%s: %s', (_, w, stops) => {
    expect(stopsTokens(w)).toBe(stops);
  });
});

describe('firstWallHit', () => {
  it('is how far along the way the nearest wall is, and -1 with none in the way', () => {
    const two = [...WALL, { x1: 140, y1: 0, x2: 140, y2: 700 }];
    expect(firstWallHit({ x: 105, y: 105 }, { x: 385, y: 105 }, two)).toBeCloseTo(0.125);
    expect(firstWallHit({ x: 105, y: 105 }, { x: 175, y: 385 }, WALL)).toBe(-1);
  });

  it('counts a wall touched at the end or at a wall end, not one at the start nor along the way', () => {
    expect(firstWallHit({ x: 105, y: 105 }, { x: 210, y: 105 }, WALL)).toBe(1);
    expect(firstWallHit({ x: 105, y: 805 }, { x: 315, y: 595 }, WALL)).toBeCloseTo(0.5);
    expect(firstWallHit({ x: 210, y: 105 }, { x: 385, y: 105 }, WALL)).toBe(-1);
    expect(firstWallHit({ x: 210, y: 35 }, { x: 210, y: 385 }, WALL)).toBe(-1);
    expect(firstWallHit({ x: 105, y: 105 }, { x: 105, y: 105 }, WALL)).toBe(-1);
  });
});

describe('wallStop', () => {
  it('is null with no wall in the way', () => {
    expect(wallStop({ x: 105, y: 105 }, { x: 175, y: 385 }, WALL, grid, 35, 7)).toBeNull();
  });

  it.each([
    ['in the middle of the last square on the grid', grid, 175],
    ['on the last half square that is not on the wall', half, 175],
    ['its radius short of the wall where tokens land anywhere', null, 175],
  ])('stops the token %s, and says where the wall is', (_, place, x) => {
    expect(wallStop({ x: 105, y: 105 }, { x: 385, y: 105 }, WALL, place, 35, 7)).toEqual({
      stop: { x, y: 105 },
      wall: { x: 210, y: 105 },
    });
  });

  it('keeps a token next to the wall where it is', () => {
    expect(wallStop({ x: 175, y: 105 }, { x: 385, y: 105 }, WALL, grid, 35, 7)?.stop).toEqual({
      x: 175,
      y: 105,
    });
    expect(wallStop({ x: 190, y: 105 }, { x: 385, y: 105 }, WALL, null, 35, 7)?.stop).toEqual({
      x: 190,
      y: 105,
    });
  });

  it('lets nothing through the corner two walls share', () => {
    const corner = [
      { x1: 210, y1: 0, x2: 210, y2: 210 },
      { x1: 210, y1: 210, x2: 420, y2: 210 },
    ];
    expect(wallStop({ x: 105, y: 105 }, { x: 315, y: 315 }, corner, grid, 35, 7)?.stop).toEqual({
      x: 175,
      y: 175,
    });
  });
});
