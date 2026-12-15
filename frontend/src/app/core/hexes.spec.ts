import {
  HEX_RADIUS,
  HEX_ROW,
  Hex,
  hexAt,
  hexCentre,
  hexCorners,
  hexCount,
  hexesIn,
  hexesWithin,
  hexShift,
  hexSnapPoint,
  hexFootprint,
  hexNeighbours,
  hexSideMiddles,
  hexSpot,
  hexSteps,
  isHexes,
  nearestHexCorner,
  squaresForHexes,
} from './hexes';
import type { GridShape } from './models';

const SHAPES: GridShape[] = ['HEX_FLAT', 'HEX_POINTY'];

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

describe('hexes', () => {
  /**
   * Where tokens land and the hexes they take, as the server's Hexes worked them out (HexesTests' cases): the client
   * must reach the same bits, or a big token's preview would show other hexes than where it lands. The sixth case of
   * each is a token of 2 put down in the middle of a hex, as near all six corners, where the first in order wins.
   */
  const SERVER: [GridShape, number, number, number, number, number, string][] = [
    ['HEX_FLAT', 100.0, 100.0, 1.0, 101.0362971081845, 70.0, '0,1'],
    ['HEX_FLAT', 300.0, 300.0, 2.0, 303.10889132455355, 280.0, '1,4 1,5 2,4'],
    ['HEX_FLAT', 123.4, 77.7, 2.0, 141.4508159514583, 70.0, '-1,2 0,1 0,2'],
    [
      'HEX_FLAT',
      -50.0,
      33.0,
      4.0,
      -40.414518843273804,
      35.0,
      '-1,-1 -1,0 0,-2 0,-1 0,0 1,-3 1,-2 1,-1 1,0 2,-3 2,-2 2,-1',
    ],
    ['HEX_FLAT', 0.0, 0.0, 3.0, -20.2072594216369, 0.0, '-1,-1 -1,0 0,-2 0,-1 0,0 1,-2 1,-1'],
    ['HEX_FLAT', 35.0, 40.4145188432738, 2.0, 20.207259421636902, 70.0, '0,0 1,-1 1,0'],
    ['HEX_FLAT', 1000.5, 999.25, 0.5, 1010.362971081845, 1015.0, '6,16'],
    ['HEX_POINTY', 100.0, 100.0, 1.0, 70.0, 101.0362971081845, '0,1'],
    ['HEX_POINTY', 300.0, 300.0, 2.0, 280.0, 303.10889132455355, '1,4 1,5 2,4'],
    ['HEX_POINTY', 123.4, 77.7, 2.0, 105.0, 80.82903768654761, '0,1 1,0 1,1'],
    [
      'HEX_POINTY',
      -50.0,
      33.0,
      4.0,
      -70.0,
      20.207259421636902,
      '-3,0 -3,1 -2,-1 -2,0 -2,1 -1,-2 -1,-1 -1,0 -1,1 0,-2 0,-1 0,0',
    ],
    ['HEX_POINTY', 0.0, 0.0, 3.0, 0.0, -20.2072594216369, '-1,-1 -1,0 0,-2 0,-1 0,0 1,-2 1,-1'],
    ['HEX_POINTY', 35.0, 40.4145188432738, 2.0, 35.0, 0.0, '0,-1 0,0 1,-1'],
    ['HEX_POINTY', 1000.5, 999.25, 0.5, 1015.0, 1010.362971081845, '6,16'],
  ];

  it.each(SERVER)(
    'on %s a token put down at (%d, %d) of size %d lands and takes its hexes as on the server',
    (shape, x, y, size, spotX, spotY, hexes) => {
      expect(hexSpot(shape, x, y, size)).toEqual({ x: spotX, y: spotY });
      expect(
        hexFootprint(shape, x, y, size)
          .map((h) => `${h.q},${h.r}`)
          .join(' '),
      ).toBe(hexes);
    },
  );

  it.each(SHAPES)('on %s the first hex touches the board’s top and left edges', (shape) => {
    const corners = hexCorners(shape, { q: 0, r: 0 });
    expect(Math.min(...corners.map((c) => c.x))).toBe(0);
    expect(Math.min(...corners.map((c) => c.y))).toBe(0);
  });

  it('puts pointy-top hexes in rows and flat-top ones in columns', () => {
    expect(hexCentre('HEX_POINTY', { q: 1, r: 0 })).toEqual({ x: 105, y: HEX_RADIUS });
    expect(hexCentre('HEX_FLAT', { q: 1, r: 0 })).toEqual({ x: HEX_RADIUS, y: 105 });
    expect(HEX_ROW).toBeCloseTo(60.622, 3);
  });

  it.each(SHAPES)('on %s a point lies in the hex whose middle is nearest', (shape) => {
    for (let x = -200; x <= 200; x += 7.3) {
      for (let y = -200; y <= 200; y += 6.1) {
        const inside = hexAt(shape, x, y);
        const nearest = hexesWithin(inside, 1).reduce((best, h) =>
          distance(hexCentre(shape, h), { x, y }) < distance(hexCentre(shape, best), { x, y })
            ? h
            : best,
        );
        expect(inside).toEqual(nearest);
      }
    }
  });

  it.each(SHAPES)('on %s neighbours are a step and a hex width apart', (shape) => {
    const hex: Hex = { q: 2, r: -3 };
    const middle = hexCentre(shape, hex);
    expect(hexAt(shape, middle.x, middle.y)).toEqual(hex);
    for (const next of hexNeighbours(hex)) {
      expect(hexSteps(next, hex)).toBe(1);
      expect(distance(hexCentre(shape, next), middle)).toBeCloseTo(70, 9);
    }
  });

  it('counts the steps between hexes and lists those within some', () => {
    expect(hexSteps({ q: 0, r: 0 }, { q: 3, r: -1 })).toBe(3);
    expect(hexSteps({ q: 0, r: 0 }, { q: -2, r: -2 })).toBe(4);
    expect(hexesWithin({ q: 5, r: 5 }, 2)).toHaveLength(19);
  });

  it.each(SHAPES)('on %s a corner is the same point from each of its three hexes', (shape) => {
    for (const hex of hexesWithin({ q: 7, r: -4 }, 2)) {
      for (const corner of hexCorners(shape, hex)) {
        const sharing = hexesWithin(hex, 1).filter((h) =>
          hexCorners(shape, h).some((c) => c.x === corner.x && c.y === corner.y),
        );
        expect(sharing).toHaveLength(3);
        expect(hexSpot(shape, corner.x, corner.y, 2)).toEqual(corner);
      }
      for (const side of hexSideMiddles(shape, hex)) {
        expect(distance(side, hexCentre(shape, hex))).toBeCloseTo(35, 5);
      }
    }
  });

  it.each(SHAPES)('on %s the nearest corner is one of the hex the point lies in', (shape) => {
    const corner = nearestHexCorner(shape, 20, 30);
    expect(hexCorners(shape, hexAt(shape, 20, 30))).toContainEqual(corner);
    expect(distance(corner, { x: 20, y: 30 })).toBeLessThanOrEqual(HEX_RADIUS + 1e-6);
  });

  it('knows which shapes are hexes', () => {
    expect(isHexes('HEX_FLAT')).toBe(true);
    expect(isHexes('HEX_POINTY')).toBe(true);
    expect(isHexes('SQUARES')).toBe(false);
    expect(isHexes(undefined)).toBe(false);
  });

  it.each<GridShape>(['HEX_FLAT', 'HEX_POINTY'])(
    'finds the %s hexes whose middles lie in a rectangle, each once',
    (shape) => {
      const rect = { x: 100, y: 50, width: 400, height: 300 };
      const found = hexesIn(shape, rect);
      const keys = new Set(found.map((h) => `${h.q},${h.r}`));
      expect(keys.size).toBe(found.length);
      for (const hex of found) {
        const c = hexCentre(shape, hex);
        expect(c.x).toBeGreaterThanOrEqual(100);
        expect(c.x).toBeLessThanOrEqual(500);
        expect(c.y).toBeGreaterThanOrEqual(50);
        expect(c.y).toBeLessThanOrEqual(350);
      }
      // Every hex whose middle is inside is found: those around them that are not found lie outside.
      for (const hex of found) {
        for (const next of hexNeighbours(hex)) {
          const c = hexCentre(shape, next);
          const inside = c.x >= 100 && c.x <= 500 && c.y >= 50 && c.y <= 350;
          expect(keys.has(`${next.q},${next.r}`)).toBe(inside);
        }
      }
    },
  );

  it('snaps to the nearest corner or side middle of the hex a point is in, and shifts by whole hex steps', () => {
    const corner = hexCorners('HEX_POINTY', { q: 2, r: 3 })[5];
    expect(hexSnapPoint('HEX_POINTY', corner.x + 2, corner.y + 1)).toEqual(corner);
    const middle = hexSideMiddles('HEX_FLAT', { q: 2, r: 3 })[2];
    expect(hexSnapPoint('HEX_FLAT', middle.x + 1, middle.y - 2)).toEqual(middle);
    expect(hexShift('HEX_POINTY', 10, 5)).toEqual({ x: 0, y: 0 });
    const step = hexShift('HEX_POINTY', 60, 70);
    expect(step.x).toBeCloseTo(35);
    expect(step.y).toBeCloseTo(HEX_ROW);
  });

  it('counts the hexes a board shows along each way, and the fewest squares that show as many', () => {
    // Pointy-top hexes are a hex's width apart across and a row apart down; flat-top ones the other way round.
    expect(hexCount('HEX_POINTY', 30 * 70, 'across')).toBe(30);
    expect(hexCount('HEX_POINTY', 20 * 70, 'down')).toBe(Math.ceil((20 * 70) / HEX_ROW));
    expect(hexCount('HEX_FLAT', 30 * 70, 'across')).toBe(35);
    expect(hexCount('HEX_FLAT', 20 * 70, 'down')).toBe(20);
    for (const shape of ['HEX_FLAT', 'HEX_POINTY'] as const) {
      for (const axis of ['across', 'down'] as const) {
        for (let hexes = 1; hexes <= 60; hexes++) {
          const squares = squaresForHexes(shape, hexes, axis);
          expect(hexCount(shape, squares * 70, axis)).toBeGreaterThanOrEqual(hexes);
          if (squares > 1) {
            expect(hexCount(shape, (squares - 1) * 70, axis)).toBeLessThan(hexes);
          }
        }
      }
    }
  });
});
