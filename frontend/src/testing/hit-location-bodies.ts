import { WritableSignal } from '@angular/core';
import { vi } from 'vitest';
import { onlyRoll } from '../app/core/hit-tables';
import { libraryBodies, LibraryBody } from '../app/core/library-bodies';
import { AddedHitLocationTables, HitLocationTable, HitPoints } from '../app/core/models';
import { MAX_TABLES } from '../app/core/rules-limits';

// A helper for the specs, outside any spec file (see zip.ts): hit location tables of table projects, which creatures
// and NPCs naming one bring along, and a stand-in for the server that adds them to the campaign.

/** A table project's form holding the hit location table of a body: one location, rolled on a d20. */
export function bodyForm(name: string, location = 'Hästkropp'): string {
  return [
    'type: Hit locations',
    `${name}:`,
    '  die: 20',
    '  total hp box: 0,0,2,2',
    '  locations:',
    '    1:',
    `      name: ${location}`,
    '      rolls: 1-20',
    '',
  ].join('\n');
}

/** The hit location tables of a table project with forms of these bodies. */
export function projectBodies(project: string, ...names: string[]): LibraryBody[] {
  return libraryBodies([
    {
      id: `project-${project}`,
      name: project,
      tables: [],
      forms: names.map((name) => ({ name: `${name}.yaml`, content: bodyForm(name) })),
    },
  ]);
}

/** A hit location table of the campaign, by name. */
export function campaignTable(name: string): HitLocationTable {
  return {
    id: `t-${name}`,
    name,
    rolls: onlyRoll(20),
    locations: [
      { id: `l-${name}`, number: 1, name: 'Body', rolls: [{ from: 1, to: 20 }], box: null },
    ],
    totalBox: null,
    rollBox: null,
  };
}

/** A campaign's hit point settings with hit locations, and tables of these names. */
export function hitPointsWith(...names: string[]): HitPoints {
  return {
    enabled: true,
    totalHpUsed: true,
    hitLocationsUsed: true,
    tables: names.map(campaignTable),
    locationsReduceTotal: false,
  };
}

/**
 * A stand-in for CampaignCommands.addHitLocationTables, as the server answers: each table whose name the campaign
 * lacks is added after its others while it has room, the rest of those left out for room; the board's settings are
 * changed as the store changes them.
 */
export function addingTables(board: WritableSignal<{ hitPoints: HitPoints } & object>) {
  return vi.fn(async (tables: HitLocationTable[]): Promise<AddedHitLocationTables> => {
    const hitPoints = board().hitPoints;
    const added: string[] = [];
    const full: string[] = [];
    const now = [...hitPoints.tables];
    for (const table of tables) {
      const key = table.name.trim().toLowerCase();
      if (now.some((t) => t.name.trim().toLowerCase() === key)) {
        continue;
      }
      if (now.length >= MAX_TABLES) {
        full.push(table.name);
        continue;
      }
      now.push({ ...table, id: `t-${table.name}` });
      added.push(table.name);
    }
    const saved = { ...hitPoints, tables: now };
    board.update((b) => ({ ...b, hitPoints: saved }));
    return { added, full, hitPoints: saved };
  });
}
