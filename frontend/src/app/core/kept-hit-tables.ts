import { formTableName } from './creature-form';
import { freeSpot } from './hit-figure';
import { CharacterSheet, Creature, HitLocationTable, HitPoints } from './models';
import { MAX_TABLES } from './rules-limits';

/**
 * The campaign's hit location tables a campaign settings file leaves out that are in use, which Upload System keeps:
 * copied from a table project, or brought by a creature, they are no part of the system the file gives, and replacing
 * the settings would otherwise take them, and the HP sheets have in them, away.
 */

/** A table kept, and what uses it. */
export interface KeptTable {
  table: HitLocationTable;
  /** How many PCs and NPCs use it (their sheets pick it). */
  sheets: number;
  /** The names of the campaign creatures whose forms name it. */
  creatures: string[];
}

/** The tables kept, and those in use left out all the same, as the campaign may have no more tables. */
export interface TablesInUse {
  kept: KeptTable[];
  /** In use too, but deleted all the same: the file's tables and those kept fill the campaign. */
  full: KeptTable[];
}

/**
 * The campaign's tables that none of the file's tables replaces (by name, ignoring case; a single table replaces the
 * campaign's single table whatever their names, as the file is read) and that a sheet picks or a campaign creature's
 * form names, in the campaign's order, as many as fit after the file's tables.
 */
export function tablesInUse(
  fileTables: readonly HitLocationTable[],
  current: HitPoints,
  sheets: readonly CharacterSheet[],
  creatures: readonly Creature[],
): TablesInUse {
  const result: TablesInUse = { kept: [], full: [] };
  if (fileTables.length === 1 && current.tables.length === 1) {
    return result;
  }
  const inFile = new Set(fileTables.map((t) => t.name.trim().toLowerCase()));
  const named = creatures.map((c) => ({
    name: c.name,
    table: formTableName(c.form).toLowerCase(),
  }));
  let room = MAX_TABLES - fileTables.length;
  for (const table of current.tables) {
    const key = table.name.trim().toLowerCase();
    if (!table.id || inFile.has(key)) {
      continue;
    }
    const use: KeptTable = {
      table,
      sheets: sheets.filter((s) => s.tableId === table.id).length,
      creatures: named.filter((c) => c.table === key).map((c) => c.name),
    };
    if (!use.sheets && !use.creatures.length) {
      continue;
    }
    if (room > 0) {
      result.kept.push(use);
      room--;
    } else {
      result.full.push(use);
    }
  }
  return result;
}

/**
 * A kept table as the file's settings have it: its Total HP box where they track Total HP (in the first free spot when
 * it had none), none where they do not.
 */
export function keptAs(table: HitLocationTable, hitPoints: HitPoints): HitLocationTable {
  return {
    ...table,
    totalBox: hitPoints.totalHpUsed
      ? (table.totalBox ?? freeSpot(2, 2, table.locations) ?? freeSpot(1, 1, table.locations))
      : null,
  };
}

/** "Kentaurer (3 PCs and NPCs, the creature Kentaur)", saying what uses a kept table. */
export function keptText(kept: KeptTable): string {
  const uses = [
    ...(kept.sheets ? [kept.sheets === 1 ? '1 PC or NPC' : `${kept.sheets} PCs and NPCs`] : []),
    ...(kept.creatures.length
      ? [`the creature${kept.creatures.length === 1 ? '' : 's'} ${listed(kept.creatures)}`]
      : []),
  ];
  return `${kept.table.name.trim()} (${uses.join(', ')})`;
}

/** "a", "a and b", "a, b and c". */
function listed(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}
