import { describe, expect, it } from 'vitest';
import { decodeSights, FogMask, unexploredFog } from './fog-mask';

/** 4 x 2 cells of 10 px; visible: (1,0) and (3,1); explored: the whole top row plus (3,1). */
const fog = {
  originX: 0,
  originY: 0,
  cellSize: 10,
  cols: 4,
  rows: 2,
  visible: btoa(String.fromCharCode(0b10000010)),
  explored: btoa(String.fromCharCode(0b10001111)),
  sight: '',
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

describe('decodeSights', () => {
  function encode(values: number[]): string {
    const view = new DataView(new ArrayBuffer(values.length * 4));
    values.forEach((v, i) => view.setFloat32(i * 4, v)); // big-endian, as Java writes it
    return btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
  }

  it('reads each PC position, radius and polygon', () => {
    const sights = decodeSights(
      encode([210, 210, 420, 3, 0, 0, 400, 0, 400, 300, 50, 60, 70, 1, 1.5, 2.5]),
    );

    expect(sights).toHaveLength(2);
    expect(sights[0]).toMatchObject({ x: 210, y: 210, radius: 420 });
    expect([...sights[0].polygon]).toEqual([0, 0, 400, 0, 400, 300]);
    expect(sights[1]).toMatchObject({ x: 50, y: 60, radius: 70 });
    expect([...sights[1].polygon]).toEqual([1.5, 2.5]);
  });

  it('has nothing for fog saved without fields of vision', () => {
    expect(decodeSights('')).toEqual([]);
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
