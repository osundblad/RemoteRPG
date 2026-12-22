import { describe, expect, it } from 'vitest';
import { listed, twoDigits } from './words';

describe('listed', () => {
  it('lists words with commas and a last "and"', () => {
    expect(listed([])).toBe('');
    expect(listed(['a'])).toBe('a');
    expect(listed(['a', 'b'])).toBe('a and b');
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
    expect(listed(['Bo', 'Cy', 'Di', 'Ek'])).toBe('Bo, Cy, Di and Ek');
  });

  it('leaves the words as they are, empty ones too', () => {
    expect(listed([' a ', ''])).toBe(' a  and ');
  });
});

describe('twoDigits', () => {
  it('writes a single digit with a 0 before it, longer numbers as they are', () => {
    expect(twoDigits(0)).toBe('00');
    expect(twoDigits(7)).toBe('07');
    expect(twoDigits(42)).toBe('42');
    expect(twoDigits(2026)).toBe('2026');
  });
});
