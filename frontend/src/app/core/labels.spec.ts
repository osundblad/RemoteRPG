import {
  ItemLabel,
  countLabels,
  labelCompletions,
  labelKey,
  labelMatches,
  labelToken,
  namesLabel,
  parseQuery,
  tidyLabels,
  toggleLabelQuery,
  withTableLabels,
} from './labels';

const LABELS: ItemLabel[] = countLabels([
  ['Människor'],
  ['Människor', 'Älvfolk'],
  ['Svartfolk'],
  ['Övriga humanoider'],
]);

describe('labels', () => {
  it('are one whatever their case and spacing', () => {
    expect(labelKey('  Svart   Folk ')).toBe('svart folk');
    expect(tidyLabels([' Skog ', 'skog', null, '', 'Fälla', 12])).toEqual(['Skog', 'Fälla', '12']);
  });

  it('are counted once an item, under the name most spell them, in name order', () => {
    expect(
      countLabels([['svartfolk'], ['Svartfolk', 'SVARTFOLK'], ['Svartfolk'], ['Troll'], ['anka']]),
    ).toEqual([
      { key: 'anka', name: 'anka', count: 1 },
      { key: 'svartfolk', name: 'Svartfolk', count: 3 },
      { key: 'troll', name: 'Troll', count: 1 },
    ]);
  });

  it('are found by what they hold, and by a word of five letters or more in another form', () => {
    expect(labelMatches('Svartfolk', 'folk')).toBe(true);
    expect(labelMatches('Människor', 'människa')).toBe(true);
    expect(labelMatches('Humanoider', 'humanoid')).toBe(true);
    expect(labelMatches('Nymfer', 'nymfen')).toBe(true);
    expect(labelMatches('Övriga humanoider', 'humanoid')).toBe(true);
    // Too short to be read loosely, or not alike enough.
    expect(labelMatches('Nymfer', 'nyma')).toBe(false);
    expect(labelMatches('Människor', 'mänsklig')).toBe(false);
    expect(labelMatches('Svartfolk', '')).toBe(false);
  });

  it('are asked for with label: in a search, in quotes when they hold a space', () => {
    expect(parseQuery('label:människa halv')).toEqual({
      words: ['halv'],
      labels: ['människa'],
      tokens: [
        { start: 0, end: 14, text: 'label:människa', label: 'människa' },
        { start: 15, end: 19, text: 'halv' },
      ],
    });
    expect(parseQuery('Label:"Övriga humanoider" orc label:').labels).toEqual([
      'Övriga humanoider',
    ]);
    expect(parseQuery('label:"Övriga hum').labels).toEqual(['Övriga hum']);
    expect(parseQuery('  ').tokens).toEqual([]);
    expect(labelToken('Övriga humanoider')).toBe('label:"Övriga humanoider"');
  });

  it('complete label: from three of its letters, and then the labels', () => {
    expect(labelCompletions('orc lab', 7, LABELS)).toEqual([
      { start: 4, end: 7, insert: 'label:', text: 'label:', detail: 'find by label' },
    ]);
    expect(labelCompletions('la', 2, LABELS)).toEqual([]);
    expect(labelCompletions('labyrint', 8, LABELS)).toEqual([]);
    // All of them while no label is typed (in the browser language's order, which these tests do not fix).
    expect(
      labelCompletions('label:', 6, LABELS)
        .map((c) => c.text)
        .sort(),
    ).toEqual(['Människor', 'Svartfolk', 'Älvfolk', 'Övriga humanoider'].sort());
    expect(labelCompletions('label:människa', 14, LABELS)).toEqual([
      { start: 0, end: 14, insert: 'label:Människor ', text: 'Människor', detail: '2' },
    ]);
    expect(labelCompletions('label:hum', 9, LABELS)[0].insert).toBe('label:"Övriga humanoider" ');
    // Not where the caret is not in a part, nor the labels the search names already.
    expect(labelCompletions('label:svartfolk ', 16, LABELS)).toEqual([]);
    expect(labelCompletions('label:Svartfolk label:', 22, LABELS).map((c) => c.text)).not.toContain(
      'Svartfolk',
    );
  });

  it('are put in a search by a click, and taken out by another', () => {
    expect(toggleLabelQuery('män', 'Människor')).toBe('label:Människor ');
    expect(toggleLabelQuery('label:Svartfolk orc', 'Övriga humanoider')).toBe(
      'label:Svartfolk label:"Övriga humanoider" ',
    );
    expect(toggleLabelQuery('label:svartfolk orc', 'Svartfolk')).toBe('orc ');
    expect(toggleLabelQuery('label:Svartfolk', 'Svartfolk')).toBe('');
    expect(namesLabel(parseQuery('label:SVARTFOLK'), 'Svartfolk')).toBe(true);
    expect(namesLabel(parseQuery('label:svart'), 'Svartfolk')).toBe(false);
  });

  it("go right after a table's name, and the key goes with the last", () => {
    const table = { name: 'loot', type: 'weight' as const, entries: [] };

    expect(Object.keys(withTableLabels(table, ['Skatter', 'skatter']))).toEqual([
      'name',
      'labels',
      'type',
      'entries',
    ]);
    expect(withTableLabels(table, ['Skatter']).labels).toEqual(['Skatter']);
    expect(withTableLabels({ ...table, labels: ['A'] }, [])).toEqual(table);
  });
});
