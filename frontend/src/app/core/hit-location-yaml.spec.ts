import { describe, expect, it } from 'vitest';
import { formLabels } from './form-labels';
import { isHitLocationsForm } from './generator';
import { hitLocationFormText, hitLocationTableFromYaml } from './hit-location-yaml';
import { HitLocationTable } from './models';

describe('a hit location table as a form of a table project', () => {
  const kentaur = [
    '# Häst med människoöverkropp.',
    'type: Hit locations',
    'labels: [Djur, Monsterbok]',
    'Kentaurer:',
    '  die: 20',
    '  locations:',
    '    1:',
    '      name: Höger bakben # 1/4 av KP',
    '      rolls: 1-10',
    '    # Överkroppen',
    '    2:',
    '      name: Huvud # 1/4 av KP',
    '      rolls: 11-20',
    '      box: 2.5,1,2,2',
    '',
  ].join('\n');

  const read = (text: string): HitLocationTable => {
    const file = hitLocationTableFromYaml(text);
    if (!file.ok) {
      throw new Error(file.problems.join(' '));
    }
    return file.table;
  };

  it('is read as a table file, its type and labels passed over rather than left out', () => {
    const file = hitLocationTableFromYaml(kentaur);
    expect(file.ok && file.ignored).toEqual([]);
    expect(file.ok && file.table.name).toBe('Kentaurer');
    expect(file.ok && file.table.locations.map((l) => `${l.number} ${l.name}`)).toEqual([
      '1 Höger bakben',
      '2 Huvud',
    ]);
  });

  it('reads type and labels as tables when the file does not say it holds hit locations', () => {
    const file = hitLocationTableFromYaml('type: Trap\nKentaurer:\n  die: 20\n');
    expect(file.ok && file.ignored).toEqual(['table type']);
  });

  it('is written over its text with the comments and labels kept, by location number', () => {
    const table = read(kentaur);
    const changed: HitLocationTable = {
      ...table,
      name: 'Kentaur',
      locations: [
        { ...table.locations[1], rolls: [{ from: 1, to: 2 }] },
        { ...table.locations[0], name: 'Bakben', rolls: [{ from: 3, to: 20 }] },
      ],
    };
    const text = hitLocationFormText(changed, kentaur);
    expect(text).toBe(
      [
        '# Häst med människoöverkropp.',
        'type: Hit locations',
        'labels: [Djur, Monsterbok]',
        'Kentaur:',
        '  die: 20',
        '  locations:',
        '    # Överkroppen',
        '    2:',
        '      name: Huvud # 1/4 av KP',
        '      rolls: 1-2',
        '      box: 2.5,1,2,2',
        '    1:',
        '      name: Bakben # 1/4 av KP',
        '      rolls: 3-20',
        '',
      ].join('\n'),
    );
    expect(isHitLocationsForm('Kentaur.yaml', text)).toBe(true);
    expect(formLabels('Kentaur.yaml', text)).toEqual(['Djur', 'Monsterbok']);
    expect(read(text)).toEqual(changed);
  });

  it('is written as a new form without comments or labels, and starts with its type', () => {
    const text = hitLocationFormText(read(kentaur));
    expect(text.startsWith('type: Hit locations\nKentaurer:\n')).toBe(true);
    expect(text).not.toContain('#');
    expect(formLabels('Kentaurer.yaml', text)).toEqual([]);
  });

  it('numbers a location added after the highest number, never one a location kept still has', () => {
    const table = read(kentaur);
    const text = hitLocationFormText({
      ...table,
      locations: [
        table.locations[1],
        { id: null, number: null, name: 'Svans', rolls: [{ from: 1, to: 10 }], box: null },
      ],
    });
    expect(read(text).locations.map((l) => `${l.number} ${l.name}`)).toEqual([
      '2 Huvud',
      '3 Svans',
    ]);
  });

  it('keeps nothing from a text that is not YAML', () => {
    let nested = 'x';
    for (let i = 0; i < 60; i++) {
      nested = `{? ${nested} : 1}`;
    }
    expect(hitLocationFormText(read(kentaur), `? ${nested}\n: 1\n`)).toBe(
      hitLocationFormText(read(kentaur)),
    );
    const text = hitLocationFormText(read(kentaur), 'a: [');
    expect(text.startsWith('type: Hit locations\nKentaurer:\n')).toBe(true);
  });
});
