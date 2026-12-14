import { describe, expect, it } from 'vitest';
import { NAME_ORDER, search, SearchFields, shownLine } from './search';

interface Item {
  name: string;
  gives?: string;
  text?: string;
}

const fields: SearchFields<Item> = {
  title: (i) => i.name,
  names: (i) => [i.name, i.gives],
  text: (i) => i.text,
};

const items: Item[] = [
  {
    name: 'Vätte',
    text: 'description: |\n  **Svartfolk** – Monsterbok II, s. 54\nstats:\n  STY: ${sty=2D6}',
  },
  { name: 'Blodsalv', text: '**Älvfolk – Alver** – Monsterbok II, s. 19' },
  { name: 'orch normal', gives: 'Orch', text: '**Svartfolk** – Monsterbok II, s. 48' },
  { name: 'Alvdrottning', text: '' },
  { name: 'Halvorch' },
];

const names = (typed: string) => search(items, typed, fields).map((f) => f.item.name);

describe('search', () => {
  describe('by labels', () => {
    interface Labelled {
      name: string;
      labels: string[];
      text?: string;
    }
    const labelled: Labelled[] = [
      { name: 'Halvalv', labels: ['Människor', 'Älvfolk'] },
      { name: 'Halvlängdsman', labels: ['Människor'] },
      { name: 'Halvorch', labels: ['Humanoider', 'Människor', 'Svartfolk'] },
      { name: 'Dvärg', labels: ['Stenfolk'], text: 'ser lika långt som en människa med fackla' },
      { name: 'Vätte', labels: ['Svartfolk'] },
    ];
    const byLabels: SearchFields<Labelled> = {
      title: (i) => i.name,
      names: (i) => [i.name],
      labels: (i) => i.labels,
      text: (i) => i.text,
    };
    const find = (typed: string, operators = true) =>
      search(labelled, typed, byLabels, { operators }).map((f) => [f.item.name, f.rank, f.line]);

    it('finds a word in a label as in a name, after a name starting with it, saying which label', () => {
      expect(find('människa')).toEqual([
        ['Halvalv', 1, 'Label: Människor'],
        ['Halvlängdsman', 1, 'Label: Människor'],
        ['Halvorch', 1, 'Label: Människor'],
        ['Dvärg', 2, 'ser lika långt som en människa med fackla'],
      ]);
      expect(find('vätte svart')).toEqual([['Vätte', 1, 'Label: Svartfolk']]);
    });

    it('keeps only the items carrying every label asked for, and searches the other words among them', () => {
      expect(find('label:människa halv')).toEqual([
        ['Halvalv', 0, null],
        ['Halvlängdsman', 0, null],
        ['Halvorch', 0, null],
      ]);
      expect(find('label:människa label:svartfolk')).toEqual([['Halvorch', 0, null]]);
      expect(find('label:Stenfolk människa')).toEqual([
        ['Dvärg', 2, 'ser lika långt som en människa med fackla'],
      ]);
      expect(find('label:troll')).toEqual([]);
      // label: with no label yet asks for none.
      expect(find('label: vätte')).toEqual([['Vätte', 0, null]]);
    });

    it('reads label: as a word where the field is a name too', () => {
      expect(find('label:svartfolk', false)).toEqual([]);
    });
  });

  it('finds a word anywhere in a name, ignoring case, those starting with it first', () => {
    expect(names('ALV')).toEqual(['Alvdrottning', 'Blodsalv', 'Halvorch']);
  });

  it('finds by any of the names, the one given too', () => {
    expect(names('orch')).toEqual(['orch normal', 'Halvorch']);
    expect(search(items, 'orch', fields)[0]).toEqual({ item: items[2], rank: 0, line: null });
  });

  it('finds by the text after the names, with the line that holds it, tidied', () => {
    expect(search(items, 'svartfolk', fields)).toEqual([
      { item: items[2], rank: 2, line: 'Svartfolk – Monsterbok II, s. 48' },
      { item: items[0], rank: 2, line: 'Svartfolk – Monsterbok II, s. 54' },
    ]);
  });

  it('needs every word, each in a name or the text, and shows the line with those no name has (else the first)', () => {
    expect(search(items, 'orch svartfolk', fields)).toEqual([
      { item: items[2], rank: 2, line: 'Svartfolk – Monsterbok II, s. 48' },
    ]);
    expect(names('älvfolk alver')).toEqual(['Blodsalv']);
    expect(names('älvfolk svartfolk')).toEqual([]);
    expect(search(items, 'sty svartfolk', fields)[0].line).toBe('STY: ${sty=2D6}');
  });

  it('gives all with nothing typed, in alphabetical order', () => {
    expect(names('  ')).toEqual(['Alvdrottning', 'Blodsalv', 'Halvorch', 'orch normal', 'Vätte']);
    expect(search([{ name: 'b' }], '', { title: (i) => i.name, names: () => [] })).toEqual([
      { item: { name: 'b' }, rank: 0, line: null },
    ]);
  });

  it('finds nothing by the text when there is none to read', () => {
    expect(search(items, 'svartfolk', { title: fields.title, names: fields.names })).toEqual([]);
  });
});

describe('a long line found', () => {
  it('is shown from the word found when that starts far into it', () => {
    const cyklop = {
      name: 'Cyklop',
      text: '- Förmågor: ett enda öga utan djupseende, ser halvt så långt som en människa',
    };
    expect(search([cyklop], 'alv', fields)[0].line).toBe('…halvt så långt som en människa');
    expect(search([cyklop], 'djupseendeutan', fields)).toEqual([]);
    const glued = { name: 'X', text: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaahalvt' };
    expect(search([glued], 'halvt', fields)[0].line).toBe('…halvt');
    expect(search([cyklop], 'förmågor', fields)[0].line).toBe(
      'Förmågor: ett enda öga utan djupseende, ser halvt så långt som en människa',
    );
  });
});

describe('the name order', () => {
  it('ignores case and reads numbers by value', () => {
    expect(['orc 10', 'Orc 2', 'bandit'].sort(NAME_ORDER.compare)).toEqual([
      'bandit',
      'Orc 2',
      'orc 10',
    ]);
  });
});

describe('a line shown under a name', () => {
  it('loses the marks that only format it', () => {
    expect(shownLine('  - **Svartfolk** – s. 54 ')).toBe('Svartfolk – s. 54');
    expect(shownLine('## Rules')).toBe('Rules');
    expect(shownLine('> __quoted__')).toBe('quoted');
    expect(shownLine('"Gold   coins"')).toBe('Gold coins');
    expect(shownLine("name: 'Vakt'")).toBe("name: 'Vakt'");
  });
});
