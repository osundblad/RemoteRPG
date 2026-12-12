import { describe, expect, it } from 'vitest';
import { expandRange, isRange } from './range-names';

describe('isRange', () => {
  it('tells the names of a range from the one name given', () => {
    expect(isRange(expandRange('Orc [2-5]'), 'Orc [2-5]')).toBe(true);
    expect(isRange(expandRange('Orc [3-3]'), 'Orc [3-3]')).toBe(true); // one name, but not the one given
    expect(isRange(expandRange('Goblin'), ' Goblin ')).toBe(false);
  });
});

describe('expandRange', () => {
  it('expands an ascending [n-m] range into one name per number', () => {
    expect(expandRange('Orc [2-5]')).toEqual(['Orc 2', 'Orc 3', 'Orc 4', 'Orc 5']);
  });

  it('keeps text around the range and trims the result', () => {
    expect(expandRange('Guard [1-2] (north)')).toEqual(['Guard 1 (north)', 'Guard 2 (north)']);
  });

  it('leaves a plain name alone', () => {
    expect(expandRange('Goblin')).toEqual(['Goblin']);
  });

  it('ignores a descending or absurdly large range', () => {
    expect(expandRange('Orc [5-2]')).toEqual(['Orc [5-2]']);
    expect(expandRange('Orc [1-9999]')).toEqual(['Orc [1-9999]']);
  });
});
