import { describe, expect, it } from 'vitest';
import type { Distances } from '../core/models';
import {
  distanceLabel,
  distancesOf,
  formatAmount,
  lengthText,
  measureSquares,
  movedSquares,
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
});
