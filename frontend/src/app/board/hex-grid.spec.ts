import { describe, expect, it } from 'vitest';
import { HEX_RADIUS, hexAt, hexCorners } from '../core/hexes';
import type { GridShape } from '../core/models';
import { hexGridEdges } from './hex-grid';

const BOARD = { x: 0, y: 0, width: 700, height: 490 };

/** A side the same whichever way it was drawn, to nine decimals. */
const key = ([x1, y1, x2, y2]: readonly number[]) => {
  const a = `${x1.toFixed(9)},${y1.toFixed(9)}`;
  const b = `${x2.toFixed(9)},${y2.toFixed(9)}`;
  return a < b ? `${a} ${b}` : `${b} ${a}`;
};

describe('hexGridEdges', () => {
  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'gives each side of the %s hexes on the board once, whole inside the board',
    (shape) => {
      const edges = hexGridEdges(shape, BOARD);
      const keys = edges.map(key);
      expect(new Set(keys).size).toBe(keys.length);
      // Every side of a hex well inside the board is there, whole.
      const inside = hexAt(shape, 350, 245);
      const corners = hexCorners(shape, inside);
      for (let i = 0; i < 6; i++) {
        const [a, b] = [corners[i], corners[(i + 1) % 6]];
        expect(keys).toContain(key([a.x, a.y, b.x, b.y]));
      }
      for (const [x1, y1, x2, y2] of edges) {
        for (const [x, y] of [
          [x1, y1],
          [x2, y2],
        ]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(700);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(490);
        }
        expect(Math.hypot(x2 - x1, y2 - y1)).toBeLessThanOrEqual(HEX_RADIUS + 1e-9);
      }
    },
  );

  it('cuts the sides crossing the edge of the board off there', () => {
    const edges = hexGridEdges('HEX_FLAT', BOARD);
    const cut = edges.filter(
      ([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1) < HEX_RADIUS - 1e-6,
    );
    expect(cut.length).toBeGreaterThan(0);
    expect(
      cut.every(([x1, y1, x2, y2]) =>
        [x1, y1, x2, y2].some((n) => n === 0 || n === 700 || n === 490),
      ),
    ).toBe(true);
  });

  it('mirrors flat-top hexes from pointy-top ones along the diagonal', () => {
    const pointy = hexGridEdges('HEX_POINTY', { x: 0, y: 0, width: 490, height: 700 }).map(key);
    const flat = hexGridEdges('HEX_FLAT', BOARD)
      .map(([x1, y1, x2, y2]) => [y1, x1, y2, x2])
      .map(key);
    expect(new Set(flat)).toEqual(new Set(pointy));
  });

  it('keeps to the area and a hex around it, the sides the same as for the whole board', () => {
    const board = { x: 0, y: 0, width: 7000, height: 7000 };
    const area = { x: 3500, y: 3500, width: 140, height: 140 };
    const near = hexGridEdges('HEX_POINTY', board, area);
    const all = new Set(hexGridEdges('HEX_POINTY', board).map(key));
    expect(near.length).toBeGreaterThan(20);
    expect(near.length).toBeLessThan(200);
    expect(near.every((e) => all.has(key(e)))).toBe(true);
    expect(
      near.every(
        ([x1, y1]) => x1 > 3500 - 200 && x1 < 3640 + 200 && y1 > 3500 - 200 && y1 < 3640 + 200,
      ),
    ).toBe(true);
    // The same view, the same list.
    expect(hexGridEdges('HEX_POINTY', board, area)).toEqual(near);
  });
});
