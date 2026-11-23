import { describe, expect, it } from 'vitest';
import { expandRange } from './range-names';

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
