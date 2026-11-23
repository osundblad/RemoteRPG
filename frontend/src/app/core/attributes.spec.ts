import { describe, expect, it } from 'vitest';
import { attributeValue, isAttributeNumber } from './attributes';

describe('attributes', () => {
  it.each(['2', '+2', '-1', '0', '1.5', '007'])('take %s as a number', (text) => {
    expect(isAttributeNumber(text)).toBe(true);
  });

  it.each(['', '+', '1.', '.5', '1e3', 'NaN', '0x1', '- 2', '1,5', 'bra'])(
    'do not take "%s" as a number',
    (text) => {
      expect(isAttributeNumber(text)).toBe(false);
    },
  );

  it('keep the value as the server does', () => {
    const syn = { key: 'syn', type: 'NUMBER' as const };
    expect(attributeValue(syn, ' +2 ', 40)).toBe('+2');
    expect(attributeValue(syn, 'bra', 40)).toBeNull();
    expect(attributeValue({ ...syn, choices: ['+1', '+2'] }, '2', 40)).toBe('+2');
    expect(attributeValue({ ...syn, choices: ['+1', '+2'] }, '3', 40)).toBeNull();
    const hand = { key: 'hand', choices: ['höger', 'vänster'] };
    expect(attributeValue(hand, 'HÖGER', 40)).toBe('höger');
    expect(attributeValue(hand, 'fot', 40)).toBeNull();
    expect(attributeValue({ key: 'titel' }, ' Hövding ', 40)).toBe('Hövding');
    expect(attributeValue({ key: 'titel' }, 'Hövding', 3)).toBeNull();
    expect(attributeValue({ key: 'titel' }, '  ', 40)).toBeNull();
  });
});
