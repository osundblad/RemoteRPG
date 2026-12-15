import { describe, expect, it } from 'vitest';
import { hexAt, hexCentre } from '../core/hexes';
import type { GridShape } from '../core/models';
import { alongTheGrid, linedUp, PicturePlacement, stepsGuess } from './line-up';

/** Where a point of the picture (in its own pixels) lies on the board. */
const onBoard = (p: PicturePlacement, u: number, v: number) => ({
  x: p.offsetX + u * p.scale,
  y: p.offsetY + v * p.scale,
});

describe('line up the grid', () => {
  it('guesses the steps between two points at the present scale, at least one', () => {
    expect(stepsGuess({ x: 0, y: 0 }, { x: 700, y: 0 })).toBe(10);
    expect(stepsGuess({ x: 0, y: 0 }, { x: 10, y: 10 })).toBe(1);
  });

  it.each<[GridShape, number, boolean]>([
    ['SQUARES', 0, true],
    ['SQUARES', 90, true],
    ['SQUARES', 8, true],
    ['SQUARES', 45, false],
    ['HEX_POINTY', 0, true],
    ['HEX_POINTY', 60, true],
    ['HEX_POINTY', -120, true],
    ['HEX_POINTY', 90, false],
    ['HEX_FLAT', 90, true],
    ['HEX_FLAT', 30, true],
    ['HEX_FLAT', 0, false],
  ])('on %s takes a line at %s° as along the grid: %s', (shape, degrees, along) => {
    const angle = (degrees * Math.PI) / 180;
    expect(
      alongTheGrid(
        shape,
        { x: 100, y: 100 },
        { x: 100 + 500 * Math.cos(angle), y: 100 + 500 * Math.sin(angle) },
      ),
    ).toBe(along);
  });

  it('scales a picture of squares so the clicked middles lie on the middles of squares that far apart', () => {
    // The picture's squares are 50 pixels and their middles at 25 + 50n; it lies at 80% from (13, -7).
    const placement = { scale: 0.8, offsetX: 13, offsetY: -7 };
    const first = onBoard(placement, 125, 75);
    const second = onBoard(placement, 125 + 8 * 50, 75);

    const result = linedUp(placement, first, second, 8, 'SQUARES');

    expect(result.scale).toBe(1.4);
    for (const [u, v] of [
      [125, 75],
      [525, 75],
      [1025, 575],
    ]) {
      const p = onBoard(result, u, v);
      expect((p.x - 35) / 70).toBeCloseTo(Math.round((p.x - 35) / 70), 1);
      expect((p.y - 35) / 70).toBeCloseTo(Math.round((p.y - 35) / 70), 1);
    }
  });

  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'scales and moves a picture of %s so its hex middles lie on the map’s',
    (shape) => {
      // The picture has the same hexes 1.3 times the map's size, its hex (q, r) at 1.3 times the map's middle.
      const picture = (q: number, r: number) => {
        const c = hexCentre(shape, { q, r });
        return { u: c.x * 1.3 + 17, v: c.y * 1.3 + 9 };
      };
      const placement = { scale: 1, offsetX: 40, offsetY: 25 };
      const a = picture(2, 3);
      const b = picture(2 + 9, 3); // nine hexes along a straight line
      const result = linedUp(
        placement,
        onBoard(placement, a.u, a.v),
        onBoard(placement, b.u, b.v),
        9,
        shape,
      );

      expect(result.scale).toBeCloseTo(1 / 1.3, 4);
      // Every hex middle of the picture now lies within a pixel of one of the map's, the same way apart.
      const p0 = picture(0, 0);
      const at0 = onBoard(result, p0.u, p0.v);
      for (const [q, r] of [
        [0, 0],
        [5, -2],
        [12, 7],
      ]) {
        const p = picture(q, r);
        const at = onBoard(result, p.u, p.v);
        const offset = {
          x: at0.x - hexCentre(shape, { q: 0, r: 0 }).x,
          y: at0.y - hexCentre(shape, { q: 0, r: 0 }).y,
        };
        const map = hexCentre(shape, { q, r });
        expect(at.x - offset.x).toBeCloseTo(map.x, 0);
        expect(at.y - offset.y).toBeCloseTo(map.y, 0);
      }
      // And the first one clicked lies on a hex middle of the map.
      const first = onBoard(result, a.u, a.v);
      const nearest = hexCentre(shape, hexAt(shape, first.x, first.y));
      expect(Math.hypot(nearest.x - first.x, nearest.y - first.y)).toBeLessThan(1);
    },
  );
});
