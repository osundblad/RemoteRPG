import { describe, expect, it } from 'vitest';
import type { Wall, WallKind } from './models';
import {
  blocksView,
  isClosedDoor,
  isFoundSecretDoor,
  isOpening,
  isThinWall,
  knownStretches,
  stopsTokens,
  straightWalls,
  wallLines,
  wallStretch,
} from './walls';

/** A wall of this kind, closed and not revealed unless the fields say otherwise. */
function wall(kind: WallKind, fields: Partial<Wall> = {}): Wall {
  return {
    id: 'w',
    x1: 0,
    y1: 0,
    x2: 70,
    y2: 0,
    kind,
    doorOpen: false,
    revealed: false,
    color: null,
    ...fields,
  };
}

const open = { doorOpen: true };
const found = { revealed: true };

describe('stopsTokens', () => {
  it.each([
    ['a wall', wall('WALL'), true],
    ['a closed door', wall('DOOR'), true],
    ['an open door', wall('DOOR', open), false],
    ['a window, closed', wall('WINDOW'), true],
    ['a window, open', wall('WINDOW', open), true],
    ['a secret door not found', wall('SECRET_DOOR'), true],
    ['a found secret door, closed', wall('SECRET_DOOR', found), true],
    ['a found secret door, open', wall('SECRET_DOOR', { ...found, ...open }), false],
  ])('%s: %s', (_, w, stops) => {
    expect(stopsTokens(w)).toBe(stops);
  });
});

describe('isClosedDoor', () => {
  it('tells closed doors (and found secret doors) from walls and open doors', () => {
    expect(isClosedDoor(wall('DOOR'))).toBe(true);
    expect(isClosedDoor(wall('DOOR', open))).toBe(false);
    expect(isClosedDoor(wall('SECRET_DOOR', found))).toBe(true);
    expect(isClosedDoor(wall('SECRET_DOOR', { ...found, ...open }))).toBe(false);
    expect(isClosedDoor(wall('SECRET_DOOR'))).toBe(false);
    expect(isClosedDoor(wall('WINDOW'))).toBe(false);
    expect(isClosedDoor(wall('WALL'))).toBe(false);
  });
});

describe('blocksView', () => {
  it('lets the view through open doors and windows only', () => {
    expect(blocksView(wall('DOOR', open))).toBe(false);
    expect(blocksView(wall('WINDOW', open))).toBe(false);
    for (const kind of ['WALL', 'SECRET_DOOR', 'DOOR', 'WINDOW'] as const) {
      expect(blocksView(wall(kind))).toBe(true);
    }
    expect(blocksView(wall('SECRET_DOOR', { ...found, ...open }))).toBe(true);
  });
});

describe('isOpening', () => {
  it.each([
    ['a wall', wall('WALL'), false],
    ['a door', wall('DOOR'), true],
    ['an open door', wall('DOOR', open), true],
    ['a window', wall('WINDOW'), true],
    ['a hidden secret door, which looks like a wall', wall('SECRET_DOOR'), false],
    ['a found secret door', wall('SECRET_DOOR', found), true],
  ])('%s: %s', (_, w, opening) => {
    expect(isOpening(w)).toBe(opening);
  });
});

describe('isThinWall', () => {
  it('is a thin plain wall, or a hidden secret door, which looks like one', () => {
    expect(isThinWall(wall('WALL'))).toBe(true);
    expect(isThinWall(wall('WALL', { thickness: 'THIN' }))).toBe(true);
    expect(isThinWall(wall('WALL', { thickness: 'MEDIUM' }))).toBe(false);
    expect(isThinWall(wall('WALL', { thickness: 'THICK' }))).toBe(false);
    expect(isThinWall(wall('SECRET_DOOR'))).toBe(true);
    expect(isThinWall(wall('SECRET_DOOR', found))).toBe(false);
    expect(isThinWall(wall('DOOR'))).toBe(false);
    expect(isThinWall(wall('WINDOW'))).toBe(false);
  });
});

describe('isFoundSecretDoor', () => {
  it('is a secret door the GM has revealed, open or closed', () => {
    expect(isFoundSecretDoor(wall('SECRET_DOOR', found))).toBe(true);
    expect(isFoundSecretDoor(wall('SECRET_DOOR', { ...found, ...open }))).toBe(true);
    expect(isFoundSecretDoor(wall('SECRET_DOOR'))).toBe(false);
    expect(isFoundSecretDoor(wall('DOOR', found))).toBe(false);
  });
});

describe('knownStretches', () => {
  it('keeps the walls the players know of, each as far as they have seen it', () => {
    const long = wall('WALL', { id: 'long', x1: 0, y1: 100, x2: 200, y2: 300 });
    const unseen = wall('WALL', { id: 'unseen' });
    expect(knownStretches([long, unseen], [{ id: 'long', from: 0.25, to: 0.5 }])).toEqual([
      { ...long, x1: 50, y1: 150, x2: 100, y2: 200 },
    ]);
    expect(knownStretches([long], [])).toEqual([]);
  });
});

describe('a wall that bends', () => {
  /** 100 right, 100 down, 200 right: 400 long. */
  const bent = wall('WALL', { x2: 300, y2: 100, bends: [100, 0, 100, 100] });
  const ends = (walls: readonly Wall[]) => walls.map((w) => [w.x1, w.y1, w.x2, w.y2]);

  it('is its straight lines, each looking as it does and with its id', () => {
    const lines = wallLines({ ...bent, color: '#123456' });

    expect(ends(lines)).toEqual([
      [0, 0, 100, 0],
      [100, 0, 100, 100],
      [100, 100, 300, 100],
    ]);
    expect(lines.every((l) => l.id === 'w' && l.color === '#123456' && !l.bends)).toBe(true);
  });

  it('has no line over a gap, where the players do not know it', () => {
    expect(ends(wallLines({ ...bent, gaps: [1] }))).toEqual([
      [0, 0, 100, 0],
      [100, 100, 300, 100],
    ]);
  });

  it('leaves an array of straight walls the one it is, and gives the same one for the same walls', () => {
    const straight = [wall('WALL'), wall('DOOR')];
    expect(straightWalls(straight)).toBe(straight);

    const walls = [wall('DOOR'), bent];
    expect(straightWalls(walls)).toHaveLength(4);
    expect(straightWalls(walls)).toBe(straightWalls(walls));
  });

  it('has stretches that run on round its bends', () => {
    expect(ends(wallStretch(bent, 0.125, 0.375))).toEqual([
      [50, 0, 100, 0],
      [100, 0, 100, 50],
    ]);
  });

  it('is known by as many stretches as the players have seen', () => {
    const known = [
      { id: 'w', from: 0, to: 0.125 },
      { id: 'w', from: 0.75, to: 1 },
    ];
    expect(ends(knownStretches([bent], known))).toEqual([
      [0, 0, 50, 0],
      [200, 100, 300, 100],
    ]);
  });
});
