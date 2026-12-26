import { describe, expect, it } from 'vitest';
import { entryAsWritten, readYamlMap } from './yaml-map';

describe('readYamlMap', () => {
  it('reads a map, a key given twice keeping its last value, with the document for its comments', () => {
    const read = readYamlMap('# Pip\nname: Pip\nhp: 9\nhp: 11\n', 'A sheet file is a map.');

    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.file).toEqual({ name: 'Pip', hp: 11 });
      expect(read.doc.toString()).toContain('# Pip');
    }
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
      problems: ['The file uses its aliases (*name) too often to be read.'],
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

  it('is undefined for a key the map does not have, and null for an empty one', () => {
    expect(entry('b: 1\n')).toBeUndefined();
    expect(entry('a:\n')).toBeNull();
  });
});
