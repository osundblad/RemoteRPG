import { describe, expect, it } from 'vitest';
import { hexGridEdges } from '../hex-grid';
import { GRID_SIZE } from './board-context';
import {
  edgeSeed,
  gridLines,
  MAX_OVERLAP,
  sketchedGrid,
  STROKE_SQUARES,
  strokesAlong,
} from './sketched-grid';
import { Rect } from '../rect';

/** A board of 30 by 20 squares whose top left corner is off 0, as a grown board's is. */
const BOARD: Rect = { x: -140, y: 70, width: 30 * GRID_SIZE, height: 20 * GRID_SIZE };
const RIGHT = BOARD.x + BOARD.width;
const BOTTOM = BOARD.y + BOARD.height;

describe('gridLines', () => {
  it('gives every grid line of a board wholly in sight, from edge to edge', () => {
    const lines = gridLines(BOARD, { x: -5000, y: -5000, width: 20000, height: 20000 });
    expect(lines).toHaveLength(31 + 21);
    expect(lines[0]).toEqual([-140, 70, -140, BOTTOM]);
    expect(lines[30]).toEqual([RIGHT, 70, RIGHT, BOTTOM]);
    expect(lines[31]).toEqual([-140, 70, RIGHT, 70]);
    expect(lines.at(-1)).toEqual([-140, BOTTOM, RIGHT, BOTTOM]);
  });

  it('gives the lines in or a square from the area, still whole, so they are drawn alike in any picture', () => {
    // Columns 5 to 7 and rows 3 to 4 in sight.
    const area = {
      x: -140 + 5.5 * GRID_SIZE,
      y: 70 + 3.5 * GRID_SIZE,
      width: 2 * GRID_SIZE,
      height: GRID_SIZE,
    };
    const lines = gridLines(BOARD, area);
    const xs = lines.filter(([x1, , x2]) => x1 === x2).map(([x]) => (x - BOARD.x) / GRID_SIZE);
    const ys = lines.filter(([, y1, , y2]) => y1 === y2).map(([, y]) => (y - BOARD.y) / GRID_SIZE);
    expect(xs).toEqual([5, 6, 7, 8]);
    expect(ys).toEqual([3, 4, 5]);
    for (const [x1, y1, x2, y2] of lines) {
      expect(x1 === x2 ? [y1, y2] : [x1, x2]).toEqual(x1 === x2 ? [70, BOTTOM] : [-140, RIGHT]);
    }
  });
});

describe('strokesAlong', () => {
  const line = [-140, 70, RIGHT, 70];

  it('draws a line in a few long strokes from its start to its end, each a little over the one before', () => {
    const strokes = strokesAlong(line, 7);
    expect(strokes.length).toBeGreaterThanOrEqual(Math.ceil(30 / STROKE_SQUARES[1]));
    expect(strokes.length).toBeLessThanOrEqual(Math.ceil(30 / STROKE_SQUARES[0]));
    expect(strokes[0].slice(0, 2)).toEqual([-140, 70]);
    expect(strokes.at(-1)!.slice(2)).toEqual([RIGHT, 70]);
    for (const [x1, y1, x2, y2] of strokes) {
      expect([y1, y2]).toEqual([70, 70]);
      const squares = (x2 - x1) / GRID_SIZE;
      expect(squares).toBeGreaterThanOrEqual(1.5);
      expect(squares).toBeLessThanOrEqual(STROKE_SQUARES[1] + MAX_OVERLAP + 1.5);
    }
    for (let k = 1; k < strokes.length; k++) {
      const overlap = (strokes[k - 1][2] - strokes[k][0]) / GRID_SIZE;
      expect(overlap).toBeGreaterThanOrEqual(0.05);
      expect(overlap).toBeLessThanOrEqual(MAX_OVERLAP);
    }
  });

  it('breaks the same line at the same places, another line at others', () => {
    expect(strokesAlong(line, 7)).toEqual(strokesAlong(line, 7));
    expect(strokesAlong(line, 8)).not.toEqual(strokesAlong(line, 7));
  });

  it('draws a short line in one stroke', () => {
    expect(strokesAlong([0, 0, 0, 2 * GRID_SIZE], 3)).toEqual([[0, 0, 0, 2 * GRID_SIZE]]);
  });
});

describe('edgeSeed', () => {
  it('is a whole number Rough.js takes, the same for the same stroke and another for the one next to it', () => {
    const seed = edgeSeed([0, 0, 0, 70]);
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThan(0);
    expect(seed).toBeLessThan(2 ** 31);
    expect(edgeSeed([0, 0, 0, 70])).toBe(seed);
    const nearby = [
      [0, 70, 0, 140],
      [70, 0, 70, 70],
      [0, 0, 70, 0],
    ].map(edgeSeed);
    expect(new Set([seed, ...nearby]).size).toBe(4);
  });
});

describe('sketchedGrid', () => {
  const area = {
    x: -140 + 4 * GRID_SIZE,
    y: 70 + 2 * GRID_SIZE,
    width: 10 * GRID_SIZE,
    height: 6 * GRID_SIZE,
  };

  it('draws each stroke near the area once, as one curve', () => {
    const ops = sketchedGrid(BOARD, area);
    const moves = ops.filter((op) => op.op === 'move');
    const strokes = gridLines(BOARD, area).flatMap((line) => strokesAlong(line, edgeSeed(line)));
    expect(moves.length).toBeGreaterThan(0);
    expect(moves.length).toBeLessThanOrEqual(strokes.length);
    expect(ops.every((op) => op.op === 'move' || op.op === 'bcurveTo')).toBe(true);
    // One curve per stroke: a stroke is drawn once, not twice.
    expect(ops.filter((op) => op.op === 'bcurveTo')).toHaveLength(moves.length);
  });

  it('draws the same strokes for the same view, every time', () => {
    expect(sketchedGrid(BOARD, area)).toEqual(sketchedGrid(BOARD, area));
  });

  it('stays close to the straight grid, so the squares stay squares', () => {
    const ops = sketchedGrid(BOARD, area);
    // Each stroke is a move and a curve along a vertical or horizontal line: its points stay near that line.
    for (let k = 0; k < ops.length; k += 2) {
      const [sx, sy] = ops[k].data;
      const curve = ops[k + 1].data;
      const [ex, ey] = curve.slice(4);
      const vertical = Math.abs(ey - sy) > Math.abs(ex - sx);
      const onLine = vertical
        ? BOARD.x + Math.round((sx - BOARD.x) / GRID_SIZE) * GRID_SIZE
        : BOARD.y + Math.round((sy - BOARD.y) / GRID_SIZE) * GRID_SIZE;
      for (let i = 0; i < curve.length; i += 2) {
        const off = vertical ? curve[i] - onLine : curve[i + 1] - onLine;
        expect(Math.abs(off)).toBeLessThan(0.1 * GRID_SIZE);
      }
    }
  });

  it('draws a hex grid one side a stroke, near where each side runs', () => {
    const sides = hexGridEdges('HEX_POINTY', BOARD, area);
    const ops = sketchedGrid(BOARD, area, 'HEX_POINTY');
    const moves = ops.filter((op) => op.op === 'move');
    expect(moves).toHaveLength(sides.length);
    expect(ops.filter((op) => op.op === 'bcurveTo')).toHaveLength(sides.length);
    for (let k = 0; k < sides.length; k++) {
      const [x1, y1] = sides[k];
      const [sx, sy] = ops[2 * k].data;
      expect(Math.hypot(sx - x1, sy - y1)).toBeLessThan(4);
    }
    expect(sketchedGrid(BOARD, area, 'HEX_POINTY')).toEqual(ops);
  });
});
