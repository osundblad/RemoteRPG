import { describe, expect, it } from 'vitest';
import { arrowStep, gridStep } from './grid-step';

describe('gridStep', () => {
  // Two rows of four: tools at 0-3 and 4-5, other buttons at 6 and 7.
  const usable = [true, true, true, true, true, true, false, false];

  it('goes left and right over the usable cells, across rows, and stops at the ends', () => {
    expect(gridStep(usable, 3, 1, 0, 4)).toBe(4);
    expect(gridStep(usable, 4, -1, 0, 4)).toBe(3);
    expect(gridStep(usable, 5, 1, 0, 4)).toBeNull();
    expect(gridStep(usable, 0, -1, 0, 4)).toBeNull();
    expect(gridStep([true, false, true], 0, 1, 0, 4)).toBe(2);
  });

  it('goes up and down a row, to the nearest usable cell by column', () => {
    expect(gridStep(usable, 1, 0, 1, 4)).toBe(5);
    expect(gridStep(usable, 3, 0, 1, 4)).toBe(5); // 7 is not usable; 5 is the closest
    expect(gridStep(usable, 5, 0, -1, 4)).toBe(1);
    expect(gridStep(usable, 5, 0, 1, 4)).toBeNull();
    expect(gridStep([true, true, false, false, false, false], 0, 0, 1, 4)).toBeNull();
  });
});

describe('arrowStep', () => {
  it('turns the arrow keys into steps and ignores other keys', () => {
    expect(arrowStep('ArrowUp')).toEqual({ dx: 0, dy: -1 });
    expect(arrowStep('ArrowRight')).toEqual({ dx: 1, dy: 0 });
    expect(arrowStep('a')).toBeNull();
  });
});
