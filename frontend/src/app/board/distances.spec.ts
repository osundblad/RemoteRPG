import { describe, expect, it } from 'vitest';
import { hexAt, hexCenter, hexFootprint, nearestHexCorner } from '../core/hexes';
import { DEFAULT_DISTANCES, type Distances, type GridShape } from '../core/models';
import { TRAVEL_TIMES, travelMap } from '../../testing/travel-map';
import {
  distanceLabel,
  distancesOf,
  formatAmount,
  hexDistance,
  lengthText,
  measureSquares,
  movedSquares,
  pathSquares,
  placeEnds,
  RulerEnd,
  rulerEnd,
  squareOf,
  squaresBetween,
  squaresText,
} from './distances';

describe('distances', () => {
  describe('squaresBetween', () => {
    it('counts a rise as a third direction, the way the campaign counts diagonals', () => {
      // 3 across and 4 up: the longest of the three; the straight distance; on the ground 3, then 3 and 4 as one step.
      expect(squaresBetween(3, 0, 'EACH_COUNTS_ONE', 4)).toBe(4);
      expect(squaresBetween(3, 2, 'EACH_COUNTS_ONE', -1)).toBe(3);
      expect(squaresBetween(3, 0, 'TRUE_DISTANCE', 4)).toBe(5);
      expect(squaresBetween(2, 2, 'TRUE_DISTANCE', 1)).toBeCloseTo(3);
      expect(squaresBetween(3, 0, 'ALTERNATE', 4)).toBe(5);
      expect(squaresBetween(2, 2, 'ALTERNATE', 2)).toBe(4);
      expect(squaresBetween(0, 0, 'ALTERNATE', -6)).toBe(6);
      expect(squaresBetween(3, 4, 'ALTERNATE', 0)).toBe(squaresBetween(3, 4, 'ALTERNATE'));
    });

    it('counts each diagonal step as one: the longer side', () => {
      expect(squaresBetween(3, 3, 'EACH_COUNTS_ONE')).toBe(3);
      expect(squaresBetween(-5, 2, 'EACH_COUNTS_ONE')).toBe(5);
      expect(squaresBetween(0, 0, 'EACH_COUNTS_ONE')).toBe(0);
    });

    it('counts diagonals alternately as one and two', () => {
      expect(squaresBetween(1, 1, 'ALTERNATE')).toBe(1);
      expect(squaresBetween(2, 2, 'ALTERNATE')).toBe(3);
      expect(squaresBetween(3, -3, 'ALTERNATE')).toBe(4);
      expect(squaresBetween(4, 4, 'ALTERNATE')).toBe(6);
      expect(squaresBetween(6, 2, 'ALTERNATE')).toBe(7);
      // A diagonal measured freely, short of a whole square by a pixel's worth, counts as the whole.
      expect(squaresBetween(2.001, 1.999, 'ALTERNATE')).toBeCloseTo(3.001);
    });

    it('measures the true distance', () => {
      expect(squaresBetween(3, 4, 'TRUE_DISTANCE')).toBe(5);
      expect(squaresBetween(1, 1, 'TRUE_DISTANCE')).toBeCloseTo(Math.SQRT2);
    });
  });

  it('measures between points on the board, 70 pixels a square', () => {
    expect(measureSquares({ x: 35, y: 35 }, { x: 245, y: 105 }, 'EACH_COUNTS_ONE', 70)).toBe(3);
    expect(measureSquares({ x: 35, y: 35 }, { x: 175, y: 175 }, 'ALTERNATE', 70)).toBe(3);
    // To a bird 4 squares up, 3 squares off.
    expect(measureSquares({ x: 35, y: 35 }, { x: 245, y: 35 }, 'TRUE_DISTANCE', 70, 4)).toBe(5);
  });

  it('writes amounts with at most one decimal, without ".0"', () => {
    expect(formatAmount(35)).toBe('35');
    expect(formatAmount(10.5)).toBe('10.5');
    expect(formatAmount(1.5 * Math.SQRT2)).toBe('2.1');
    expect(formatAmount(0.1 + 0.2)).toBe('0.3');
    expect(formatAmount(2.96)).toBe('3');
    expect(formatAmount(-0.01)).toBe('0');
  });

  it('says the squares, one square in the singular', () => {
    expect(squaresText(7)).toBe('7 squares');
    expect(squaresText(1)).toBe('1 square');
    expect(squaresText(0.96)).toBe('1 square');
    expect(squaresText(2.5)).toBe('2.5 squares');
    expect(squaresText(0)).toBe('0 squares');
  });

  it('says the length in the unit, or nothing without one', () => {
    expect(lengthText(7, { size: 1.5, unit: 'm' })).toBe('10.5 m');
    expect(lengthText(3, { size: 5, unit: ' ft ' })).toBe('15 ft');
    expect(lengthText(3, { size: 5, unit: ' ' })).toBeNull();
  });

  it('labels a measure with the length and the squares beside it, or the squares alone without a unit', () => {
    expect(distanceLabel(7, { size: 5, unit: 'ft' })).toEqual({
      length: '35 ft',
      squares: '7 squares',
    });
    expect(distanceLabel(7, { size: 1, unit: '' })).toEqual({ length: '7 squares', squares: null });
  });

  it('gives the length of a radius for the vision and light fields, none without a unit', () => {
    expect(lengthText(6, { size: 1.5, unit: 'm' })).toBe('9 m');
    expect(lengthText(6, { size: 1, unit: '' })).toBeNull();
  });

  it("fills in the defaults for an older server, and takes a map's own square first", () => {
    expect(distancesOf(undefined)).toEqual({
      square: { size: 1.5, unit: 'm' },
      diagonals: 'EACH_COUNTS_ONE',
      cones: 'DEGREES_53',
    });
    const feet = {
      square: { size: 5, unit: 'ft' },
      diagonals: 'ALTERNATE' as const,
      cones: 'DEGREES_90' as const,
    };
    expect(distancesOf(feet)).toEqual(feet);
    // A server from before cones.
    expect(distancesOf({ square: feet.square, diagonals: 'ALTERNATE' } as Distances).cones).toBe(
      'DEGREES_53',
    );
    expect(squareOf(null, feet)).toEqual({ size: 5, unit: 'ft' });
    expect(squareOf({ scale: null }, undefined)).toEqual({ size: 1.5, unit: 'm' });
    expect(squareOf({ scale: { size: 1, unit: 'km' } }, feet)).toEqual({ size: 1, unit: 'km' });
  });

  it('takes how far it is across a hex of a travel map, for the GM and for the players', () => {
    const feet = { ...DEFAULT_DISTANCES, square: { size: 5, unit: 'ft' } };
    const times = { ...TRAVEL_TIMES, hexKm: 12 };
    const forGm = travelMap();
    const gm = { ...forGm, rules: { ...forGm.rules!, times } };
    expect(squareOf({ travel: gm }, feet)).toEqual({ size: 12, unit: 'km' });
    const player = { ...forGm, rules: undefined, times };
    expect(squareOf({ scale: null, travel: player }, feet)).toEqual({ size: 12, unit: 'km' });
    expect(squareOf({ travel: null }, feet)).toEqual({ size: 5, unit: 'ft' });
  });

  describe('a ruler end', () => {
    const tokens = [
      { x: 100, y: 100 },
      { x: 130, y: 100 },
    ];
    const end = (x: number, y: number, free = false) => ({ x, y, free });

    it('is picked on the middle of the nearest token under the pointer, else where the pointer is', () => {
      expect(rulerEnd({ x: 112, y: 104 }, tokens, false, 28)).toEqual({
        ...end(100, 100),
        size: 1,
      });
      expect(rulerEnd({ x: 120, y: 100 }, tokens, false, 28)).toEqual({
        ...end(130, 100),
        size: 1,
      });
      expect(rulerEnd({ x: 10, y: 80 }, tokens, false, 28)).toEqual(end(10, 80));
      expect(rulerEnd({ x: 112, y: 104 }, tokens, true, 28)).toEqual(end(112, 104, true));
    });

    it("is picked anywhere on a big token's disc, which is as much wider as the token", () => {
      const troll = { x: 140, y: 140, size: 3 };
      const rat = { x: 400, y: 35, size: 0.5 };
      expect(rulerEnd({ x: 210, y: 140 }, [troll, rat], false, 28)).toEqual({
        ...end(140, 140),
        size: 3,
      });
      expect(rulerEnd({ x: 230, y: 140 }, [troll, rat], false, 28)).toEqual(end(230, 140));
      expect(rulerEnd({ x: 410, y: 35 }, [troll, rat], false, 28)).toEqual({
        ...end(400, 35),
        size: 0.5,
      });
      expect(rulerEnd({ x: 420, y: 35 }, [troll, rat], false, 28)).toEqual(end(420, 35));
    });

    it('goes on the middle of its square, a token off the middle of its square too: whole squares', () => {
      // A token placed freely, at 100,100, stands in the square whose middle is 105,105.
      expect(placeEnds(end(100, 100), end(250, 30), 70)).toEqual([
        { x: 105, y: 105 },
        { x: 245, y: 35 },
      ]);
      expect(placeEnds(end(-10, -80), end(-10, -80), 70)[0]).toEqual({ x: -35, y: -105 });
    });

    it('stays where it is when measured freely, the other still on its square', () => {
      expect(placeEnds(end(100, 100, true), end(250, 30), 70)).toEqual([
        { x: 100, y: 100 },
        { x: 245, y: 35 },
      ]);
    });

    it('on a grid line, is in the square on it nearest the other end', () => {
      // A token on Half grid between two squares, measured to a square on its right, then on its left.
      expect(placeEnds(end(70, 35), end(245, 35), 70)[0]).toEqual({ x: 105, y: 35 });
      expect(placeEnds(end(70, 35), end(-105, 35), 70)[0]).toEqual({ x: 35, y: 35 });
      // On a corner, nearest along both.
      expect(placeEnds(end(70, 70), end(-100, 300), 70)[0]).toEqual({ x: 35, y: 105 });
      // Next to it: the same square, no way.
      expect(
        measureSquares(...placeEnds(end(70, 35), end(100, 35), 70), 'EACH_COUNTS_ONE', 70),
      ).toBe(0);
    });

    it('with the other on a grid line too, goes the same way, keeping the squares between them', () => {
      expect(placeEnds(end(70, 35), end(210, 35), 70)).toEqual([
        { x: 105, y: 35 },
        { x: 245, y: 35 },
      ]);
      expect(
        measureSquares(...placeEnds(end(70, 35), end(140, 35), 70), 'EACH_COUNTS_ONE', 70),
      ).toBe(1);
    });

    describe('on a token of more than a square', () => {
      // A 2 by 2 ogre on the grid corner (140, 140): its squares' middles are 105 and 175 each way.
      const ogre = { ...end(140, 140), size: 2 };
      const squares = (a: RulerEnd, b: RulerEnd) =>
        measureSquares(...placeEnds(a, b, 70), 'EACH_COUNTS_ONE', 70);

      it('is measured from its square nearest the other end', () => {
        expect(placeEnds(ogre, end(455, 105), 70)).toEqual([
          { x: 175, y: 105 },
          { x: 455, y: 105 },
        ]);
        expect(placeEnds(end(-100, 300), ogre, 70)[1]).toEqual({ x: 105, y: 175 });
        expect(squares(ogre, end(455, 105))).toBe(4);
      });

      it('between two, from the nearest two of their squares: side by side is one square', () => {
        const troll = { ...end(525, 105), size: 3 }; // squares 455 to 595 across, 35 to 175 down
        expect(placeEnds(ogre, troll, 70)).toEqual([
          { x: 175, y: 105 },
          { x: 455, y: 105 },
        ]);
        expect(squares(ogre, { ...end(280, 140), size: 2 })).toBe(1);
      });

      it('is no way from a spot it covers', () => {
        expect(squares(ogre, end(150, 150))).toBe(0);
        expect(squares(end(80, 200), ogre)).toBe(0);
      });

      it('on grid lines (Half grid), still from its nearest square', () => {
        const giant = { ...end(140, 105), size: 3 }; // squares 70 to 210 across, on lines; 35 to 175 down
        expect(placeEnds(giant, end(455, 105), 70)[0]).toEqual({ x: 245, y: 105 });
      });
    });
  });

  it('counts the squares a token went, from the square it stood in to the one it lands in', () => {
    expect(movedSquares({ x: 35, y: 35 }, { x: 245, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(3);
    // On a corner (Half grid) or anywhere in its square, the same.
    expect(movedSquares({ x: 70, y: 70 }, { x: 140, y: 210 }, 'EACH_COUNTS_ONE', 70)).toBe(2);
    expect(movedSquares({ x: 1, y: 1 }, { x: 69, y: 69 }, 'TRUE_DISTANCE', 70)).toBe(0);
  });

  it('counts the squares a bigger token went as those each of its squares went', () => {
    expect(movedSquares({ x: 140, y: 140 }, { x: 280, y: 140 }, 'EACH_COUNTS_ONE', 70)).toBe(2);
    expect(movedSquares({ x: 105, y: 105 }, { x: 105, y: 315 }, 'EACH_COUNTS_ONE', 70)).toBe(3);
  });

  it('counts half a square on Half grid the same either way', () => {
    expect(movedSquares({ x: 35, y: 35 }, { x: 70, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(0);
    expect(movedSquares({ x: 35, y: 35 }, { x: 0, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(0);
    expect(movedSquares({ x: 35, y: 35 }, { x: 140, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(1);
    expect(movedSquares({ x: 35, y: 35 }, { x: -70, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(1);
  });

  // The ruler from a token to a spot says what a drag of the token to that spot does, however tokens are placed.
  it.each([
    ['Free', { x: 52, y: 61 }, { x: 260, y: 130 }],
    ['Half grid', { x: 70, y: 35 }, { x: 210, y: 140 }],
    ['Half grid, to a square on the left', { x: 70, y: 35 }, { x: -35, y: 105 }],
    ['Grid', { x: 35, y: 105 }, { x: 315, y: 35 }],
  ])('and the ruler agree on %s', (_placement, token, spot) => {
    for (const diagonals of ['EACH_COUNTS_ONE', 'ALTERNATE', 'TRUE_DISTANCE'] as const) {
      const ruler = measureSquares(
        ...placeEnds({ ...token, free: false }, { ...spot, free: false }, 70),
        diagonals,
        70,
      );
      expect(movedSquares(token, spot, diagonals, 70)).toBe(ruler);
      expect(Number.isInteger(ruler) || diagonals === 'TRUE_DISTANCE').toBe(true);
    }
  });

  describe('on hexes', () => {
    const center = (q: number, r: number) => hexCenter('HEX_POINTY', { q, r });

    it.each<[GridShape, number, number, number]>([
      ['HEX_POINTY', 3, 0, 3],
      ['HEX_POINTY', 2, 3, 5],
      ['HEX_POINTY', -2, 3, 3],
      ['HEX_FLAT', 1, -4, 4],
      ['HEX_FLAT', -3, -1, 4],
    ])(
      'counts the steps between two hex middles on %s hexes, (%i, %i) away: %i',
      (shape, q, r, steps) => {
        const from = hexCenter(shape, { q: 5, r: 5 });
        const to = hexCenter(shape, { q: 5 + q, r: 5 + r });
        expect(hexDistance(shape, from, to)).toBe(steps);
        // No diagonals on hexes: every rule counts the same on the ground.
        for (const rule of ['EACH_COUNTS_ONE', 'ALTERNATE', 'TRUE_DISTANCE'] as const) {
          expect(measureSquares(from, to, rule, 70, 0, shape)).toBe(steps);
        }
      },
    );

    it('grows evenly between hex middles, for a free end', () => {
      const from = center(0, 0);
      expect(hexDistance('HEX_POINTY', from, { x: from.x + 35, y: from.y })).toBe(0.5);
      expect(hexDistance('HEX_POINTY', from, { x: from.x + 105, y: from.y })).toBe(1.5);
    });

    it('counts a rise by the diagonal rule, the only thing it counts on hexes', () => {
      const [from, to] = [center(0, 0), center(4, 0)];
      expect(measureSquares(from, to, 'EACH_COUNTS_ONE', 70, 3, 'HEX_POINTY')).toBe(4);
      expect(measureSquares(from, to, 'ALTERNATE', 70, 3, 'HEX_POINTY')).toBe(5);
      expect(measureSquares(from, to, 'TRUE_DISTANCE', 70, 3, 'HEX_POINTY')).toBe(5);
    });

    it('says hexes', () => {
      expect(squaresText(1, 'HEX_FLAT')).toBe('1 hex');
      expect(squaresText(2.5, 'HEX_POINTY')).toBe('2.5 hexes');
      expect(distanceLabel(3, { size: 5, unit: 'ft' }, 'HEX_FLAT')).toEqual({
        length: '15 ft',
        squares: '3 hexes',
      });
      expect(distanceLabel(3, { size: 1, unit: '' }, 'HEX_FLAT')).toEqual({
        length: '3 hexes',
        squares: null,
      });
    });

    it('puts the ends on the middles of their hexes, a free one where it is', () => {
      const a = center(1, 1);
      const b = center(4, 2);
      expect(
        placeEnds(
          { x: a.x + 10, y: a.y - 12, free: false },
          { x: b.x - 20, y: b.y + 5, free: false },
          70,
          'HEX_POINTY',
        ),
      ).toEqual([a, b]);
      expect(
        placeEnds(
          { x: a.x + 10, y: a.y, free: true },
          { x: b.x, y: b.y, free: false },
          70,
          'HEX_POINTY',
        ),
      ).toEqual([{ x: a.x + 10, y: a.y }, b]);
    });

    it('measures a big token from the hex of it nearest the other end, and between two such from the nearest two', () => {
      const corner = nearestHexCorner('HEX_POINTY', 400, 400);
      const ogre = { x: corner.x, y: corner.y, free: false, size: 2 };
      const footprint = hexFootprint('HEX_POINTY', corner.x, corner.y, 2);
      const far = center(
        hexAt('HEX_POINTY', corner.x, corner.y).q + 6,
        hexAt('HEX_POINTY', corner.x, corner.y).r,
      );
      const [from, to] = placeEnds(ogre, { ...far, free: false }, 70, 'HEX_POINTY');
      expect(to).toEqual(far);
      const nearest = Math.min(
        ...footprint.map((h) => hexDistance('HEX_POINTY', hexCenter('HEX_POINTY', h), far)),
      );
      expect(hexDistance('HEX_POINTY', from, to)).toBe(nearest);
      expect(footprint.map((h) => hexCenter('HEX_POINTY', h))).toContainEqual(from);
    });

    it('counts a drag from the hex it stood in to the one it lands in', () => {
      const a = center(2, 2);
      const b = center(5, 1);
      expect(
        movedSquares({ x: a.x + 8, y: a.y }, { x: b.x, y: b.y - 9 }, 'ALTERNATE', 70, 'HEX_POINTY'),
      ).toBe(3);
      expect(movedSquares(a, { x: a.x + 20, y: a.y }, 'ALTERNATE', 70, 'HEX_POINTY')).toBe(0);
    });
  });

  describe('pathSquares', () => {
    const at = (col: number, row: number) => ({ x: col * 70 + 35, y: row * 70 + 35 });

    it('gives the total after each leg', () => {
      expect(pathSquares([at(0, 0), at(3, 0), at(3, 3)], 'EACH_COUNTS_ONE', 70)).toEqual([3, 6]);
      expect(pathSquares([at(0, 0), at(1, 1), at(2, 2)], 'EACH_COUNTS_ONE', 70)).toEqual([1, 2]);
      const [first, second] = pathSquares([at(0, 0), at(1, 1), at(2, 2)], 'TRUE_DISTANCE', 70);
      expect(first).toBeCloseTo(Math.SQRT2);
      expect(second).toBeCloseTo(2 * Math.SQRT2);
    });

    it('goes on counting alternate diagonals from one leg to the next', () => {
      // One diagonal step a leg: 1, then 2, as two steps of a single leg would count.
      expect(pathSquares([at(0, 0), at(1, 1), at(2, 2)], 'ALTERNATE', 70)).toEqual([1, 3]);
      expect(pathSquares([at(0, 0), at(1, 1), at(3, 1), at(4, 2)], 'ALTERNATE', 70)).toEqual([
        1, 3, 5,
      ]);
      expect(pathSquares([at(0, 0), at(3, 0), at(3, 3)], 'ALTERNATE', 70)).toEqual([3, 6]);
    });

    it('counts hexes leg by leg on hexes', () => {
      const shape = 'HEX_POINTY';
      const a = hexCenter(shape, hexAt(shape, 300, 300));
      const b = hexCenter(shape, hexAt(shape, 500, 300));
      const c = hexCenter(shape, hexAt(shape, 500, 500));
      const legs = [
        movedSquares(a, b, 'ALTERNATE', 70, shape),
        movedSquares(b, c, 'ALTERNATE', 70, shape),
      ];
      expect(pathSquares([a, b, c], 'ALTERNATE', 70, shape)).toEqual([legs[0], legs[0] + legs[1]]);
    });

    it('has no legs for fewer than two points', () => {
      expect(pathSquares([], 'ALTERNATE', 70)).toEqual([]);
      expect(pathSquares([at(0, 0)], 'ALTERNATE', 70)).toEqual([]);
    });
  });
});
