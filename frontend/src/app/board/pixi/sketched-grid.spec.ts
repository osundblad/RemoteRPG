import { describe, expect, it } from 'vitest';
import { GRID_SIZE } from './board-context';
import { edgeSeed, gridEdges, MapRect, SKETCH, sketchedGrid } from './sketched-grid';

/** A board of 10 by 8 squares whose top left corner is off 0, as a grown board's is. */
const BOARD: MapRect = { x: -140, y: 70, width: 10 * GRID_SIZE, height: 8 * GRID_SIZE };

describe('gridEdges', () => {
  it('gives every edge of every square once, on a board wholly in sight', () => {
    const edges = gridEdges(BOARD, { x: -1000, y: -1000, width: 5000, height: 5000 });
    // 11 vertical lines of 8 edges, 9 horizontal lines of 10.
    expect(edges).toHaveLength(11 * 8 + 9 * 10);
    expect(edges[0]).toEqual([-140, 70, -140, 140]);
    expect(edges.at(-1)).toEqual([
      -140 + 9 * GRID_SIZE,
      70 + 8 * GRID_SIZE,
      -140 + 10 * GRID_SIZE,
      70 + 8 * GRID_SIZE,
    ]);
    expect(new Set(edges.map((e) => e.join())).size).toBe(edges.length);
  });

  it('gives only the edges of the squares in sight, whole, however little of them shows', () => {
    // From a bit into the third column and second row to a bit into the fourth column and third row.
    const area = {
      x: -140 + 2.5 * GRID_SIZE,
      y: 70 + 1.2 * GRID_SIZE,
      width: GRID_SIZE,
      height: GRID_SIZE,
    };
    const edges = gridEdges(BOARD, area);
    // Columns 2 to 4 (3 lines) over rows 1 to 3 (2 edges each), rows 1 to 3 (3 lines) over columns 2 to 4 (2 each).
    expect(edges).toHaveLength(3 * 2 + 3 * 2);
    for (const [x1, y1, x2, y2] of edges) {
      expect(Math.hypot(x2 - x1, y2 - y1)).toBe(GRID_SIZE);
      expect((x1 - BOARD.x) % GRID_SIZE).toBe(0);
      expect((y1 - BOARD.y) % GRID_SIZE).toBe(0);
    }
  });

  it('gives none outside the board', () => {
    expect(gridEdges(BOARD, { x: 2000, y: 2000, width: 500, height: 500 })).toEqual([]);
    const edges = gridEdges(BOARD, { x: -1000, y: 70, width: 900, height: 70 });
    expect(edges.every(([x1, , x2]) => x1 >= BOARD.x && x2 <= BOARD.x + BOARD.width)).toBe(true);
  });
});

describe('edgeSeed', () => {
  it('is a whole number Rough.js takes, the same for the same edge and another for the edge next to it', () => {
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
  const area = { x: -140, y: 70, width: 3 * GRID_SIZE, height: 2 * GRID_SIZE };

  it('draws each edge in sight as two strokes, each starting with a move', () => {
    const ops = sketchedGrid(BOARD, area);
    const moves = ops.filter((op) => op.op === 'move');
    expect(moves).toHaveLength(2 * gridEdges(BOARD, area).length);
    expect(ops[0].op).toBe('move');
    expect(ops.every((op) => ['move', 'bcurveTo', 'lineTo'].includes(op.op))).toBe(true);
  });

  it('draws the same strokes for the same view, every time', () => {
    expect(sketchedGrid(BOARD, area)).toEqual(sketchedGrid(BOARD, area));
  });

  it('strays from the straight grid by a little only, so the squares stay squares', () => {
    const edges = gridEdges(BOARD, area);
    const ops = sketchedGrid(BOARD, area);
    // Each edge's two strokes follow it in order: every point of them is near that edge's line.
    let moves = 0;
    let furthest = 0;
    for (const op of ops) {
      if (op.op === 'move') {
        moves++;
      }
      const [x1, y1, x2, y2] = edges[Math.floor((moves - 1) / 2)];
      for (let k = 0; k < op.data.length; k += 2) {
        const [px, py] = [op.data[k], op.data[k + 1]];
        const off = x1 === x2 ? Math.abs(px - x1) : Math.abs(py - y1);
        const along = x1 === x2 ? py - Math.min(y1, y2) : px - Math.min(x1, x2);
        furthest = Math.max(furthest, off);
        expect(along).toBeGreaterThan(-3 * SKETCH.maxRandomnessOffset);
        expect(along).toBeLessThan(GRID_SIZE + 3 * SKETCH.maxRandomnessOffset);
      }
    }
    expect(furthest).toBeGreaterThan(0);
    expect(furthest).toBeLessThan(0.1 * GRID_SIZE);
  });
});
