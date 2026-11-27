import { Document, isMap, isNode, isScalar } from 'yaml';
import { flag, isRecord, shown, unknownKeys, wholeNumberIn } from './plain-values';
import { inGrid, overlap } from './hit-figure';
import { DEFAULT_TABLE_NAME } from './hit-tables';
import { HitLocation, HitLocationBox, HitLocationTable, HitPoints } from './models';
import { readYamlMap } from './yaml-map';
import {
  DEFAULT_DIE,
  MAX_DIE,
  MAX_LOCATION_NUMBER,
  MAX_LOCATIONS,
  MAX_NAME,
  MAX_TABLES,
  MIN_DIE,
} from './rules-limits';

/**
 * Hit points in files: the hit points of a campaign settings file (tracking, armor, the hit location tables and their
 * locations, with the sheet boxes they fill) and a file of a single hit location table, and read back with what cannot
 * be used left out and named.
 */

const HP_KEYS = [
  'track',
  'total hp',
  'hit locations',
  'locations reduce total',
  'armor',
  'rolls in dice log',
  'tables',
];
const TABLE_KEYS = ['die', 'total hp box', 'roll box', 'locations'];
/** The keys of the single table of files from before there could be several, given among the hit points. */
const LEGACY_TABLE_KEYS = TABLE_KEYS;
const LOCATION_KEYS = ['name', 'rolls', 'box'];

/** A table as in the tables of a settings file: its die, Total HP and roll button boxes and locations. */
export function tableEntry(table: HitLocationTable): Record<string, unknown> {
  return {
    die: table.die,
    ...(table.totalBox ? { 'total hp box': boxText(table.totalBox) } : {}),
    ...(table.rollBox ? { 'roll box': boxText(table.rollBox) } : {}),
    // A Map keeps the table's order; an object would put its number keys in numeric order.
    locations: table.locations.length
      ? new Map(
          table.locations.map((l, i) => {
            const rolls = l.rollFrom === l.rollTo ? l.rollFrom : `${l.rollFrom}-${l.rollTo}`;
            const box = l.box && boxText(l.box);
            return [
              l.number ?? i + 1,
              box ? { name: l.name, rolls, box } : { name: l.name, rolls },
            ];
          }),
        )
      : null,
  };
}

/**
 * A hit location table as a file: the table keyed by its name, as among the tables of a settings file, e.g.
 *
 * <pre>
 * Humanoid:
 *   die: 20
 *   total hp box: 0,0,2,2
 *   locations:
 *     1: { name: Right leg, rolls: 1-3, box: 2,6,2,2.5 }
 *     7: { name: Head, rolls: 19-20 }
 * </pre>
 */
export function hitLocationTableToYaml(table: HitLocationTable): string {
  return new Document(new Map([[table.name.trim(), tableEntry(table)]])).toString({
    nullStr: '',
  });
}

/** A hit location table file read: the table (without ids) and what was left out; or, when it is none, why. */
export type HitLocationTableFile =
  { ok: true; table: HitLocationTable; ignored: string[] } | { ok: false; problems: string[] };

/**
 * Reads a hit location table file, or the tables of a campaign settings file. Of several tables, the one called
 * {@code preferred} (ignoring case) is read, else the first; the others are left out.
 */
export function hitLocationTableFromYaml(text: string, preferred = ''): HitLocationTableFile {
  const notATable = { ok: false as const, problems: ['The file must give a hit location table.'] };
  const read = readYamlMap(text, notATable.problems[0]);
  if (!read.ok) {
    return read;
  }
  const { doc, file } = read;
  const ignored: string[] = [];
  const tables =
    'hit points' in file
      ? readHitPoints(doc, file['hit points'], []).tables
      : readTables(doc, [], file, ignored);
  if (!tables.length) {
    return notATable;
  }
  const wanted = preferred.trim().toLowerCase();
  const table = tables.find((t) => t.name.toLowerCase() === wanted) ?? tables[0];
  ignored.push(...tables.filter((t) => t !== table).map((t) => `table ${t.name}`));
  return { ok: true, table, ignored };
}

/**
 * The entries of the map at {@code path} as key and value, in the file's order: read into an object, number keys
 * would come in numeric order. Null when there is no map there.
 */
function entriesAt(doc: Document, path: string[]): [string, unknown][] | null {
  const node = doc.getIn(path, true);
  if (!isMap(node)) {
    return null;
  }
  return node.items.map((pair) => [
    String(isScalar(pair.key) ? pair.key.value : pair.key),
    isNode(pair.value) ? pair.value.toJS(doc) : (pair.value ?? null),
  ]);
}

export function readHitPoints(doc: Document, value: unknown, ignored: string[]): HitPoints {
  const hp: HitPoints = {
    enabled: false,
    totalHpUsed: false,
    hitLocationsUsed: false,
    tables: [],
    locationsReduceTotal: false,
    armorEnabled: false,
    hitRollsInLog: true,
  };
  if (value === undefined || value === null) {
    return hp;
  }
  if (!isRecord(value)) {
    ignored.push('hit points');
    return hp;
  }
  const legacy = !('tables' in value) && LEGACY_TABLE_KEYS.some((k) => k in value);
  ignored.push(
    ...unknownKeys(value, legacy ? [...HP_KEYS, ...LEGACY_TABLE_KEYS] : HP_KEYS).map(
      (k) => `hit points ${k}`,
    ),
  );
  hp.enabled = flag(value, 'track', false, 'hit points', ignored);
  hp.totalHpUsed = flag(value, 'total hp', false, 'hit points', ignored);
  hp.hitLocationsUsed = flag(value, 'hit locations', false, 'hit points', ignored);
  hp.locationsReduceTotal = flag(value, 'locations reduce total', false, 'hit points', ignored);
  hp.armorEnabled = flag(value, 'armor', false, 'hit points', ignored);
  hp.hitRollsInLog = flag(value, 'rolls in dice log', true, 'hit points', ignored);
  if (legacy) {
    // TODO: remove reading a single table in place of tables once the files from before tables are converted.
    hp.tables = [readTable(doc, ['hit points'], DEFAULT_TABLE_NAME, value, '', ignored)];
  } else {
    hp.tables = readTables(doc, ['hit points', 'tables'], value['tables'], ignored);
  }
  const anyLocation = hp.tables.some((t) => t.locations.length);
  if (hp.enabled && !hp.totalHpUsed && (!hp.hitLocationsUsed || !anyLocation)) {
    ignored.push('hit points track (needs Total HP or a hit location)');
    hp.enabled = false;
  }
  if (hp.armorEnabled && !hp.enabled) {
    ignored.push('hit points armor (needs hit points tracked)');
    hp.armorEnabled = false;
  }
  return hp;
}

/**
 * The tables by name at {@code path}, in the file's order; names used twice (ignoring case) or too long are left out.
 */
function readTables(
  doc: Document,
  path: string[],
  value: unknown,
  ignored: string[],
): HitLocationTable[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('hit points tables');
    return [];
  }
  const tables: HitLocationTable[] = [];
  for (const [key, entry] of entriesAt(doc, path) ?? Object.entries(value)) {
    const name = key.trim();
    const fields = entry === null ? {} : entry;
    if (
      !name ||
      name.length > MAX_NAME ||
      tables.length >= MAX_TABLES ||
      tables.some((t) => t.name.toLowerCase() === name.toLowerCase()) ||
      !isRecord(fields)
    ) {
      ignored.push(`table ${key}`);
      continue;
    }
    ignored.push(...unknownKeys(fields, TABLE_KEYS).map((k) => `${name} ${k}`));
    tables.push(readTable(doc, [...path, key], name, fields, `${name} `, ignored));
  }
  return tables;
}

/** A table's die, locations and Total HP box, from {@code fields} at {@code path}; {@code owner} prefixes what is left out. */
function readTable(
  doc: Document,
  path: string[],
  name: string,
  fields: Record<string, unknown>,
  owner: string,
  ignored: string[],
): HitLocationTable {
  const table: HitLocationTable = {
    id: null,
    name,
    die: DEFAULT_DIE,
    locations: [],
    totalBox: null,
    rollBox: null,
  };
  const die = fields['die'];
  if (wholeNumberIn(die, MIN_DIE, MAX_DIE)) {
    table.die = die;
  } else if (die !== undefined && die !== null) {
    ignored.push(`${owner}die ${shown(die)}`);
  }
  table.locations = readLocations(
    fields['locations'],
    entriesAt(doc, [...path, 'locations']),
    table.die,
    ignored,
  );
  const totalBox = fields['total hp box'];
  if (totalBox !== undefined && totalBox !== null) {
    const box = boxOf(totalBox);
    if (box && !table.locations.some((l) => l.box && overlap(l.box, box))) {
      table.totalBox = box;
    } else {
      ignored.push(`${owner}total hp box ${shown(totalBox)}`);
    }
  }
  const rollBox = fields['roll box'];
  if (rollBox !== undefined && rollBox !== null) {
    const box = boxOf(rollBox);
    const taken = [...table.locations.map((l) => l.box), table.totalBox];
    if (box && !taken.some((other) => other && overlap(other, box))) {
      table.rollBox = box;
    } else {
      ignored.push(`${owner}roll box ${shown(rollBox)}`);
    }
  }
  return table;
}

/**
 * Locations keyed by number, each with its name, rolls and box. A key that is not a number is a location from a file
 * made before locations had numbers: the key is its name and the value its rolls, or its rolls and box.
 */
function readLocations(
  value: unknown,
  entries: [string, unknown][] | null,
  die: number,
  ignored: string[],
): HitLocation[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('locations');
    return [];
  }
  const locations: HitLocation[] = [];
  for (const [key, entry] of entries ?? Object.entries(value)) {
    let number: number | null = null;
    let name: string;
    if (/^\s*\d+\s*$/.test(key)) {
      number = Number(key);
      const given = isRecord(entry) ? entry['name'] : undefined;
      name = given === undefined || given === null ? '' : String(given).trim();
    } else {
      // TODO: remove reading hit locations keyed by name once the files from before location numbers are converted.
      name = key.trim();
    }
    const label = number === null ? name : `location ${number}${name ? ` ${name}` : ''}`;
    let rolls = entry;
    let box: HitLocationBox | null = null;
    if (isRecord(entry)) {
      ignored.push(
        // A location without a number takes its name from its key.
        ...unknownKeys(
          entry,
          number === null ? LOCATION_KEYS.filter((k) => k !== 'name') : LOCATION_KEYS,
        ).map((k) => `${label} ${k}`),
      );
      rolls = entry['rolls'];
      if (entry['box'] !== undefined && entry['box'] !== null) {
        box = boxOf(entry['box']);
        if (!box || locations.some((l) => l.box && overlap(l.box, box!))) {
          ignored.push(`${label} box ${shown(entry['box'])}`);
          box = null;
        }
      }
    } else if (number !== null) {
      rolls = undefined; // a numbered location needs its name
    }
    const range = rollRange(rolls);
    const usable =
      name &&
      name.length <= MAX_NAME &&
      locations.length < MAX_LOCATIONS &&
      (number === null ||
        (number >= 1 &&
          number <= MAX_LOCATION_NUMBER &&
          !locations.some((l) => l.number === number))) &&
      !locations.some((l) => l.name.toLowerCase() === name.toLowerCase()) &&
      range &&
      range.from >= 1 &&
      range.to <= die &&
      !locations.some((l) => range.from <= l.rollTo && range.to >= l.rollFrom);
    if (usable) {
      locations.push({ id: null, number, name, rollFrom: range.from, rollTo: range.to, box });
    } else {
      ignored.push(rolls === null || rolls === undefined ? label : `${label} ${shown(rolls)}`);
    }
  }
  return locations;
}

function boxText(box: HitLocationBox): string {
  return `${box.x},${box.y},${box.w},${box.h}`;
}

/** "x,y,w,h" (whole or half cells, such as 2.5) inside the grid, or null. */
function boxOf(value: unknown): HitLocationBox | null {
  const parts = typeof value === 'string' ? value.split(',').map((p) => p.trim()) : [];
  if (parts.length !== 4 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) {
    return null;
  }
  const [x, y, w, h] = parts.map(Number);
  const box = { x, y, w, h };
  return inGrid(box) ? box : null;
}

/** A roll (7) or rolls (7-9, lowest first). */
function rollRange(value: unknown): { from: number; to: number } | null {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return { from: value, to: value };
  }
  const match = typeof value === 'string' ? /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(value) : null;
  if (!match) {
    return null;
  }
  const from = Number(match[1]);
  const to = Number(match[2]);
  return from <= to ? { from, to } : null;
}
