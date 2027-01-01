import { describe, expect, it } from 'vitest';
import { PICTURE_TYPES } from '../pages/pictures/pictures';
import { cutTo, nextName, PICTURE_USES } from './picture-uses';

describe('picture uses', () => {
  it('has every kind a campaign has pictures of', () => {
    expect(PICTURE_USES.map((u) => u.type).sort()).toEqual(PICTURE_TYPES.map((t) => t.type).sort());
  });

  it.each([
    ['cave', 'cave 2'],
    ['cave 2', 'cave 3'],
    ['cave 9', 'cave 10'],
    ['12', '12 2'],
    ['map3', 'map3 2'],
  ])('suggests after %s the name %s', (name, next) => expect(nextName(name, 100)).toBe(next));

  it('keeps the number of a name as long as one may be', () => {
    expect(nextName('x'.repeat(10), 10)).toBe(`${'x'.repeat(8)} 2`);
    expect(nextName(`${'x'.repeat(8)} 9`, 10)).toBe(`${'x'.repeat(7)} 10`);
  });

  it('cuts no character in half', () => {
    const dragon = String.fromCodePoint(0x1f409);
    expect(cutTo(`abc${dragon}`, 4)).toBe('abc');
    expect(cutTo(`abc${dragon}`, 5)).toBe(`abc${dragon}`);
  });
});
