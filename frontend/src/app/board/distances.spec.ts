import { describe, expect, it } from 'vitest';
import {
  distanceLabel,
  distancesOf,
  formatAmount,
  lengthText,
  measureSquares,
  movedSquares,
  rulerPoint,
  squareOf,
  squaresBetween,
  squaresText,
} from './distances';

describe('distances', () => {
  describe('squaresBetween', () => {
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
    });
    const feet = { square: { size: 5, unit: 'ft' }, diagonals: 'ALTERNATE' as const };
    expect(distancesOf(feet)).toEqual(feet);
    expect(squareOf(null, feet)).toEqual({ size: 5, unit: 'ft' });
    expect(squareOf({ scale: null }, undefined)).toEqual({ size: 1.5, unit: 'm' });
    expect(squareOf({ scale: { size: 1, unit: 'km' } }, feet)).toEqual({ size: 1, unit: 'km' });
  });

  describe('rulerPoint', () => {
    const tokens = [
      { x: 100, y: 100 },
      { x: 130, y: 100 },
    ];

    it('goes on the middle of the square, or of the nearest token under the pointer', () => {
      expect(rulerPoint({ x: 10, y: 80 }, tokens, false, 70, 28)).toEqual({ x: 35, y: 105 });
      expect(rulerPoint({ x: 112, y: 104 }, tokens, false, 70, 28)).toEqual({ x: 100, y: 100 });
      expect(rulerPoint({ x: 120, y: 100 }, tokens, false, 70, 28)).toEqual({ x: 130, y: 100 });
      expect(rulerPoint({ x: -10, y: -80 }, [], false, 70, 28)).toEqual({ x: -35, y: -105 });
    });

    it('goes where the pointer is, measured freely', () => {
      expect(rulerPoint({ x: 112, y: 104 }, tokens, true, 70, 28)).toEqual({ x: 112, y: 104 });
    });
  });

  it('counts the squares a token went, from the square it stood in to the one it lands in', () => {
    expect(movedSquares({ x: 35, y: 35 }, { x: 245, y: 35 }, 'EACH_COUNTS_ONE', 70)).toBe(3);
    // On a corner (Half grid) or anywhere in its square, the same.
    expect(movedSquares({ x: 70, y: 70 }, { x: 140, y: 210 }, 'EACH_COUNTS_ONE', 70)).toBe(2);
    expect(movedSquares({ x: 1, y: 1 }, { x: 69, y: 69 }, 'TRUE_DISTANCE', 70)).toBe(0);
  });
});
