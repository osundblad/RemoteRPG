import { describe, expect, it } from 'vitest';
import { Fog, Floor } from '../../core/models';
import { mapObject, note, stroke, token, wall } from '../../../testing/pixi-board';
import { leftOff, LeftOff, leftOffWords } from './off-board';

describe('leftOff', () => {
  const from = { left: 0, top: 0, right: 1400, bottom: 1400 };
  const to = { left: 0, top: 0, right: 700, bottom: 700 };
  const empty = {
    tokens: [],
    notes: [],
    objects: [],
    walls: [],
    strokes: [],
    floors: [],
    fog: null,
  };
  const nothing: LeftOff = {
    pcs: 0,
    npcs: 0,
    objects: 0,
    walls: 0,
    floors: 0,
    drawings: 0,
    notes: 0,
    explored: false,
  };

  /** Fog over the old board in 70-pixel cells, with these cells (column, row) explored. */
  function fog(...explored: [number, number][]): Fog {
    const cols = 20;
    const bytes = new Uint8Array(Math.ceil((cols * 20) / 8));
    for (const [col, row] of explored) {
      const index = row * cols + col;
      bytes[index >> 3] |= 1 << (index & 7);
    }
    const bits = btoa(String.fromCharCode(...bytes));
    return {
      originX: 0,
      originY: 0,
      cellSize: 70,
      cols,
      rows: 20,
      visible: bits,
      explored: bits,
      sight: '',
    };
  }

  it('counts what was on the board and is past the new edges, by kind', () => {
    const floor = { id: 'f', points: [600, 600, 800, 600, 800, 800] } as Floor;
    const left = leftOff(
      {
        ...empty,
        tokens: [
          token({ id: 'aria', type: 'PC', x: 1000, y: 100 }),
          token({ id: 'orc', x: 100, y: 1000 }),
          token({ id: 'kept', type: 'PC', x: 350, y: 350 }),
          token({ id: 'alreadyOff', x: -500, y: 100 }),
        ],
        notes: [note({ id: 'n', x: 900, y: 900 })],
        objects: [mapObject({ id: 'o', x: 1200, y: 50 }), mapObject({ id: 'in', x: 100, y: 100 })],
        walls: [
          wall({ id: 'across', x1: 600, y1: 100, x2: 800, y2: 100 }),
          wall({ id: 'inside', x1: 0, y1: 0, x2: 140, y2: 0 }),
          wall({ id: 'outside', x1: 900, y1: 900, x2: 1000, y2: 900 }),
        ],
        strokes: [
          stroke({ id: 's', points: [10, 10, 690, 690] }),
          stroke({ id: 'off', points: [900, 10, 950, 10] }),
        ],
        floors: [floor],
      },
      from,
      to,
    );

    expect(left).toEqual({
      ...nothing,
      pcs: 1,
      npcs: 1,
      objects: 1,
      walls: 2,
      floors: 1,
      drawings: 1,
      notes: 1,
    });
  });

  it('tells whether something explored lies past the new edges', () => {
    expect(leftOff({ ...empty, fog: fog([2, 2], [9, 9]) }, from, to).explored).toBe(false);
    expect(leftOff({ ...empty, fog: fog([2, 2], [10, 3]) }, from, to).explored).toBe(true);
  });

  describe('in words', () => {
    it('is nothing when nothing is left off', () => {
      expect(leftOffWords(nothing)).toBeNull();
    });

    it('counts the things, one or many', () => {
      expect(leftOffWords({ ...nothing, pcs: 2, walls: 14 })).toBe(
        '2 PCs and 14 walls end up off the board.',
      );
      expect(leftOffWords({ ...nothing, npcs: 1 })).toBe('1 NPC ends up off the board.');
      expect(
        leftOffWords({ ...nothing, objects: 1, floors: 2, drawings: 1, notes: 3, pcs: 1 }),
      ).toBe('1 PC, 1 object, 2 floors, 1 drawing and 3 notes end up off the board.');
    });

    it('says what is forgotten of what was explored', () => {
      expect(leftOffWords({ ...nothing, pcs: 2, walls: 14, explored: true })).toBe(
        '2 PCs and 14 walls end up off the board; what the PCs explored there is forgotten.',
      );
      expect(leftOffWords({ ...nothing, explored: true })).toBe(
        'What the PCs explored past the new edges is forgotten.',
      );
    });
  });
});
