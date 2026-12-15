import { describe, expect, it } from 'vitest';
import {
  addedTables,
  holdersAt,
  replacedTable,
  sameTable,
  withAddedTables,
} from './hit-table-replace';
import { CharacterSheet, HitLocation, HitLocationTable, HitPoints } from './models';

const location = (
  id: string | null,
  number: number,
  name: string,
  from: number,
  to: number,
): HitLocation => ({
  id,
  number,
  name,
  rolls: [{ from, to }],
  box: { x: number, y: 0, w: 1, h: 1 },
});

const table = (id: string | null, name: string, locations: HitLocation[]): HitLocationTable => ({
  id,
  name,
  rolls: [{ name: '', die: 20 }],
  locations,
  totalBox: { x: 5, y: 5, w: 2, h: 2 },
  rollBox: null,
});

const campaignKentaur = table('t1', 'Kentaurer', [
  location('l1', 1, 'Bakben', 1, 4),
  location('l2', 2, 'Framben', 5, 8),
  location('l3', 3, 'Huvud', 9, 20),
]);

const projectKentaur = table(null, 'KENTAURER', [
  location(null, 1, ' bakben ', 1, 6),
  location(null, 2, 'Bål', 7, 10),
  location(null, 4, 'Huvud', 11, 20),
]);

const sheet = (characterId: string, locations: CharacterSheet['locations']): CharacterSheet =>
  ({ characterId, tokenIds: [], locations }) as unknown as CharacterSheet;

describe('replacing a campaign table with a table project one', () => {
  it('keeps the ids of the locations of the same number and name, and the campaign table’s id and name', () => {
    const replaced = replacedTable(campaignKentaur, projectKentaur, true);
    expect(replaced.table.id).toBe('t1');
    expect(replaced.table.name).toBe('Kentaurer');
    expect(replaced.table.locations.map((l) => [l.id, l.number, l.name, l.rolls])).toEqual([
      ['l1', 1, 'bakben', [{ from: 1, to: 6 }]],
      [null, 2, 'Bål', [{ from: 7, to: 10 }]],
      [null, 4, 'Huvud', [{ from: 11, to: 20 }]],
    ]);
    // Framben became Bål at number 2, and Huvud moved from 3 to 4: both lose their HP.
    expect(replaced.lost.map((l) => l.name)).toEqual(['Framben', 'Huvud']);
  });

  it('drops the Total HP box where the campaign does not track Total HP', () => {
    expect(replacedTable(campaignKentaur, projectKentaur, false).table.totalBox).toBeNull();
    expect(replacedTable(campaignKentaur, projectKentaur, true).table.totalBox).toEqual({
      x: 5,
      y: 5,
      w: 2,
      h: 2,
    });
  });

  it('loses nothing when the tables match', () => {
    const same = replacedTable(campaignKentaur, { ...campaignKentaur, id: null }, true);
    expect(same.lost).toEqual([]);
    expect(same.table).toEqual(campaignKentaur);
  });

  it('counts the PCs and NPCs with HP at a location', () => {
    const sheets = [
      sheet('a', [{ locationId: 'l2', max: 4, current: 4 }]),
      sheet('b', [{ locationId: 'l2', max: 0, current: 0 }]),
      sheet('c', [{ locationId: 'l3', max: 3, current: 1 }]),
      sheet('d', [{ locationId: 'l2', max: 0, current: -2 }]),
    ];
    expect(holdersAt(sheets, 'l2')).toBe(2);
    expect(holdersAt(sheets, 'l9')).toBe(0);
  });
});

describe('telling a campaign table from a project one', () => {
  it('is the same whatever the ids, the order of locations and how the name is written', () => {
    const copy = {
      ...campaignKentaur,
      id: null,
      locations: [...campaignKentaur.locations]
        .reverse()
        .map((l) => ({ ...l, id: null, name: ` ${l.name.toUpperCase()}` })),
    };
    expect(sameTable(campaignKentaur, copy, true)).toBe(true);
    expect(sameTable(campaignKentaur, projectKentaur, true)).toBe(false);
  });

  it('counts the Total HP box only where Total HP is tracked', () => {
    const moved = { ...campaignKentaur, totalBox: { x: 0, y: 0, w: 2, h: 2 } };
    expect(sameTable(campaignKentaur, moved, true)).toBe(false);
    expect(sameTable(campaignKentaur, moved, false)).toBe(true);
  });
});

describe('tables added while the GM edits the hit points', () => {
  const settings = (...tables: HitLocationTable[]): HitPoints => ({
    enabled: true,
    totalHpUsed: true,
    hitLocationsUsed: true,
    tables,
    locationsReduceTotal: false,
  });
  const humanoid = table('h', 'Humanoid', []);
  const serpent = table('s', 'Serpent', []);

  it('are those after the others, when nothing else changed', () => {
    expect(addedTables(settings(humanoid), settings(humanoid, campaignKentaur))).toEqual([
      campaignKentaur,
    ]);
    expect(addedTables(settings(humanoid), settings(humanoid))).toBeNull();
    expect(addedTables(settings(humanoid), settings(serpent, campaignKentaur))).toBeNull();
    expect(
      addedTables(settings(humanoid), {
        ...settings(humanoid, campaignKentaur),
        totalHpUsed: false,
      }),
    ).toBeNull();
  });

  it('join the draft after its own tables, unless it has one of the name', () => {
    const draft = { ...settings(humanoid, table(null, 'kentaurer', [])), armorEnabled: true };
    const joined = withAddedTables(draft, [campaignKentaur, serpent]);
    expect(joined.armorEnabled).toBe(true);
    expect(joined.tables.map((t) => t.name)).toEqual(['Humanoid', 'kentaurer', 'Serpent']);
    expect(joined.tables[0]).toBe(humanoid);
  });
});
