import { describe, expect, it } from 'vitest';
import { FogMask } from './fog-mask';

/** 4 x 2 cells of 10 px; visible: (1,0) and (3,1); explored: the whole top row plus (3,1). */
const fog = {
  cellSize: 10,
  cols: 4,
  rows: 2,
  visible: btoa(String.fromCharCode(0b10000010)),
  explored: btoa(String.fromCharCode(0b10001111)),
};

describe('FogMask', () => {
  const mask = new FogMask(fog);

  it('reads visible cells', () => {
    expect(mask.isVisibleCell(1, 0)).toBe(true);
    expect(mask.isVisibleCell(3, 1)).toBe(true);
    expect(mask.isVisibleCell(0, 0)).toBe(false);
  });

  it('reads explored cells', () => {
    expect([0, 1, 2, 3].every((col) => mask.isExploredCell(col, 0))).toBe(true);
    expect(mask.isExploredCell(0, 1)).toBe(false);
  });

  it('looks up board pixels', () => {
    expect(mask.isVisibleAt(15, 5)).toBe(true);
    expect(mask.isVisibleAt(35, 15)).toBe(true);
    expect(mask.isVisibleAt(5, 5)).toBe(false);
  });

  it('treats everything outside the board and missing bytes as dark', () => {
    expect(mask.isVisibleAt(-1, 5)).toBe(false);
    expect(mask.isVisibleAt(500, 5)).toBe(false);
    expect(new FogMask({ ...fog, visible: '' }).isVisibleCell(1, 0)).toBe(false);
  });
});
