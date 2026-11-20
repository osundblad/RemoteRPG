import { describe, expect, it } from 'vitest';
import { NumberFieldLimits, readNumberField } from './number-field';

/** What reading a field with the given text gives, and what the field shows afterwards. */
function read(text: string, limits: NumberFieldLimits): { value: number | null; shown: string } {
  const field = document.createElement('input');
  field.value = text;
  const value = readNumberField(field, limits);
  return { value, shown: field.value };
}

describe('readNumberField', () => {
  const vision = { current: 6, min: 0, max: 30, decimals: 0 };

  it('gives a number within the limits as typed', () => {
    expect(read('12', vision)).toEqual({ value: 12, shown: '12' });
    expect(read(' 0 ', vision)).toEqual({ value: 0, shown: '0' });
  });

  it('moves a number outside the limits to the nearest one, and shows it', () => {
    expect(read('99', vision)).toEqual({ value: 30, shown: '30' });
    expect(read('-4', vision)).toEqual({ value: 0, shown: '0' });
  });

  it('keeps the decimals allowed, and shows the rounded number', () => {
    expect(read('2.5', vision)).toEqual({ value: 3, shown: '3' });
    expect(read('1.234', { current: 1, decimals: 2 })).toEqual({ value: 1.23, shown: '1.23' });
    expect(read('1.239', { current: 1 })).toEqual({ value: 1.239, shown: '1.239' });
  });

  it('rounds before it moves the number within the limits', () => {
    expect(read('0.04', { current: 1, min: 0.1, max: 50, decimals: 2 })).toEqual({
      value: 0.1,
      shown: '0.1',
    });
    expect(read('29.6', vision)).toEqual({ value: 30, shown: '30' });
  });

  it('puts the current value back when the field is cleared or holds no number', () => {
    for (const text of ['', '   ', 'abc', 'Infinity']) {
      expect(read(text, vision)).toEqual({ value: null, shown: '6' });
    }
  });

  it('gives nothing to send when the number is the current one, but shows it as read', () => {
    expect(read('6', vision)).toEqual({ value: null, shown: '6' });
    expect(read('6.2', vision)).toEqual({ value: null, shown: '6' });
    expect(read('31', { ...vision, current: 30 })).toEqual({ value: null, shown: '30' });
  });

  it('has no limits it is not given', () => {
    expect(read('-725.5', { current: 0 })).toEqual({ value: -725.5, shown: '-725.5' });
  });
});
