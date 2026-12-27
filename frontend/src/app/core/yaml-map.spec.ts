import { describe, expect, it } from 'vitest';
import { parseDocument, YAMLMap } from 'yaml';
import { campaignSettingsFromYaml } from './campaign-settings-yaml';
import { formParts } from './creature-form';
import { gearFromYaml } from './gear-yaml';
import { hitLocationTableFromYaml } from './hit-location-yaml';
import { objectFromYaml } from './object-yaml';
import { layoutsFromText } from './sheet-layout-templates';
import { sheetFromYaml } from './sheet-yaml';
import { entryAsWritten, keyText, readYamlMap } from './yaml-map';

/** What reads a file or a form, by what it holds; the sheet layouts' one answers null for a file it refuses. */
const READERS: Record<string, (text: string) => unknown> = {
  sheet: (text) => sheetFromYaml(text),
  gear: (text) => gearFromYaml(text, []),
  object: (text) => objectFromYaml(text),
  'hit location table': (text) => hitLocationTableFromYaml(text),
  'campaign settings': (text) => campaignSettingsFromYaml(text, []),
  'sheet layout': (text) => layoutsFromText(text, { groups: [], stats: [] }, []),
  creature: (text) => formParts(text),
};

describe('readYamlMap', () => {
  it('reads a map, a key given twice keeping its last value, with the document for its comments', () => {
    const read = readYamlMap('# Pip\nname: Pip\nhp: 9\nhp: 11\n', 'A sheet file is a map.');

    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.file).toEqual({ name: 'Pip', hp: 11 });
      expect(read.doc.toString()).toContain('# Pip');
    }
  });

  it('leaves out entries with names of more than 100 characters, at any depth, and says so', () => {
    const [fits, long] = ['f'.repeat(100), 'n'.repeat(101)];
    const text = `${fits}: 1\n${long}: 2\nskills:\n  - ${long}: 3\n    Dodge: 4\n  - ? &a "${'m'.repeat(200)}"\n    : 5\n    ? *a\n    : 6\n`;
    const read = readYamlMap(text, '');
    expect(read.ok && read.file).toEqual({ [fits]: 1, skills: [{ Dodge: 4 }, {}] });
    const said = (letter: string) => `${letter.repeat(97)}... (a name has at most 100 characters)`;
    expect(read.ok && read.ignored).toEqual([said('n'), said('n'), said('m')]);
  });

  it('keeps what an entry left out has named for the rest', () => {
    const read = readYamlMap(`${'n'.repeat(101)}: &a 5\nhp: *a\n`, '');
    expect(read.ok && read.file).toEqual({ hp: 5 });
  });

  it('refuses a map or list as a name, wherever it is, and says where', () => {
    for (const name of ['{x: 1}', '[x]', '{? {? [x] : 1} : 1}']) {
      expect(readYamlMap(`hp: 9\nskills:\n  - ? ${name}\n    : 1\n`, '')).toEqual({
        ok: false,
        problems: ['A map or list is given as a name at line 3, column 7'],
      });
    }
  });

  it.each(Object.entries(READERS))('refuses a map as a name in a %s file', (_, read) => {
    let nested = 'x';
    for (let i = 0; i < 40; i++) {
      nested = `{? ${nested} : 1}`;
    }
    for (const text of [`? ${nested}\n: 1\n`, `sheet layout:\n  - stats: ${nested}\n`]) {
      const answer = read(text);
      if (answer !== null) {
        expect(JSON.stringify(answer)).toContain('A map or list is given as a name');
      }
    }
  });

  it.each([
    ['name', (list: string) => `name: ${list}`],
    ['type', (list: string) => `type: ${list}`],
    ['state', (list: string) => `states: {Prone: {icon: ${list}}}`],
    [
      'test',
      (list: string) => `tests: {compare: ${list}, checks: [{confirm: {confirmed by: ${list}}}]}`,
    ],
    ['hit location', (list: string) => `T: {locations: {1: {name: ${list}}}}`],
    ['layout entry', (list: string) => `sheet layout: [${list}, {column: [hp], frame: ${list}}]`],
  ])('refuses an alias of what has aliases as a %s in every file', (_, text) => {
    const lists = Array.from({ length: 40 }, (_, i) => `&a${i + 1} [*a${i}, *a${i}]`);
    const file = text(`[&a0 [], ${lists.join(', ')}]`);
    for (const read of Object.values(READERS)) {
      const answer = read(file);
      if (answer !== null) {
        expect(JSON.stringify(answer)).toContain('what has aliases itself');
      }
    }
  });

  it('refuses aliases that repeat too much together in every file', () => {
    const file = `a: &a [${'[],'.repeat(1000)}]\nskills: [${'*a,'.repeat(60)}]\nsheet layout: []\n`;
    for (const read of Object.values(READERS)) {
      const answer = read(file);
      if (answer !== null) {
        expect(JSON.stringify(answer)).toContain('repeats too much with its aliases');
      }
    }
    expect(readYamlMap(file.replace('*a,'.repeat(60), '*a,'.repeat(40)), '').ok).toBe(true);
  });

  it('takes << as any name, and refuses it where it merges maps', () => {
    const file = 'a: &a {x: 1}\nb: {<<: *a, y: 2}\n';
    const read = readYamlMap(file, '');
    expect(read.ok && read.file).toEqual({ a: { x: 1 }, b: { '<<': { x: 1 }, y: 2 } });
    for (const merging of [
      `%YAML 1.1\n---\n${file}`,
      `%YAML 1.1\n---\n${file.replace('<<', '!!str <<')}`,
      `%YAML 1.1\n---\n${file.replace('<<', '! <<')}`,
      file.replace('<<', '!!merge <<'),
    ]) {
      expect(readYamlMap(merging, '')).toEqual({
        ok: false,
        problems: ['The file puts one map into another with <<, which is not read.'],
      });
    }
  });

  it('refuses maps and lists too deep within each other in every file', () => {
    const deep = [
      `${'['.repeat(51)}${']'.repeat(51)}`,
      `${'{a: '.repeat(51)}1${'}'.repeat(51)}`,
      `${'- '.repeat(51)}a`,
      `${'['.repeat(100_000)}`,
    ];
    for (const value of deep) {
      for (const read of Object.values(READERS)) {
        const answer = read(`skills:\n  ${value}\nsheet layout: []\n`);
        if (answer !== null) {
          expect(JSON.stringify(answer)).toContain('too deep within each other');
        }
      }
    }
    for (const open of ['[', '[\x1f[],']) {
      const start = performance.now();
      const names = `${open.repeat(2000)}[${'1,'.repeat(90_000)}]${': 1]'.repeat(2000)}`;
      expect(readYamlMap(`a: ${names}`, '').ok).toBe(false);
      expect(performance.now() - start).toBeLessThan(1500);
    }
  });

  it('counts only the brackets of lists and maps', () => {
    const text = `a: ${'x['.repeat(60)}\nb: "${'['.repeat(60)}" # ${'['.repeat(60)}\nc: |\n  [\n${'  [\n'.repeat(60)}`;
    expect(readYamlMap(text, '').ok).toBe(true);
    expect(readYamlMap(`a: [${'[1], '.repeat(60)}]`, '').ok).toBe(true);
    expect(readYamlMap(`a: ${'["]", '.repeat(60)}${']'.repeat(60)}`, '').ok).toBe(false);
  });

  it('refuses an alias of nothing', () => {
    expect(readYamlMap('a: *b\n', '')).toEqual({
      ok: false,
      problems: ['The file has an alias (*name) of nothing before it.'],
    });
  });

  it('refuses bytes and dates as names', () => {
    for (const name of ['!!binary "QUJD"', '!!timestamp 2026-12-27']) {
      const read = readYamlMap(`a: 1\n${name}: 2\n`, '');
      expect(read.ok ? '' : read.problems[0]).toMatch(
        /^Something else than text is given as a name/,
      );
    }
  });

  it('reads a map or list where a text should be, whatever is in it', () => {
    for (const odd of ['{toString: 1, valueOf: 1}', '[{toString: 1}]', '{}', '[]']) {
      const file = [
        `name: ${odd}`,
        `type: ${odd}`,
        `size: ${odd}`,
        `description: ${odd}`,
        `attributes: {syn: ${odd}, a: {label: ${odd}, type: ${odd}}}`,
        `states: {Prone: {icon: ${odd}}}`,
        `initiative: {formula: ${odd}, ties: [${odd}]}`,
        `tests: {roll: ${odd}, compare: ${odd}, levels: [{name: ${odd}}], checks: [{confirm: {confirmed by: ${odd}}}]}`,
        `hit points: {tables: {T: {die: ${odd}, locations: {1: {name: ${odd}, rolls: 1}}}}}`,
        `gear: {Axe: {damage: ${odd}, type: ${odd}, on: ${odd}}}`,
        `sheet layout: [${odd}, {column: [hp], wrap: ${odd}, frame: ${odd}, name: ${odd}}, {stats: {columns: ${odd}, order: [${odd}], label: ${odd}, hide title: ${odd}, look: ${odd}, weight: ${odd}, min width: ${odd}}}]`,
      ].join('\n');
      for (const [kind, read] of Object.entries(READERS)) {
        expect(() => read(file), `${kind} ${odd}`).not.toThrow();
        expect(() => read(`T: {locations: {1: {name: ${odd}, rolls: 1}}}`), kind).not.toThrow();
      }
    }
  });

  it('takes an alias of a map or list without aliases, and of a name given again', () => {
    const read = readYamlMap('a: &a {x: 1}\nb: [*a, *a]\nc: &a [2]\nd: *a\n', '');
    expect(read.ok && read.file).toEqual({ a: { x: 1 }, b: [{ x: 1 }, { x: 1 }], c: [2], d: [2] });
  });

  it('refuses a file that is no map, saying what it must be', () => {
    expect(readYamlMap('- Pip\n- Ada\n', 'A sheet file is a map.')).toEqual({
      ok: false,
      problems: ['A sheet file is a map.'],
    });
  });

  it('says where an error is, and names the first five of very many without taking long', () => {
    expect(readYamlMap('name: Pip\nhp: }\n', '')).toEqual({
      ok: false,
      problems: [expect.stringMatching(/^Unexpected flow-map-end token.* at line 2, column 5$/)],
    });

    const started = performance.now();
    const read = readYamlMap(`a: ${'}'.repeat(100_000)}`, '');
    expect(performance.now() - started).toBeLessThan(2000);
    expect(read).toEqual({ ok: false, problems: Array(5).fill(expect.any(String)) });
  });

  it('takes 200 aliases, and refuses more at once', () => {
    const often = (n: number) => `a: &a []\nb: [${'*a,'.repeat(n)}]`;
    expect(readYamlMap(often(200), '').ok).toBe(true);
    const started = performance.now();
    for (const n of [201, 60_000]) {
      expect(readYamlMap(often(n), '')).toEqual({
        ok: false,
        problems: ['The file uses its aliases (*name) too often to be read.'],
      });
    }
    expect(performance.now() - started).toBeLessThan(2000);
    expect(readYamlMap('a: *b\n', '')).toEqual({
      ok: false,
      problems: [expect.not.stringContaining('too often')],
    });
  });

  it('refuses a file that is not YAML, with the first line of each problem', () => {
    const read = readYamlMap('name: [Pip\n', 'A sheet file is a map.');

    expect(read.ok).toBe(false);
    if (!read.ok) {
      expect(read.problems.length).toBeGreaterThan(0);
      expect(read.problems.every((p) => !p.includes('\n'))).toBe(true);
    }
  });

  it('refuses a file whose aliases would take too much memory to read', () => {
    const lines = ['a: &a [x, x, x, x, x, x, x, x, x, x]'];
    for (let i = 0; i < 12; i++) {
      const prev = String.fromCharCode(97 + i);
      const next = String.fromCharCode(98 + i);
      lines.push(`${next}: &${next} [${Array(10).fill(`*${prev}`).join(', ')}]`);
    }

    expect(readYamlMap(lines.join('\n'), 'A map.')).toEqual({
      ok: false,
      problems: ['The file repeats with an alias (*name) what has aliases itself.'],
    });
  });
});

describe('entryAsWritten', () => {
  function entry(text: string, key = 'a'): unknown {
    const read = readYamlMap(text, 'A map.');
    return read.ok ? entryAsWritten(read.doc, key) : read.problems;
  }

  it.each([
    ['+2', '+2'],
    ['-1.50', '-1.50'],
    ['007', '007'],
    ['True', 'True'],
    ['"+2"', '+2'],
    ['höger', 'höger'],
    ['', null],
  ])('gives the value %s as the text the file has', (written, value) => {
    expect(entry(`a:\n  x: ${written}\n`)).toEqual({ x: value });
  });

  it('reads lists, aliases and the last of a key given twice', () => {
    expect(entry('b: &b +2\na: 1\na:\n  x: *b\n  l: [+1, n]\n  x2: 1\n  x2: +3\n')).toEqual({
      x: '+2',
      l: ['+1', 'n'],
      x2: '+3',
    });
    expect(entry('b: &b { x: +2 }\na: *b\n')).toEqual({ x: 2 });
  });

  it('leaves out names of more than 100 characters', () => {
    const read = readYamlMap(`attributes:\n  syn: +2\n  ${'n'.repeat(101)}: 3\n`, '');
    expect(read.ok && entryAsWritten(read.doc, 'attributes')).toEqual({ syn: '+2' });
  });

  it('is undefined for a key the map does not have, and null for an empty one', () => {
    expect(entry('b: 1\n')).toBeUndefined();
    expect(entry('a:\n')).toBeNull();
  });
});

describe('keyText', () => {
  it('is the text of a name, and a sign for a map or list', () => {
    let nested = 'x';
    for (let i = 0; i < 60; i++) {
      nested = `{? ${nested} : 1}`;
    }
    const doc = parseDocument(`hp: 1\n9: 2\n? [a, b]\n: 3\n? ${nested}\n: 4\n`);
    const items = (doc.contents as YAMLMap).items;
    expect(items.map((pair) => keyText(pair.key))).toEqual(['hp', '9', '[...]', '{...}']);
    expect(keyText(null)).toBe('');
  });
});
