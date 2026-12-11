import { describe, expect, it } from 'vitest';
import { DEFAULT_DISTANCES } from './models';
import {
  distancesEntry,
  readSquare,
  sameDistances,
  squareProblem,
  squareWord,
} from './distances-file';

describe('distances in a settings file', () => {
  it('check a square as the server does', () => {
    expect(squareProblem({ size: 1.5, unit: 'm' })).toBeNull();
    expect(squareProblem({ size: 100_000, unit: '' })).toBeNull();
    expect(squareProblem({ size: 0, unit: 'm' })).toMatch(/longer than 0/);
    expect(squareProblem({ size: -1, unit: 'm' })).toMatch(/longer than 0/);
    expect(squareProblem({ size: NaN, unit: 'm' })).toMatch(/longer than 0/);
    expect(squareProblem({ size: Infinity, unit: 'm' })).toMatch(/longer than 0/);
    expect(squareProblem({ size: 100_001, unit: 'm' })).toMatch(/at most 100000/);
    expect(squareProblem({ size: 1, unit: '  twelve chars  ' })).toBeNull();
    expect(squareProblem({ size: 1, unit: 'thirteen char' })).toMatch(/at most 12 characters/);
  });

  it('write a square as its length and unit, or the length alone', () => {
    expect(squareWord({ size: 1.5, unit: ' m ' })).toBe('1.5 m');
    expect(squareWord({ size: 2, unit: '' })).toBe(2);
  });

  it.each([
    ['5 ft', { size: 5, unit: 'ft' }],
    ['1,5 m', { size: 1.5, unit: 'm' }],
    ['  10km ', { size: 10, unit: 'km' }],
    ['1 hex width', { size: 1, unit: 'hex width' }],
    [3, { size: 3, unit: '' }],
    ['3', { size: 3, unit: '' }],
  ])('read the square %o', (value, square) => {
    expect(readSquare(value)).toEqual(square);
  });

  it.each([['far'], ['-1 m'], ['0 m'], [0], [true], [null], ['1 hex widths across']])(
    'refuse the square %o',
    (value) => {
      expect(readSquare(value)).toBeNull();
    },
  );

  it('compare distances with the unit trimmed', () => {
    expect(sameDistances(DEFAULT_DISTANCES, { ...DEFAULT_DISTANCES })).toBe(true);
    expect(
      sameDistances(DEFAULT_DISTANCES, { ...DEFAULT_DISTANCES, square: { size: 1.5, unit: ' m' } }),
    ).toBe(true);
    expect(sameDistances(DEFAULT_DISTANCES, { ...DEFAULT_DISTANCES, diagonals: 'ALTERNATE' })).toBe(
      false,
    );
    expect(sameDistances(DEFAULT_DISTANCES, { ...DEFAULT_DISTANCES, cones: 'DEGREES_90' })).toBe(
      false,
    );
  });

  it('leave the defaults out of the file', () => {
    expect(distancesEntry(DEFAULT_DISTANCES)).toBeNull();
    expect(
      distancesEntry({
        square: { size: 1, unit: 'm' },
        diagonals: 'TRUE_DISTANCE',
        cones: 'DEGREES_53',
      }),
    ).toEqual({
      square: '1 m',
      diagonals: 'true distance',
    });
    expect(distancesEntry({ ...DEFAULT_DISTANCES, cones: 'DEGREES_90' })).toEqual({
      square: '1.5 m',
      diagonals: 'each counts 1',
      cones: 90,
    });
  });
});
