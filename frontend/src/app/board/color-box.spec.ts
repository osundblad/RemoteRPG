import { describe, expect, it } from 'vitest';
import { solidColor } from './color-box';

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
