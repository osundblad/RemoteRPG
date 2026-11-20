import { describe, expect, it } from 'vitest';
import { draggedArea } from './area-drag';

const S = 70;
const board = { originX: 0, originY: 0, worldWidth: 20 * S, worldHeight: 10 * S };
const area = { x: 2 * S, y: 2 * S, width: 4 * S, height: 2 * S };

describe('draggedArea', () => {
  it('moves the whole area by whole squares, the nearest to where it was dragged', () => {
    expect(draggedArea(area, 'move', 100, -40, board)).toEqual({
      x: 3 * S,
      y: S,
      width: 4 * S,
      height: 2 * S,
    });
  });

  it('keeps a moved area on the board', () => {
    expect(draggedArea(area, 'move', 5000, 5000, board)).toEqual({
      x: 16 * S,
      y: 8 * S,
      width: 4 * S,
      height: 2 * S,
    });
    expect(draggedArea(area, 'move', -5000, -5000, board)).toMatchObject({ x: 0, y: 0 });
  });

  it('resizes from a corner, the opposite corner staying where it is', () => {
    expect(draggedArea(area, 'se', 2 * S + 10, S - 10, board)).toEqual({
      x: 2 * S,
      y: 2 * S,
      width: 6 * S,
      height: 3 * S,
    });
    expect(draggedArea(area, 'nw', -S, -S, board)).toEqual({
      x: S,
      y: S,
      width: 5 * S,
      height: 3 * S,
    });
    expect(draggedArea(area, 'ne', S, S, board)).toEqual({
      x: 2 * S,
      y: 3 * S,
      width: 5 * S,
      height: S,
    });
    expect(draggedArea(area, 'sw', S, 0, board)).toEqual({
      x: 3 * S,
      y: 2 * S,
      width: 3 * S,
      height: 2 * S,
    });
  });

  it('keeps a resized area at least a square each way, and on the board', () => {
    expect(draggedArea(area, 'se', -10 * S, -10 * S, board)).toEqual({
      x: 2 * S,
      y: 2 * S,
      width: S,
      height: S,
    });
    expect(draggedArea(area, 'nw', -10 * S, -10 * S, board)).toEqual({
      x: 0,
      y: 0,
      width: 6 * S,
      height: 4 * S,
    });
  });

  it('snaps to the squares of a board that has grown up and left', () => {
    const grown = { originX: -35, originY: -35, worldWidth: 20 * S, worldHeight: 10 * S };
    expect(
      draggedArea({ x: -35, y: -35, width: S, height: S }, 'move', 80, 0, grown),
    ).toMatchObject({
      x: 35,
      y: -35,
    });
  });
});
