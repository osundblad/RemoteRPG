import { fillDerived } from './derived-references';
import { SheetValue } from './models';

const VALUES: SheetValue[] = [
  { name: 'skadebonus', section: 'weapons', value: '+T4' },
  { name: 'Förflyttning', section: 'stats', value: '10' },
  { name: 'dold', section: 'none', value: '+T6' },
  { name: 'ingen', section: 'weapons', value: '' },
  { name: 'trasig', section: 'weapons', value: null, error: 'There is no stat STY' },
];

describe('fillDerived', () => {
  it.each([
    ['1T8+2{skadebonus}', '1T8+2+T4'],
    ['1T8+2{dold}', '1T8+2+T6'],
    ['1T8+2{ingen}', '1T8+2'],
    ['{ SKADEBONUS } och {förflyttning}', '+T4 och 10'],
    ['1T8{okänd}', '1T8{okänd}'],
    ['1T8{trasig}', '1T8{trasig}'],
    ['${skadebonus}', '${skadebonus}'],
    ['{skadebonus}{skadebonus}', '+T4+T4'],
    ['{}', '{}'],
    ['no reference', 'no reference'],
  ])('shows %j as %j', (text, shown) => {
    expect(fillDerived(text, VALUES)).toBe(shown);
  });

  it('fills in long values too, until they are 20,000 characters together', () => {
    const values: SheetValue[] = [
      { name: 'long', section: 'none', value: 'x'.repeat(9_000) },
      { name: 'short', section: 'none', value: '+T4' },
    ];
    const shown = fillDerived('{long}, {long}, {long}, {short}', values);
    expect(shown).toBe(`${'x'.repeat(9_000)}, ${'x'.repeat(9_000)}, {long}, +T4`);
  });

  it('leaves a value longer than asked for as written', () => {
    const values: SheetValue[] = [
      { name: 'long', section: 'none', value: 'x'.repeat(201) },
      { name: 'fits', section: 'none', value: 'y'.repeat(200) },
    ];
    expect(fillDerived('{long} {fits}', values, 200)).toBe(`{long} ${'y'.repeat(200)}`);
  });

  it('shows null and undefined as nothing', () => {
    expect(fillDerived(null, VALUES)).toBe('');
    expect(fillDerived(undefined, VALUES)).toBe('');
  });

  it('leaves the text as written when the sheet has no values', () => {
    expect(fillDerived('1T8{skadebonus}', undefined)).toBe('1T8{skadebonus}');
    expect(fillDerived('1T8{skadebonus}', [])).toBe('1T8{skadebonus}');
  });
});
