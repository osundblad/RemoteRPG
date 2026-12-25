import { describe, expect, it } from 'vitest';
import { bitAt, decodeBits, decodeRuns, FogMask, unexploredFog } from './fog-mask';

/** 4 x 2 cells of 10 px; visible: (1,0) and (3,1); explored: the whole top row plus (3,1). */
const fog = {
  originX: 0,
  originY: 0,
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

  it('counts the cells from the corner of a board that has grown up or left', () => {
    const grown = new FogMask({ ...fog, originX: -70, originY: -70 });
    expect(grown.isVisibleAt(-55, -65)).toBe(true);
    expect(grown.isVisibleAt(15, 5)).toBe(false);
  });

  it('treats everything outside the board and missing bytes as dark', () => {
    expect(mask.isVisibleAt(-1, 5)).toBe(false);
    expect(mask.isVisibleAt(500, 5)).toBe(false);
    expect(new FogMask({ ...fog, visible: '' }).isVisibleCell(1, 0)).toBe(false);
  });
});

describe('bitAt', () => {
  it('reads the bits from the lowest of each byte, and those past the end as not set', () => {
    const bits = decodeBits(btoa(String.fromCharCode(0b00000101, 0b10000000)));
    const set = Array.from({ length: 20 }, (_, i) => i).filter((i) => bitAt(bits, i));
    expect(set).toEqual([0, 2, 15]);
  });
});

describe('decodeRuns', () => {
  /** As the server writes them: `FogGridTests` has the same runs. */
  it('reads how much longer each run is than the one two before', () => {
    const cells = decodeRuns('2ATIAdMExQE=', 500, 255);

    expect(cells).toHaveLength(500);
    const set = [...cells.keys()].filter((i) => cells[i]);
    expect(set).toEqual([...Array.from({ length: 100 }, (_, i) => 300 + i), 402]);
    expect(cells[402]).toBe(255);
  });

  it('has nothing set without runs, and nothing past the last cell', () => {
    expect([...decodeRuns('', 3, 1)]).toEqual([0, 0, 0]);
    expect([...decodeRuns(btoa(String.fromCharCode(2, 20)), 3, 1)]).toEqual([0, 1, 1]);
  });
});

describe('unexploredFog', () => {
  it('covers the whole board with cells nothing has seen or explored', () => {
    const fog = unexploredFog({ originX: -70, originY: 0, worldWidth: 2100, worldHeight: 1400 });
    expect(fog).toMatchObject({ originX: -70, originY: 0, cols: 30, rows: 20 });
    const mask = new FogMask(fog);
    expect(mask.isExploredAt(0, 0)).toBe(false);
    expect(mask.isVisibleAt(1000, 700)).toBe(false);
  });
});
