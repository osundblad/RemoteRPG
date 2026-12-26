import { describe, expect, it } from 'vitest';
import { quoted } from './session';

describe('quoted', () => {
  it('puts a name in quotation marks', () => {
    expect(quoted('Anna Berg')).toBe('"Anna Berg"');
    expect(quoted('')).toBe('""');
  });

  it.each([
    0x22, 0x27, 0x60, 0xa8, 0xb4, 0x201c, 0x201d, 0xff02, 0x2ba, 0x2c8, 0x2ca, 0x2cb, 0x384, 0x55a,
    0x55b, 0x55d, 0x5f4, 0x7f4, 0x7f5, 0x1426, 0x144a, 0x1fbd, 0x1fbf, 0x1fef, 0x1ffd, 0x1ffe,
    0x2033, 0x3003, 0x309b, 0xa78b, 0xa78c, 0xff40, 0xff9e, 0x1f676,
  ])('lets no mark that looks like one close them early (code point %i)', (mark) => {
    const looks = String.fromCodePoint(mark);
    expect(quoted(`Anna${looks}, who`)).toBe(`"Anna', who"`);
    expect(quoted(`Anna${looks}${looks}, who`)).toBe(`"Anna', who"`);
  });

  it.each([0x308, 0x30b, 0x30e, 0x3099])('nor an accent on a space (code point %i)', (accent) => {
    const looks = String.fromCodePoint(accent);
    expect(quoted(`Anna ${looks}, who`)).toBe(`"Anna ', who"`);
    expect(quoted(`Anna ${looks}${looks}, who`)).toBe(`"Anna ', who"`);
  });

  it.each([
    ['an accent sent apart from its letter', 'Erdo\u030Bs', 'Erd\u0151s'],
    ['a letter that has no accented form of its own', 'Spin\u0308al', 'Spin\u0308al'],
    ['two accents on one letter', 'x\u0301\u030B', 'x\u0301\u030B'],
    ['a voiced syllable of narrow Japanese letters', '\uFF76\uFF9E', '\uFF76\uFF9E'],
    ['the sign that an emoji is in color', 'War \u2764\uFE0F', 'War \u2764\uFE0F'],
  ])('keeps %s', (_, name, shown) => {
    expect(quoted(name)).toBe(`"${shown}"`);
  });
});
