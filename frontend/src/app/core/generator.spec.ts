import { describe, expect, it } from 'vitest';
import {
  displayTableName,
  extrasOf,
  filledFileName,
  isFormName,
  isHitLocationsForm,
  isTableName,
  madeKind,
  nextRange,
  parseRange,
  resultProblem,
  shareOf,
  withFallback,
  variablesHint,
  variablesNote,
  storedTableName,
  toFormName,
  toTableName,
  updateEntry,
  withStoredNames,
  withType,
} from './generator';
import { parseTableJson, sameTable, tableFileText, tableJson } from './table-json';
import { formatAttributes, formatPairs, parseAttributes, parsePairs } from './generator-text';

describe('generator table helpers', () => {
  it('shows table names with spaces and stores them with underscores', () => {
    expect(displayTableName('magiska_föremål_vapen')).toBe('magiska föremål vapen');
    expect(storedTableName('  magiska föremål vapen ')).toBe('magiska_föremål_vapen');
    expect(
      withStoredNames({ name: ' magic items ', subTables: [{ name: 'sharp blades ' }] }),
    ).toEqual({ name: 'magic_items', subTables: [{ name: 'sharp_blades' }] });
  });

  it('reads a table from its JSON', () => {
    const table = { name: 'paths', entries: [{ weight: 2, result: 'left' }] };
    expect(parseTableJson(tableJson(table))).toEqual({ table });
  });

  it('tells where the JSON is broken', () => {
    const result = parseTableJson('{\n  "name": "paths"\n  "entries": []\n}');
    expect(result).toEqual({ error: expect.stringMatching(/^Line 3, column 3: /) });
    expect(parseTableJson('{\n  "name": "paths",')).toEqual({
      error: expect.stringMatching(/^Line 2, column 19: /),
    });
  });

  it('reads JSON5 and table files as uploaded', () => {
    expect(
      parseTableJson("// a table\n{table: {name: 'paths', entries: [{result: 'left',},],},}"),
    ).toEqual({ table: { name: 'paths', entries: [{ result: 'left' }] } });
  });

  it('tells where JSON5 is broken', () => {
    expect(parseTableJson("{name: 'paths',\n  entries: [}")).toEqual({
      error: expect.stringMatching(/^Line 2, column 13: /),
    });
  });

  it('tells when the JSON is not a table', () => {
    expect(parseTableJson('[]')).toEqual({ error: 'The table must be a JSON object.' });
    expect(parseTableJson('{"entries": []}')).toEqual({ error: 'The table needs a "name".' });
    expect(parseTableJson('{"name": "paths", "labels": "Vägar"}')).toEqual({
      error: 'The table paths: "labels" must be a list.',
    });
    expect(parseTableJson('{"name": "paths", "labels": ["Vägar", 3]}')).toEqual({
      error: 'The table paths: "labels" item 2 must be text.',
    });
    expect(parseTableJson('{"name": "paths", "entries": {}}')).toEqual({
      error: 'The table paths: "entries" must be a list.',
    });
    expect(parseTableJson('{"name": "paths", "entries": [{}, 3]}')).toEqual({
      error: 'The table paths: row 2 must be a JSON object.',
    });
    expect(parseTableJson('{"name": "paths", "subTables": [{"entries": []}]}')).toEqual({
      error: 'A sub-table needs a "name".',
    });
  });

  it('tells which row has a field of a shape the server cannot read', () => {
    const row = (fields: string) => parseTableJson(`{"name": "t", "entries": [{}, {${fields}}]}`);

    expect(row('"result": "x", "attributes": {"type": "weapon"}')).toEqual({
      error: 'The table t, row 2: attribute "type" must be a list, as "type": ["..."].',
    });
    expect(row('"attributes": {"type": ["a", 3]}')).toEqual({
      error: 'The table t, row 2: attribute "type" value 2 must be text.',
    });
    expect(row('"parameters": "race:elf"')).toEqual({
      error: 'The table t, row 2: "parameters" must be a list.',
    });
    expect(row('"expressions": ["a", null]')).toEqual({
      error: 'The table t, row 2: "expressions" item 2 must be text.',
    });
    expect(row('"result": 5')).toEqual({ error: 'The table t, row 2: "result" must be text.' });
    expect(row('"range": [1, 4]')).toEqual({ error: 'The table t, row 2: "range" must be text.' });
    expect(row('"weight": 1.5')).toEqual({
      error: 'The table t, row 2: "weight" must be a whole number.',
    });
    expect(row('"limits": {"g:a": "many"}')).toEqual({
      error: 'The table t, row 2: "limits" g:a must be a whole number.',
    });
    expect(row('"weightMods": {"elf": [2]}')).toEqual({
      error: 'The table t, row 2: "weightMods" elf must be text.',
    });
    expect(row('"fallback": "yes"')).toEqual({
      error: 'The table t, row 2: "fallback" must be true or false.',
    });
    expect('error' in row('"fallback": true')).toBe(false);
  });

  it('takes the shapes the server reads, null fields left out as the server leaves them', () => {
    const parsed = parseTableJson(
      JSON.stringify({
        name: 't',
        type: 'weight',
        parameters: ['p'],
        attributes: { kind: ['loot'] },
        entries: [
          {
            weight: 2,
            result: 'x',
            attributes: { type: ['a', 'b'] },
            weightMods: { elf: '*2', orc: 3 },
            parameters: ['race:elf'],
            expressions: ['d(6)'],
            limit: '1',
            limits: { 'g:a': 2 },
          },
          { range: '1-4', result: null, attributes: null, parameters: null },
        ],
      }),
    );
    expect('table' in parsed).toBe(true);
  });

  it("checks a sub-table's rows and the table's own attributes and parameters too", () => {
    expect(
      parseTableJson(
        '{"name": "t", "subTables": [{"name": "s", "entries": [{"parameters": "p"}]}]}',
      ),
    ).toEqual({ error: 'A sub-table s, row 1: "parameters" must be a list.' });
    expect(parseTableJson('{"name": "t", "attributes": {"kind": "loot"}}')).toEqual({
      error: 'The table t: attribute "kind" must be a list, as "kind": ["..."].',
    });
    expect(parseTableJson('{"name": "t", "parameters": "p"}')).toEqual({
      error: 'The table t: "parameters" must be a list.',
    });
  });

  it('finds what is wrong with a result as the server does', () => {
    // Taken as they are: plain brackets, a lone bracket, spaces around a table name, $$ and $1
    for (const ok of [
      'Coins [see DMG]',
      'a [ b',
      'a ] b',
      '$[ a ]',
      '$$[x',
      '$1 gold',
      '${d(6)} $[loot]',
      '$',
      '${7 + $[rasjustering]}', // a table rolled inside an expression, as the server allows
    ]) {
      expect(resultProblem(ok)).toBeNull();
    }
    expect(resultProblem('${d(6)')).toBe('${ is never closed');
    expect(resultProblem('gold $[loot')).toBe('$[ is never closed');
    expect(resultProblem('$[two words]')).toBe(
      '$[two words] must hold a table name: letters, digits and _',
    );
    expect(resultProblem('$[]')).toBe('$[] must hold a table name: letters, digits and _');
  });

  it('knows table names', () => {
    expect(isTableName('magiska_föremål_vapen')).toBe(true);
    expect(isTableName('Day2')).toBe(true);
    expect(isTableName('two words')).toBe(false);
    expect(isTableName('')).toBe(false);
    expect(toTableName('  Enchanted wood: paths ')).toBe('Enchanted_wood_paths');
  });

  it('reads the type of a form with a very long first line at once', () => {
    const start = performance.now();
    expect(madeKind('a.yaml', `type:${' '.repeat(100_000)}"NPC"`)).toBe('NPC');
    expect(isHitLocationsForm('a.yaml', `type:${' '.repeat(100_000)}"a"b`)).toBe(false);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('knows form names and sheet forms', () => {
    expect(isFormName('orc.yaml')).toBe(true);
    expect(isFormName('paths')).toBe(false);
    expect(toFormName(' notes ')).toBe('notes.txt');
    expect(toFormName('a/b.md')).toBe('a_b.md');
    expect(toFormName('.hidden')).toBe('hidden.txt');

    expect(madeKind('orc.yaml', '# An orc\n---\ntype: NPC\nname: Grak\n')).toBe('NPC');
    expect(madeKind('pc.YML', 'type: "PC"\n')).toBe('PC');
    expect(madeKind('orc.yaml', 'name: Grak\ntype: NPC\n')).toBeNull();
    expect(madeKind('orc.txt', 'type: NPC\n')).toBeNull();
    expect(madeKind('chest.yaml', 'type: Object\n')).toBe('OBJECT');
    expect(madeKind('chest.yaml', 'type: object\n')).toBe('OBJECT');
    expect(madeKind('trap.yaml', 'type: Trap\n')).toBeNull();
    expect(madeKind('empty.yaml', '')).toBeNull();
    expect(madeKind('Kentaurer.yaml', 'type: Hit locations\n')).toBeNull();
  });

  it('tells a form that holds a hit location table by its first line, as it tells what a form makes', () => {
    expect(
      isHitLocationsForm('Kentaurer.yaml', 'type: Hit locations\nKentaurer:\n  die: 20\n'),
    ).toBe(true);
    expect(isHitLocationsForm('a.yml', '# A body\n---\ntype: "hit LOCATIONS"\n')).toBe(true);
    expect(isHitLocationsForm('a.yaml', 'Kentaurer:\n  die: 20\ntype: Hit locations\n')).toBe(
      false,
    );
    expect(isHitLocationsForm('a.txt', 'type: Hit locations\n')).toBe(false);
    expect(isHitLocationsForm('orc.yaml', 'type: NPC\n')).toBe(false);
    expect(isHitLocationsForm('empty.yaml', '')).toBe(false);
  });

  it('gives each row its share of the weight', () => {
    const entries = [{ weight: 3 }, {}, { weight: 0 }];
    expect(shareOf(entries, 0)).toBe(75);
    expect(shareOf(entries, 1)).toBe(25);
    expect(shareOf(entries, 2)).toBe(0);
    expect(shareOf([{ weight: 0 }], 0)).toBeNull();
  });

  it('leaves the fallback row out of the shares, as it is not drawn', () => {
    const entries = [{ weight: 3 }, {}, { fallback: true, result: 'none' }];
    expect(shareOf(entries, 0)).toBe(75);
    expect(shareOf(entries, 1)).toBe(25);
    expect(shareOf(entries, 2)).toBeNull();
  });

  it('makes one row the fallback, without weight, weight mods or limits, and the one before a row again', () => {
    const entries = [
      { weight: 2, result: 'a', fallback: true },
      { weight: 5, result: 'b', weightMods: { elf: 'X' }, limit: 1, limits: { a: 1 } },
    ];
    expect(withFallback(entries, 1, true)).toEqual([
      { weight: 2, result: 'a' },
      { result: 'b', fallback: true },
    ]);
    expect(withFallback(entries, 0, false)).toEqual([{ weight: 2, result: 'a' }, entries[1]]);
  });

  it('reads ranges as the server does', () => {
    expect(parseRange('1-4')).toEqual({ from: 1, to: 4 });
    expect(parseRange(' 26 - * ')).toEqual({ from: 26, to: null });
    expect(parseRange('*-0')).toEqual({ from: null, to: 0 });
    expect(parseRange('-5--1')).toEqual({ from: -5, to: -1 });
    expect(parseRange('*')).toEqual({ from: null, to: null });
    expect(parseRange('4')).toBeNull();
    expect(parseRange('5-1')).toBeNull();
    expect(parseRange(undefined)).toBeNull();
  });

  it('gives a new row the value after the highest range', () => {
    expect(nextRange([])).toBe('1-1');
    expect(nextRange([{ range: '1-4' }, { range: '*' }, { range: 'x' }])).toBe('5-5');
    expect(nextRange([{ range: '*' }])).toBe('1-1');
  });

  it('gives a new row a value no row holds when the last range is open', () => {
    // 5-* holds every value from 5 up, so 6-6 would overlap it
    expect(nextRange([{ range: '1-4' }, { range: '5-*' }])).toBe('0-0');
    expect(nextRange([{ range: '1-2' }, { range: '5-*' }])).toBe('3-3');
    expect(nextRange([{ range: '1-4' }, { range: '*' }, { range: '10-*' }, { range: 'x' }])).toBe(
      '5-5',
    );
    expect(nextRange([{ range: '*-0' }, { range: '1-4' }, { range: '5-*' }])).toBe('');
    expect(nextRange([{ range: '*-3' }])).toBe('4-4');
  });

  it('converts weights to consecutive ranges and ranges to weights of their size', () => {
    const weighted = {
      name: 't',
      entries: [{ weight: 2, result: 'a' }, { result: 'b' }, { weight: 0 }],
    };
    const ranged = withType(weighted, 'range');
    expect(ranged).toEqual({
      name: 't',
      type: 'range',
      entries: [{ range: '1-2', result: 'a' }, { range: '3-3', result: 'b' }, { range: '4-4' }],
    });
    expect(
      withType({ ...ranged, entries: [...ranged.entries!, { range: '5-*' }] }, 'weight').entries,
    ).toEqual([
      { weight: 2, result: 'a' },
      { weight: 1, result: 'b' },
      { weight: 1 },
      { weight: 1 },
    ]);
    expect(withType(weighted, 'weight')).toBe(weighted);
  });

  it('keeps the commas of expressions, rolls and parentheses inside their attribute value', () => {
    expect(parseAttributes('damage: ${nd(2, 6)}, $[loot a, b], clamp(v, 1, 9), fire')).toEqual({
      damage: ['${nd(2, 6)}', '$[loot a, b]', 'clamp(v, 1, 9)', 'fire'],
    });
  });

  it('writes a value with a comma of its own in quotes, and reads it back as it was', () => {
    const attributes = {
      damage: ['1d6, fire', '${nd(2, 6)}', 'say "hi"', '"quoted"', ' padded ', 'plain'],
    };

    const text = formatAttributes(attributes);

    expect(text).toBe(
      'damage: "1d6, fire", ${nd(2, 6)}, say "hi", """quoted""", " padded ", plain',
    );
    expect(parseAttributes(text)).toEqual(attributes);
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
    expect(
      sameTable({ name: 't', entries: [{ weight: 1 }] }, { name: 't', entries: [{ weight: 2 }] }),
    ).toBe(false);
  });

  it('writes a magic-item table file', () => {
    expect(JSON.parse(tableFileText({ name: 't', entries: [{ result: 'a' }] }))).toEqual({
      table: { name: 't', entries: [{ result: 'a' }] },
    });
  });
});

describe("a table's variables", () => {
  const value = { name: 'value', required: true, text: false };
  const ras = { name: 'ras', required: false, text: true };
  const sty = { name: 'sty', required: false, text: false };

  it('are hinted at as they are written, texts in quotes', () => {
    expect(variablesHint([value, ras, sty])).toBe("value=?, ras='?', sty=?");
    expect(variablesHint([])).toBe('');
  });

  it('are told by whether a roll needs them', () => {
    expect(variablesNote([value, ras, sty])).toBe('Needs value. Can use ras, sty.');
    expect(variablesNote([value])).toBe('Needs value.');
    expect(variablesNote([sty])).toBe('Can use sty.');
    expect(variablesNote([])).toBe('');
  });
});

describe('the forms of a row', () => {
  it('count as extras, and are read as text', () => {
    expect(extrasOf({ forms: { 'orc.yaml': '$1', 'wolf.yaml': '1' } })).toBe(2);
    const row = (forms: unknown) => JSON.stringify({ name: 't', entries: [{ forms }] });
    expect(parseTableJson(row({ 'orc.yaml': '$1', 'wolf.yaml': 2 }))).toHaveProperty('table');
    expect(parseTableJson(row({ 'orc.yaml': ['1'] }))).toHaveProperty('error');
    expect(parseTableJson(row('orc.yaml'))).toHaveProperty('error');
  });

  it('are files of their own when there are several', () => {
    expect(filledFileName('orc.yaml', 2, 3)).toBe('orc-3.yaml');
    expect(filledFileName('orc.yaml', 0, 1)).toBe('orc.yaml');
    expect(filledFileName('orc', 1, 2)).toBe('orc-2');
  });
});
