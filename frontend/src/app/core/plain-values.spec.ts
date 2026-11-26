import { describe, expect, it } from 'vitest';
import { isRecord, shown, unknownKeys, wholeNumberIn } from './plain-values';

describe('plain values', () => {
  it('take only a plain object for a record', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1 })).toBe(true);
    expect([null, undefined, [], 'a', 1, true].map(isRecord)).toEqual(Array(6).fill(false));
  });

  it('name a map or list as JSON in a message, and anything else as itself', () => {
    expect(shown({ ap: 2 })).toBe('{"ap":2}');
    expect(shown([1, 'a'])).toBe('[1,"a"]');
    expect(shown(null)).toBe('null');
    expect(shown('red')).toBe('red');
    expect(shown(3.5)).toBe('3.5');
    expect(shown(Number.NaN)).toBe('NaN');
    expect(shown(true)).toBe('true');
    expect(shown(undefined)).toBe('undefined');
  });

  it('tell the keys not known, in the order they come', () => {
    expect(unknownKeys({ name: 1, colour: 2, hp: 3, size: 4 }, ['name', 'hp'])).toEqual([
      'colour',
      'size',
    ]);
    expect(unknownKeys({ name: 1 }, ['name'])).toEqual([]);
  });

  it('take a whole number within the bounds, the bounds included', () => {
    expect([0, 5, 10].map((n) => wholeNumberIn(n, 0, 10))).toEqual([true, true, true]);
    expect(wholeNumberIn(-3, -5, 5)).toBe(true);
    expect(
      [-1, 11, 2.5, Number.NaN, Infinity, '5', null].map((n) => wholeNumberIn(n, 0, 10)),
    ).toEqual(Array(7).fill(false));
  });
});
