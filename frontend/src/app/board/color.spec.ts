import { describe, expect, it } from 'vitest';
import {
  brightness,
  colorAlpha,
  colorNumber,
  parseColor,
  solidColor,
  withAlpha,
  withAlphaByte,
} from './color';

describe('color', () => {
  it('parses colors with and without alpha', () => {
    expect(parseColor('#ff0000')).toEqual({ color: 0xff0000, alpha: 1 });
    expect(parseColor('#00ff0080').alpha).toBeCloseTo(0.5, 1);
    expect(parseColor('nonsense')).toEqual({ color: 0xffffff, alpha: 1 });
  });

  it('measures how bright a color looks, its alpha left out', () => {
    expect(brightness('#000000')).toBe(0);
    expect(brightness('#ffffff')).toBeCloseTo(1);
    expect(brightness('#ff000080')).toBeCloseTo(0.299);
    expect(brightness('#00ff00')).toBeGreaterThan(brightness('#0000ff'));
  });

  it('reads a color as its number and its opacity, a see-through one too', () => {
    expect(colorNumber('#5b8db8')).toBe(0x5b8db8);
    expect(colorNumber('#123456')).toBe(0x123456);
    expect(colorNumber('#12345680')).toBe(0x123456);
    expect(colorAlpha('#123456')).toBe(1);
    expect(colorAlpha('#ff000080')).toBeCloseTo(0.5, 2);
    expect(colorAlpha('#12345680')).toBeCloseTo(128 / 255);
    expect(colorAlpha('#12345600')).toBe(0);
  });

  it('adds an opacity as the color picker does: none when solid, kept to 0 to 1', () => {
    expect(withAlpha('#ff0000', 1)).toBe('#ff0000');
    expect(withAlpha('#ff0000', 0.25)).toBe('#ff000040');
    expect(withAlpha('#ff0000', 0)).toBe('#ff000000');
    expect(withAlpha('#ff0000', 2)).toBe('#ff0000');
    expect(withAlpha('#ff0000', -1)).toBe('#ff000000');
  });

  it('adds an alpha byte always, also when solid', () => {
    expect(withAlphaByte('#ff0000', 1)).toBe('#ff0000ff');
    expect(withAlphaByte('#ff0000', 0.25)).toBe('#ff000040');
    expect(withAlphaByte('#ff0000', 0)).toBe('#ff000000');
  });

  describe('solidColor', () => {
    it('drops the alpha byte of a see-through color', () => {
      expect(solidColor('#ff000080')).toBe('#ff0000');
      expect(solidColor('#FF000000')).toBe('#FF0000');
    });

    it('leaves solid colors and anything else alone', () => {
      expect(solidColor('#ff0000')).toBe('#ff0000');
      expect(solidColor('')).toBe('');
    });
  });
});
