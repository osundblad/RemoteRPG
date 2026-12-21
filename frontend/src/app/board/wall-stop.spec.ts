import { describe, expect, it } from 'vitest';
import type { Wall } from '../core/models';
import { tokenDrop } from './geometry';
import { MAX_TRIES, firstWallHit, stopsTokens, wallStop } from './wall-stop';

/** A wall down the board at x = 210, the right edge of the third column of squares. */
const WALL = [{ x1: 210, y1: 0, x2: 210, y2: 700 }];
/** A closed room of four slanting walls with shared corners. */
const ROOM = [
  { x1: 0, y1: 0, x2: 300, y2: 100 },
  { x1: 300, y1: 100, x2: 200, y2: 400 },
  { x1: 200, y1: 400, x2: -100, y2: 300 },
  { x1: -100, y1: 300, x2: 0, y2: 0 },
];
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

  it('meets a wall the way ends a hair from, and lets a token on one leave it', () => {
    const long = [{ x1: -100_000, y1: 0, x2: 100_000, y2: 0 }];
    expect(firstWallHit({ x: 49_930, y: 30 }, { x: 49_930, y: 8.66e-6 }, long)).toBe(1);
    expect(firstWallHit({ x: 49_930, y: 8.66e-6 }, { x: 49_930, y: -20_000 }, long)).toBe(-1);
  });

  it('meets the walls of a corner the way slides along one of them into', () => {
    const e = { x: 333.1391729551742, y: 111.04639098505807 };
    const x = { x: 212.53807264870187, y: 70.84602421623396 };
    expect(firstWallHit(e, x, ROOM)).toBeGreaterThan(0);
    const hair = { x: 299.99999999999994, y: 99.99999999999997 };
    expect(firstWallHit({ x: 374.92, y: 128.04 }, hair, ROOM)).toBeGreaterThan(0);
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

  it('stops a shallow way on its own side of the wall where tokens land anywhere', () => {
    const long = [{ x1: -100_000, y1: 0, x2: 100_000, y2: 0 }];
    const stopped = wallStop({ x: -99_000, y: 35 }, { x: 99_000, y: -35 }, long, null, 35, 7);
    expect(stopped?.stop.y).toBeGreaterThan(0);
  });

  it('tries only a few spots back from the wall, then keeps the token where it was', () => {
    const fx = -99_925;
    const fy = -99_925;
    const tx = fx + 2855 * 70;
    const ty = fy + 2854 * 70;
    const walls = [
      { x1: fx, y1: fy + 0.01, x2: tx, y2: ty + 0.01 },
      { x1: fx, y1: fy - 0.01, x2: tx, y2: ty - 0.01 },
      { x1: tx - 140, y1: ty - 1000, x2: tx - 140, y2: 99_990 },
    ];
    let tries = 0;
    const counted = (x: number, y: number) => {
      tries++;
      return grid(x, y);
    };
    expect(wallStop({ x: fx, y: fy }, { x: tx, y: ty }, walls, counted, 35, 7)?.stop).toEqual({
      x: fx,
      y: fy,
    });
    expect(tries).toBe(MAX_TRIES);
  });
});
