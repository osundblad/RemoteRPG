import {
  CharacterSheet,
  HitLocation,
  HitLocationTable,
  HitPoints,
  HitRoll,
  RollRange,
} from './models';

/** The name of the table a new campaign gets, and that of the only table of files from before there were more. */
export const DEFAULT_TABLE_NAME = 'Humanoid';

/**
 * What the first line of a hit location table's file says it is ({@code type: Hit locations}): a form of a table
 * project that holds such a table, for campaigns to copy, and the file a table's Download gives.
 */
export const HIT_LOCATIONS_TYPE = 'Hit locations';

/** The table a sheet uses: the one it names, else the campaign's first; null when the campaign has none. */
export function tableOf(
  hitPoints: HitPoints | null | undefined,
  sheet: Pick<CharacterSheet, 'tableId'> | null | undefined,
): HitLocationTable | null {
  const tables = hitPoints?.tables ?? [];
  return tables.find((t) => t.id !== null && t.id === sheet?.tableId) ?? tables[0] ?? null;
}

/** The hit locations of the table a sheet uses; none when the campaign has no table. */
export function locationsOf(
  hitPoints: HitPoints | null | undefined,
  sheet: Pick<CharacterSheet, 'tableId'> | null | undefined,
): HitLocation[] {
  return tableOf(hitPoints, sheet)?.locations ?? [];
}

/** The table with this name, ignoring case and surrounding spaces; null when there is none. */
export function tableNamed(
  hitPoints: HitPoints | null | undefined,
  name: string | null | undefined,
): HitLocationTable | null {
  const key = (name ?? '').trim().toLowerCase();
  return (key && hitPoints?.tables.find((t) => t.name.trim().toLowerCase() === key)) || null;
}

/**
 * One saved location per number used in any table, for gear, whose armor is at a number in whatever table the wearer
 * uses: named after the location of each table with that number, e.g. "Chest / Forequarters". In the order of the
 * first table that has each.
 */
export function locationsByNumber(tables: readonly HitLocationTable[]): HitLocation[] {
  const byNumber = new Map<number, HitLocation & { names: string[] }>();
  for (const table of tables) {
    for (const l of table.locations) {
      if (!l.id || l.number === null) {
        continue;
      }
      const seen = byNumber.get(l.number);
      if (!seen) {
        byNumber.set(l.number, { ...l, names: [l.name] });
      } else if (!seen.names.includes(l.name)) {
        seen.names.push(l.name);
      }
    }
  }
  return [...byNumber.values()].map(({ names, ...l }) => ({ ...l, name: names.join(' / ') }));
}

/**
 * What a table's hit roll is called when nobody named it: the one roll of a new table, and of tables and files from
 * before there could be several.
 */
export const DEFAULT_ROLL_NAME = 'Melee';

/** The hit rolls of a table rolled for in one way, on a {@code die}: one, called {@link DEFAULT_ROLL_NAME}. */
export function onlyRoll(die: number): HitRoll[] {
  return [{ name: DEFAULT_ROLL_NAME, die }];
}

/** A range as shown, e.g. "1-3", or "20" when it is a single roll; "" for none. */
export function rangeText(range: RollRange | null | undefined): string {
  if (!range) {
    return '';
  }
  return range.from === range.to ? `${range.from}` : `${range.from}-${range.to}`;
}

/**
 * The rolls of the table's hit roll {@code roll} (the first by default) that hit a location, e.g. "1-3", or "20" when
 * it is a single roll; "" when that roll never hits it.
 */
export function rollsOf(location: Pick<HitLocation, 'rolls'>, roll = 0): string {
  return rangeText(location.rolls[roll]);
}

/**
 * The range of each of the table's hit rolls that hits a location, by name, e.g. "Melee 1-3, Ranged 1-2"; a roll that
 * never hits it is shown as "–".
 */
export function everyRoll(
  table: Pick<HitLocationTable, 'rolls'>,
  location: Pick<HitLocation, 'rolls'>,
): string {
  return table.rolls.map((r, i) => `${r.name} ${rangeText(location.rolls[i]) || '–'}`).join(', ');
}

/** The location of the table that a roll of {@code value} on its hit roll {@code roll} hits; null when none is. */
export function locationHit(
  table: Pick<HitLocationTable, 'locations'>,
  roll: number,
  value: number,
): HitLocation | null {
  return (
    table.locations.find((l) => {
      const range = l.rolls[roll];
      return !!range && value >= range.from && value <= range.to;
    }) ?? null
  );
}
