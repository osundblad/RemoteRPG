import { describe, expect, it } from 'vitest';
import { wall } from '../../../testing/pixi-board';
import { Fog, Wall } from '../../core/models';
import { blocksView, fogPicture } from './fog-edges';

/** Fog of 10 by 4 cells of 14 pixels; the cells left of column {@code edge} explored (60), the rest not (255). */
function fogOf(edge: number): { fog: Fog; alphas: Uint8ClampedArray } {
  const fog = { originX: 0, originY: 0, cellSize: 14, cols: 10, rows: 4 } as Fog;
  const alphas = new Uint8ClampedArray(40).map((_, i) => (i % 10 < edge ? 60 : 255));
  return { fog, alphas };
}

/** The alpha of the picture at a board point. */
function at(picture: ReturnType<typeof fogPicture>, fog: Fog, x: number, y: number): number {
  const px = Math.floor((x / fog.cellSize) * picture.perCell);
  const py = Math.floor((y / fog.cellSize) * picture.perCell);
  return picture.data[(py * picture.width + px) * 4 + 3];
}

describe('fogPicture', () => {
  it('is several pixels a cell, in the fog’s color, at most 2 board pixels each', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0x08080c, []);
    expect(picture.perCell).toBe(7);
    expect([picture.width, picture.height]).toEqual([70, 28]);
    expect([...picture.data.slice(0, 4)]).toEqual([8, 8, 12, 60]);
  });

  it('blends the edge of what is explored softly over a cell, as stretching a pixel a cell does', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0, []);
    expect(at(picture, fog, 50, 20)).toBe(60); // past the middle of the last explored cell
    const between = at(picture, fog, 70, 20); // between the centres
    expect(between).toBeGreaterThan(120);
    expect(between).toBeLessThan(200);
    expect(at(picture, fog, 80, 20)).toBeGreaterThan(200);
    expect(at(picture, fog, 90, 20)).toBe(255);
  });

  it('stops the edge at a wall between the cells', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0, [
      wall({ id: 'w', x1: 70, y1: -14, x2: 70, y2: 70 }),
    ]);
    expect(at(picture, fog, 68, 20)).toBe(60);
    expect(at(picture, fog, 72, 20)).toBe(255);
  });

  /** A wall on a half square runs through the middle of a column of cells, explored from the side it was seen from. */
  it('keeps a column of cells under a wall from spilling over it', () => {
    const { fog, alphas } = fogOf(6); // column 5, under the wall at x = 77, counts as explored
    const picture = fogPicture(fog, alphas, 0, [
      wall({ id: 'w', x1: 77, y1: -14, x2: 77, y2: 70 }),
    ]);
    expect(at(picture, fog, 74, 20)).toBe(60);
    expect(at(picture, fog, 80, 20)).toBe(255);
    for (let y = 1; y < 56; y += 2) {
      expect(at(picture, fog, 79, y)).toBe(255);
    }
  });

  it('blends past the end of a wall, and past doors and windows that are open', () => {
    const { fog, alphas } = fogOf(5);
    const short = fogPicture(fog, alphas, 0, [wall({ id: 'w', x1: 70, y1: 0, x2: 70, y2: 28 })]);
    expect(at(short, fog, 72, 10)).toBe(255);
    expect(at(short, fog, 72, 50)).toBeLessThan(255);

    const open: Wall = wall({
      id: 'd',
      kind: 'DOOR',
      doorOpen: true,
      x1: 70,
      y1: -14,
      x2: 70,
      y2: 70,
    });
    expect(blocksView(open)).toBe(false);
    expect(at(fogPicture(fog, alphas, 0, [open]), fog, 72, 20)).toBeLessThan(255);
    for (const kind of ['WALL', 'SECRET_DOOR', 'DOOR', 'WINDOW'] as const) {
      expect(blocksView(wall({ id: kind, kind }))).toBe(true);
    }
  });

  it('keeps its size, and its pixels, within 2048 on a large board', () => {
    const fog = { originX: 0, originY: 0, cellSize: 64, cols: 313, rows: 313 } as Fog;
    const picture = fogPicture(fog, new Uint8ClampedArray(313 * 313).fill(255), 0, []);
    expect(picture.perCell).toBe(6);
    expect(picture.width).toBeLessThanOrEqual(2048);
  });

  it('is quick among many walls', () => {
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 150, rows: 100 } as Fog;
    // A checkerboard of explored squares: an edge in every square.
    const alphas = new Uint8ClampedArray(150 * 100).map((_, i) =>
      (Math.floor((i % 150) / 5) + Math.floor(i / 750)) % 2 ? 60 : 255,
    );
    const walls = Array.from({ length: 2000 }, (_, i) =>
      wall({
        id: `${i}`,
        x1: (i % 50) * 42,
        y1: Math.floor(i / 50) * 35,
        x2: (i % 50) * 42 + 35,
        y2: Math.floor(i / 50) * 35,
      }),
    );
    const started = performance.now();
    fogPicture(fog, alphas, 0, walls);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
