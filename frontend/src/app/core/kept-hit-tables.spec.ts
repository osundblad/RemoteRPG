import { describe, expect, it } from 'vitest';
import { keptAs, keptText, tablesInUse } from './kept-hit-tables';
import { CharacterSheet, Creature, HitLocationTable, HitPoints } from './models';

const table = (id: string | null, name: string): HitLocationTable => ({
  id,
  name,
  rolls: [{ name: '', die: 20 }],
  locations: [{ id: null, number: 1, name: 'Body', rolls: [{ from: 1, to: 20 }], box: null }],
  totalBox: null,
  rollBox: null,
});

const settings = (...tables: HitLocationTable[]): HitPoints => ({
  enabled: true,
  totalHpUsed: false,
  hitLocationsUsed: true,
  tables,
  locationsReduceTotal: false,
});

const sheets = (...tableIds: (string | null)[]) =>
  tableIds.map((tableId) => ({ tableId })) as unknown as CharacterSheet[];
const creature = (name: string, table: string) =>
  ({ id: name, name, form: `hp:\n  table: ${table}\n` }) as unknown as Creature;

describe('the hit location tables a settings file leaves out that are in use', () => {
  const campaign = settings(table('h', 'Humanoid'), table('k', 'Kentaurer'), table('o', 'Oanvänd'));

  it('are those a sheet picks or a creature names, not those the file has or nobody uses', () => {
    const inUse = tablesInUse([table(null, 'HUMANOID')], campaign, sheets('k', null, 'h'), [
      creature('Kentaur', 'kentaurer'),
      creature('Människa', 'Humanoid'),
    ]);
    expect(inUse.kept.map(keptText)).toEqual(['Kentaurer (1 PC or NPC, the creature Kentaur)']);
    expect(inUse.full).toEqual([]);
  });

  it('are none when the file’s single table replaces the campaign’s single one', () => {
    expect(
      tablesInUse([table(null, 'Other')], settings(table('h', 'Humanoid')), sheets('h'), []).kept,
    ).toEqual([]);
  });

  it('are left out past the tables a campaign may have', () => {
    const file = Array.from({ length: 12 }, (_, i) => table(null, `T${i}`));
    const inUse = tablesInUse(file, campaign, sheets('k'), []);
    expect(inUse.kept).toEqual([]);
    expect(inUse.full.map((k) => k.table.name)).toEqual(['Kentaurer']);
  });

  it('get a Total HP box only where the file tracks Total HP', () => {
    const kept = table('k', 'Kentaurer');
    expect(keptAs(kept, settings()).totalBox).toBeNull();
    expect(keptAs(kept, { ...settings(), totalHpUsed: true }).totalBox).toEqual({
      x: 0,
      y: 0,
      w: 2,
      h: 2,
    });
  });
});
