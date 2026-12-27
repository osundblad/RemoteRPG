import { describe, expect, it } from 'vitest';
import { parseTableJson } from './table-json';

describe('sub-tables within each other', () => {
  const nested = (depth: number) =>
    `${'{"name":"a","subTables":['.repeat(depth)}{"name":"a"}${']}'.repeat(depth)}`;

  it('are read to a hundred, and refused beyond, as is anything else', () => {
    expect(parseTableJson(nested(99))).toHaveProperty('table.name', 'a');
    const other = `{"name":"a","entries":[],"x":${'['.repeat(2500)}1${']'.repeat(2500)}}`;
    for (const text of [nested(101), nested(7000), other]) {
      expect(parseTableJson(text)).toEqual({
        error: 'The table has lists or objects too deep within each other.',
      });
    }
  });
});
