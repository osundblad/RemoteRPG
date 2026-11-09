import { describe, expect, it } from 'vitest';
import { CharacterSheet } from '../core/models';
import { matchSheetSearch, sheetSearchEntries, sheetValue } from './sheet-search';

const sheet = (skills: Record<string, number>): CharacterSheet => ({
  characterId: 'c',
  tokenIds: ['t'],
  stats: [{ statId: 'int', value: 14 }],
  skills: Object.entries(skills).map(([name, value]) => ({ name, value })),
  total: null,
  locations: [],
});

describe('sheet search', () => {
  const entries = sheetSearchEntries(
    [
      { id: 'int', name: 'Intelligens', abbreviation: 'INT' },
      { id: null, name: 'Unsaved', abbreviation: 'UNS' },
    ],
    [sheet({ Bildning: 40, Intuition: 20 }), sheet({ bildning: 10, Jakt: 5 })],
  );

  it('lists the saved stats, then each skill once ignoring case, sorted', () => {
    expect(entries.map((e) => e.label)).toEqual([
      'Intelligens (INT)',
      'Bildning',
      'Intuition',
      'Jakt',
    ]);
  });

  it('matches anywhere in a name or abbreviation, ignoring case, an exact name winning', () => {
    expect(matchSheetSearch(entries, 'IN').map((e) => e.label)).toEqual([
      'Intelligens (INT)',
      'Bildning',
      'Intuition',
    ]);
    expect(matchSheetSearch(entries, 'int').map((e) => e.label)).toEqual(['Intelligens (INT)']);
    expect(matchSheetSearch(entries, ' bildning ').map((e) => e.label)).toEqual(['Bildning']);
    expect(matchSheetSearch(entries, '  ')).toEqual([]);
  });

  it('reads the value from a sheet, or null when it does not have it', () => {
    const [int, bildning, , jakt] = entries;
    expect(sheetValue(sheet({ BILDNING: 7 }), int)).toBe(14);
    expect(sheetValue(sheet({ BILDNING: 7 }), bildning)).toBe(7);
    expect(sheetValue(sheet({ BILDNING: 7 }), jakt)).toBeNull();
    expect(sheetValue(undefined, int)).toBeNull();
  });

  it('reads a stat with its temporary modifier', () => {
    const [int] = entries;
    const lowered = { ...sheet({}), stats: [{ statId: 'int', value: 16, modifier: -4 }] };
    expect(sheetValue(lowered, int)).toBe(12);
  });

  it('reads stats and skills with the gear that is on', () => {
    const [int, bildning] = entries;
    const geared = {
      ...sheet({ BILDNING: 7 }),
      gear: [
        {
          id: 'g1',
          name: 'Book',
          active: true,
          armor: [],
          stats: [{ statId: 'int', change: 2 }],
          skills: [{ name: 'bildning', change: -10 }],
        },
      ],
    };
    expect(sheetValue(geared, int)).toBe(16);
    expect(sheetValue(geared, bildning)).toBe(0);
  });
});
