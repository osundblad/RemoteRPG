import { describe, expect, it } from 'vitest';
import {
  extrasOf,
  formatAttributes,
  formatPairs,
  isTableName,
  parseAttributes,
  parsePairs,
  sameTable,
  shareOf,
  tableFileText,
  toTableName,
  updateEntry,
} from './generator';

describe('generator table helpers', () => {
  it('knows table names', () => {
    expect(isTableName('magiska_föremål_vapen')).toBe(true);
    expect(isTableName('Day2')).toBe(true);
    expect(isTableName('two words')).toBe(false);
    expect(isTableName('')).toBe(false);
    expect(toTableName('  Enchanted wood: paths ')).toBe('Enchanted_wood_paths');
  });

  it('gives each row its share of the weight', () => {
    const entries = [{ weight: 3 }, {}, { weight: 0 }];
    expect(shareOf(entries, 0)).toBe(75);
    expect(shareOf(entries, 1)).toBe(25);
    expect(shareOf(entries, 2)).toBe(0);
    expect(shareOf([{ weight: 0 }], 0)).toBeNull();
  });

  it('reads and writes the text form of attributes and pairs', () => {
    const attributes = parseAttributes('type: weapon, blade\n\nnote: Time: 3 years\n: lost');
    expect(attributes).toEqual({ type: ['weapon', 'blade'], note: ['Time: 3 years'] });
    expect(formatAttributes({ type: ['weapon', 'blade'] })).toBe('type: weapon, blade');
    expect(parsePairs('ras:alv: *10\nras:dvärg: /4\nvapen')).toEqual({
      'ras:alv': '*10',
      'ras:dvärg': '/4',
      vapen: '',
    });
    expect(formatPairs({ a: 1, 'g:b': 2 })).toBe('a: 1\ng:b: 2');
  });

  it('drops the fields a row no longer uses', () => {
    const entry = updateEntry(
      { weight: 2, result: 'x', parameters: ['a'], expressions: ['d6()'] },
      { parameters: [], expressions: undefined, attributes: {} },
    );
    expect(entry).toEqual({ weight: 2, result: 'x' });
    expect(extrasOf({ expressions: ['d6()'], attributes: { a: ['b'] }, limit: 1 })).toBe(3);
  });

  it('compares tables as the server stores them', () => {
    expect(
      sameTable(
        { name: 't', entries: [{ result: 'a', weight: 1 }], subTables: [] },
        { entries: [{ weight: 1, result: 'a', parameters: [] }], name: 't' },
      ),
    ).toBe(true);
    expect(sameTable({ name: 't', entries: [{ weight: 1 }] }, { name: 't', entries: [{ weight: 2 }] })).toBe(
      false,
    );
  });

  it('writes a magic-item table file', () => {
    expect(JSON.parse(tableFileText({ name: 't', entries: [{ result: 'a' }] }))).toEqual({
      table: { name: 't', entries: [{ result: 'a' }] },
    });
  });
});
