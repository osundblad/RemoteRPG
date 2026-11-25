import { describe, expect, it } from 'vitest';
import { FogMask } from '../fog-mask';
import { fogPixels, litPixels } from './fog-pixels';

/** 4 x 2 cells; visible: (1,0) and (3,1); explored: the whole top row plus (3,1). */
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
const mask = new FogMask(fog);

/** The alpha byte of the cell's pixel. */
function alpha(pixels: Uint8ClampedArray, col: number, row: number): number {
  return pixels[(row * fog.cols + col) * 4 + 3];
}

describe('fogPixels', () => {
  it('is a pixel per cell in the color of the fog', () => {
    const pixels = fogPixels(fog, mask, false, true);
    expect(pixels).toHaveLength(4 * 2 * 4);
    expect([...pixels.slice(0, 3)]).toEqual([0x08, 0x08, 0x0c]);
  });

  it('hides unexplored areas from players, and darkens explored ones', () => {
    const pixels = fogPixels(fog, mask, false, false);
    expect(alpha(pixels, 0, 1)).toBe(255);
    expect(alpha(pixels, 0, 0)).toBe(153);
  });

  it('lets the game master see through it', () => {
    const pixels = fogPixels(fog, mask, true, false);
    expect(alpha(pixels, 0, 1)).toBe(140);
    expect(alpha(pixels, 0, 0)).toBe(64);
  });

  it('clears the cells seen now only when asked, for fog without exact fields of vision', () => {
    expect(alpha(fogPixels(fog, mask, false, true), 1, 0)).toBe(0);
    expect(alpha(fogPixels(fog, mask, false, true), 3, 1)).toBe(0);
    expect(alpha(fogPixels(fog, mask, false, false), 1, 0)).toBe(153);
  });
});

describe('litPixels', () => {
  it('is opaque where a cell, or one next to it, is seen, and clear elsewhere', () => {
    const wide = { ...fog, cols: 8, visible: btoa(String.fromCharCode(0b00000010, 0)) };
    const pixels = litPixels(wide, new FogMask(wide));
    const alphas = Array.from({ length: 16 }, (_, i) => pixels[i * 4 + 3] > 0);
    const row = [true, true, true, false, false, false, false, false];
    expect(alphas).toEqual([...row, ...row]);
  });
});
