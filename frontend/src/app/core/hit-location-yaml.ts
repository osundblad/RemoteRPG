import { Document, isMap, isNode, isScalar, Pair, YAMLMap } from 'yaml';
import { formLabels, withFormLabels } from './form-labels';
import { leaveOutUnknown, leftOut } from './left-out';
import { flag, isRecord, LONGEST_NAME, shown, textOf, wholeNumberIn } from './plain-values';
import { inGrid, overlap } from './hit-figure';
import { DEFAULT_ROLL_NAME, DEFAULT_TABLE_NAME, HIT_LOCATIONS_TYPE, onlyRoll } from './hit-tables';
import {
  HitLocation,
  HitLocationBox,
  HitLocationTable,
  HitPoints,
  HitRoll,
  RollRange,
} from './models';
import { keyText, readYamlMap, withoutLongNames, yamlDocument } from './yaml-map';
import {
  DEFAULT_DIE,
  MAX_DIE,
  MAX_HIT_ROLLS,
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

/**
 * A table as in the tables of a settings file: its die, Total HP and roll button boxes and locations. A table rolled
 * for in one way, called {@link DEFAULT_ROLL_NAME}, has its die and each location its range, as before there could be
 * several; the others have their dice and each location its ranges by the roll's name, leaving out the rolls that never
 * hit it.
 */
export function tableEntry(table: HitLocationTable): Record<string, unknown> {
  const plain = table.rolls.length === 1 && table.rolls[0].name === DEFAULT_ROLL_NAME;
  const rollsOf = (l: HitLocation): unknown => {
    if (plain) {
      return rangeValue(l.rolls[0]);
    }
    const given = table.rolls.flatMap((r, i) => {
      const range = rangeValue(l.rolls[i]);
      return range === null ? [] : [[r.name, range] as const];
    });
    return given.length ? new Map(given) : null;
  };
  return {
    die: plain ? table.rolls[0].die : new Map(table.rolls.map((r) => [r.name, r.die])),
    ...(table.totalBox ? { 'total hp box': boxText(table.totalBox) } : {}),
    ...(table.rollBox ? { 'roll box': boxText(table.rollBox) } : {}),
    // A Map keeps the table's order; an object would put its number keys in numeric order.
    locations: table.locations.length
      ? new Map(
          table.locations.map((l, i) => {
            const rolls = rollsOf(l);
            const box = l.box && boxText(l.box);
            return [
              l.number ?? i + 1,
              {
                name: l.name,
                ...(rolls === null ? {} : { rolls }),
                ...(box ? { box } : {}),
              },
            ];
          }),
        )
      : null,
  };
}

/** A range as a file has it: the roll (7) or rolls (7-9); null for none. */
function rangeValue(range: RollRange | null | undefined): number | string | null {
  if (!range) {
    return null;
  }
  return range.from === range.to ? range.from : `${range.from}-${range.to}`;
}

/**
 * A hit location table as a file: {@code type: Hit locations}, then the table keyed by its name, as among the tables
 * of a settings file, e.g.
 *
 * <pre>
 * type: Hit locations
 * Humanoid:
 *   die: 20
 *   total hp box: 0,0,2,2
 *   locations:
 *     1: { name: Right leg, rolls: 1-3, box: 2,6,2,2.5 }
 *     7: { name: Head, rolls: 19-20 }
 * </pre>
 *
 * or, with several hit rolls (a location that a roll never hits leaves it out):
 *
 * <pre>
 * type: Hit locations
 * Humanoid:
 *   die: { Melee: 20, Ranged: 6 }
 *   locations:
 *     1: { name: Right leg, rolls: { Melee: 1-3, Ranged: 1 } }
 *     7: { name: Head, rolls: { Melee: 19-20 } }
 * </pre>
 *
 * The same text is a form of a table project that holds the table, for campaigns to copy (see
 * {@link hitLocationFormText}), so a table downloaded from a campaign uploads to a project as it is.
 */
export function hitLocationTableToYaml(table: HitLocationTable): string {
  return hitLocationFormText(table);
}

/**
 * A hit location table as a form of a table project (see {@link hitLocationTableToYaml}), written over the form's
 * {@code previous} text: its labels kept, and its comments too, where what they stand by is still there (a location's
 * by its number, the table's whatever its name), as "# 1/4 av KP" after a location's name says its share of the hit
 * points, which the table has no place for.
 */
export function hitLocationFormText(table: HitLocationTable, previous = ''): string {
  const name = table.name.trim();
  const doc = new Document(
    new Map<string, unknown>([
      ['type', HIT_LOCATIONS_TYPE],
      [name, tableEntry(numbered(table))],
    ]),
  );
  const old = previous.trim() ? yamlDocument(previous) : null;
  if (old && !old.errors.length && isMap(old.contents) && isMap(doc.contents)) {
    const top = (map: YAMLMap) => ({
      type: map.items.find((p) => keyText(p.key) === 'type'),
      table: map.items.find((p) => !FORM_KEYS.includes(keyText(p.key))),
    });
    const before = top(old.contents);
    const after = top(doc.contents);
    copyPairComments(before.type, after.type);
    copyPairComments(before.table, after.table);
    doc.comment = old.comment;
  }
  const text = doc.toString({ nullStr: '' });
  return withFormLabels(FORM_NAME, text, formLabels(FORM_NAME, previous));
}

/**
 * The table with a number for each location: a location added since the table was read has none, and takes the next
 * after the highest, as the server numbers a campaign's, so it cannot take one that a location kept still has.
 */
function numbered(table: HitLocationTable): HitLocationTable {
  let next = Math.max(0, ...table.locations.map((l) => l.number ?? 0));
  return {
    ...table,
    locations: table.locations.map((l) => (l.number === null ? { ...l, number: ++next } : l)),
  };
}

/** The keys of a form's text beside its table: what it is, and its labels. */
const FORM_KEYS = ['type', 'labels'];
/** Any name of a YAML form, for the form label functions, which tell how a form keeps its labels by its name. */
const FORM_NAME = 'table.yaml';

/**
 * Gives {@code to} the comments of {@code from}: on its key, on its value when that is plain, and, where both values
 * are maps, on each pair of {@code to}'s value with the key of one in {@code from}'s.
 */
function copyPairComments(from: Pair | undefined, to: Pair | undefined): void {
  if (!from || !to) {
    return;
  }
  if (isNode(from.key) && isNode(to.key)) {
    to.key.commentBefore = from.key.commentBefore;
    to.key.comment = from.key.comment;
  }
  if (isScalar(from.value) && isScalar(to.value)) {
    to.value.commentBefore = from.value.commentBefore;
    to.value.comment = from.value.comment;
  } else if (isMap(from.value) && isMap(to.value)) {
    for (const pair of to.value.items) {
      copyPairComments(
        from.value.items.find((p) => keyText(p.key) === keyText(pair.key)),
        pair,
      );
    }
  }
}

/** A hit location table file read: the table (without ids) and what was left out; or, when it is none, why. */
export type HitLocationTableFile =
  { ok: true; table: HitLocationTable; ignored: string[] } | { ok: false; problems: string[] };

/**
 * Reads a hit location table file (a project's form of one too, whose labels it passes over), or the tables of a
 * campaign settings file. Of several tables, the one called {@code preferred} (ignoring case) is read, else the first;
 * the others are left out.
 */
export function hitLocationTableFromYaml(text: string, preferred = ''): HitLocationTableFile {
  const notATable = { ok: false as const, problems: ['The file must give a hit location table.'] };
  const read = readYamlMap(text, notATable.problems[0]);
  if (!read.ok) {
    return read;
  }
  const { doc, file } = read;
  const isForm =
    typeof file['type'] === 'string' &&
    file['type'].trim().toLowerCase() === HIT_LOCATIONS_TYPE.toLowerCase();
  const ignored = leftOut(read.ignored);
  const tables =
    'hit points' in file
      ? readHitPoints(doc, file['hit points'], leftOut()).tables
      : readTables(doc, [], file, ignored, isForm ? FORM_KEYS : []);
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
  return node.items
    .map((pair): [string, unknown] => [
      keyText(pair.key),
      withoutLongNames(isNode(pair.value) ? pair.value.toJS(doc) : (pair.value ?? null)),
    ])
    .filter(([name]) => name.length <= LONGEST_NAME);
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
  leaveOutUnknown(
    ignored,
    value,
    legacy ? [...HP_KEYS, ...LEGACY_TABLE_KEYS] : HP_KEYS,
    'hit points',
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
 * The tables by name at {@code path}, in the file's order; names used twice (ignoring case) or too long are left out,
 * and {@code notTables} are passed over.
 */
function readTables(
  doc: Document,
  path: string[],
  value: unknown,
  ignored: string[],
  notTables: readonly string[] = [],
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
    if (notTables.includes(key)) {
      continue;
    }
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
    leaveOutUnknown(ignored, fields, TABLE_KEYS, name);
    tables.push(readTable(doc, [...path, key], name, fields, `${name} `, ignored));
  }
  return tables;
}

/**
 * A table's hit rolls, locations and Total HP box, from {@code fields} at {@code path}; {@code owner} prefixes what is
 * left out.
 */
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
    rolls: readRolls(fields['die'], entriesAt(doc, [...path, 'die']), owner, ignored),
    locations: [],
    totalBox: null,
    rollBox: null,
  };
  table.locations = readLocations(
    fields['locations'],
    entriesAt(doc, [...path, 'locations']),
    table.rolls,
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
 * A table's hit rolls from its {@code die}: a number, its one roll's (called {@link DEFAULT_ROLL_NAME}), or the dice of
 * several, by name. Rolls without a name, with a name taken, past {@link MAX_HIT_ROLLS} or without a die are left out;
 * a table left without any is rolled on a D{@link DEFAULT_DIE}.
 */
function readRolls(
  value: unknown,
  entries: [string, unknown][] | null,
  owner: string,
  ignored: string[],
): HitRoll[] {
  if (value === undefined || value === null) {
    return onlyRoll(DEFAULT_DIE);
  }
  if (!isRecord(value)) {
    if (wholeNumberIn(value, MIN_DIE, MAX_DIE)) {
      return onlyRoll(value);
    }
    ignored.push(`${owner}die ${shown(value)}`);
    return onlyRoll(DEFAULT_DIE);
  }
  const rolls: HitRoll[] = [];
  for (const [key, die] of entries ?? Object.entries(value)) {
    const name = key.trim();
    const usable =
      name &&
      name.length <= MAX_NAME &&
      rolls.length < MAX_HIT_ROLLS &&
      !rolls.some((r) => r.name.toLowerCase() === name.toLowerCase()) &&
      wholeNumberIn(die, MIN_DIE, MAX_DIE);
    if (usable) {
      rolls.push({ name, die: die as number });
    } else {
      ignored.push(`${owner}die ${key} ${shown(die)}`);
    }
  }
  return rolls.length ? rolls : onlyRoll(DEFAULT_DIE);
}

/**
 * A location's range of each of the table's {@code rolls} from its {@code value}: a range (of the first roll), or the
 * ranges by the roll's name (a roll left out never hits it; an unknown name is named in {@code ignored}). Null when a
 * range is not one.
 */
function rangesOf(
  value: unknown,
  rolls: readonly HitRoll[],
  label: string,
  ignored: string[],
): (RollRange | null)[] | null {
  const ranges: (RollRange | null)[] = rolls.map(() => null);
  if (!isRecord(value)) {
    const range = rollRange(value);
    if (!range) {
      return null;
    }
    ranges[0] = range;
    return ranges;
  }
  for (const [key, given] of Object.entries(value)) {
    const index = rolls.findIndex((r) => r.name.toLowerCase() === key.trim().toLowerCase());
    if (index < 0) {
      ignored.push(`${label} rolls ${key}`);
      continue;
    }
    const range = rollRange(given);
    if (!range) {
      return null;
    }
    ranges[index] = range;
  }
  return ranges;
}

/**
 * Locations keyed by number, each with its name, rolls and box; a numbered location without rolls is one no roll
 * hits. A key that is not a number is a location from a file made before locations had numbers: the key is its name
 * and the value its rolls, or its rolls and box.
 */
function readLocations(
  value: unknown,
  entries: [string, unknown][] | null,
  rolls: readonly HitRoll[],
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
      name = given === undefined || given === null ? '' : textOf(given).trim();
    } else {
      // TODO: remove reading hit locations keyed by name once the files from before location numbers are converted.
      name = key.trim();
    }
    const label = number === null ? name : `location ${number}${name ? ` ${name}` : ''}`;
    let given = entry;
    let box: HitLocationBox | null = null;
    if (isRecord(entry)) {
      leaveOutUnknown(
        ignored,
        entry,
        // A location without a number takes its name from its key.
        number === null ? LOCATION_KEYS.filter((k) => k !== 'name') : LOCATION_KEYS,
        label,
      );
      given = entry['rolls'];
      if (entry['box'] !== undefined && entry['box'] !== null) {
        box = boxOf(entry['box']);
        if (!box || locations.some((l) => l.box && overlap(l.box, box!))) {
          ignored.push(`${label} box ${shown(entry['box'])}`);
          box = null;
        }
      }
    } else if (number !== null) {
      given = undefined; // a numbered location needs its name
    }
    const none = given === undefined || given === null;
    const ranges =
      none && number !== null && isRecord(entry)
        ? rolls.map(() => null)
        : rangesOf(given, rolls, label, ignored);
    const usable =
      name &&
      name.length <= MAX_NAME &&
      locations.length < MAX_LOCATIONS &&
      (number === null ||
        (number >= 1 &&
          number <= MAX_LOCATION_NUMBER &&
          !locations.some((l) => l.number === number))) &&
      !locations.some((l) => l.name.toLowerCase() === name.toLowerCase()) &&
      ranges &&
      ranges.every((range, i) => !range || fits(range, i, rolls[i].die, locations));
    if (usable) {
      locations.push({ id: null, number, name, rolls: ranges, box });
    } else {
      ignored.push(none ? label : `${label} ${shown(given)}`);
    }
  }
  return locations;
}

/** Whether a range of the roll at {@code roll} is on its die and hits none of the {@code locations}. */
function fits(
  range: RollRange,
  roll: number,
  die: number,
  locations: readonly HitLocation[],
): boolean {
  return (
    range.from >= 1 &&
    range.to <= die &&
    !locations.some((l) => {
      const other = l.rolls[roll];
      return !!other && range.from <= other.to && range.to >= other.from;
    })
  );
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
function rollRange(value: unknown): RollRange | null {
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
