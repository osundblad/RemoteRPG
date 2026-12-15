import { CharacterSheet, HitLocation, HitLocationTable, HitPoints } from './models';
import { sameJson } from './same-json';

/**
 * Copying a table project's hit location table over the campaign's table of that name (Campaign › Hit points), and
 * keeping a GM's unsaved hit point settings when a table is added meanwhile (by a creature that brought it, say).
 */

/** What replacing a campaign's table with another gives: see {@link replacedTable}. */
export interface Replaced {
  /** The new table, with the campaign table's id and name, so sheets that use it keep using it. */
  table: HitLocationTable;
  /** The campaign table's locations the new one has no match for: PCs' and NPCs' HP there go with them. */
  lost: HitLocation[];
}

/**
 * The campaign's table {@code existing} with the locations of {@code incoming}: a location keeps its id, and so the HP
 * sheets have there, when the campaign's table has one of the same number and the same name (ignoring case and spaces
 * around it); a location renamed at the same number is another location. The Total HP box only when the campaign
 * tracks Total HP.
 */
export function replacedTable(
  existing: HitLocationTable,
  incoming: HitLocationTable,
  totalHpUsed: boolean,
): Replaced {
  const kept = new Set<string>();
  const locations = incoming.locations.map((location) => {
    const match = existing.locations.find(
      (l) =>
        l.id !== null &&
        !kept.has(l.id) &&
        l.number !== null &&
        l.number === location.number &&
        sameName(l.name, location.name),
    );
    if (match?.id) {
      kept.add(match.id);
    }
    return { ...location, id: match?.id ?? null, name: location.name.trim() };
  });
  return {
    table: {
      ...incoming,
      id: existing.id,
      name: existing.name.trim(),
      locations,
      totalBox: totalHpUsed ? (incoming.totalBox ?? null) : null,
    },
    lost: existing.locations.filter((l) => l.id !== null && !kept.has(l.id)),
  };
}

/** How many PCs and NPCs have HP at the location: those whose sheets keep any there. */
export function holdersAt(sheets: readonly CharacterSheet[], locationId: string): number {
  return sheets.filter((s) =>
    s.locations.some((l) => l.locationId === locationId && (l.max > 0 || l.current !== 0)),
  ).length;
}

/**
 * Whether two tables are the same as a campaign uses them: their dice and their locations' numbers, names, rolls and
 * places in the figure, whatever their ids and however their names are written (case, spaces around them). The Total
 * HP box counts only when the campaign tracks Total HP.
 */
export function sameTable(a: HitLocationTable, b: HitLocationTable, totalHpUsed: boolean): boolean {
  return sameJson(comparable(a, totalHpUsed), comparable(b, totalHpUsed));
}

function comparable(table: HitLocationTable, totalHpUsed: boolean): unknown {
  return {
    rolls: table.rolls,
    rollBox: table.rollBox ?? null,
    totalBox: totalHpUsed ? (table.totalBox ?? null) : null,
    locations: [...table.locations]
      .sort((x, y) => (x.number ?? 0) - (y.number ?? 0))
      .map((l) => ({
        number: l.number,
        name: l.name.trim().toLowerCase(),
        rolls: l.rolls,
        box: l.box ?? null,
      })),
  };
}

/**
 * The tables added at the end of the campaign's hit point settings between {@code before} and {@code now}, when that
 * is all that changed (a creature brought its table, say); null when anything else changed too.
 */
export function addedTables(before: HitPoints, now: HitPoints): HitLocationTable[] | null {
  const count = before.tables.length;
  if (
    now.tables.length <= count ||
    !sameJson({ ...before, tables: [] }, { ...now, tables: [] }) ||
    !sameJson(before.tables, now.tables.slice(0, count))
  ) {
    return null;
  }
  return now.tables.slice(count);
}

/**
 * The GM's draft with the tables added meanwhile after its own, those of a name it has already left out (its own of
 * that name is what Save keeps).
 */
export function withAddedTables(draft: HitPoints, added: readonly HitLocationTable[]): HitPoints {
  const names = new Set(draft.tables.map((t) => t.name.trim().toLowerCase()));
  return {
    ...draft,
    tables: [...draft.tables, ...added.filter((t) => !names.has(t.name.trim().toLowerCase()))],
  };
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
