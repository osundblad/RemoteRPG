import { Document, isMap, isNode, isScalar, isSeq } from 'yaml';
import { holdsNumbers, isAttributeNumber, sameAttributeValue } from './attributes';
import { gearOfKind, gearToInput } from './gear';
import { inGrid, overlap } from './hit-figure';
import { DEFAULT_TABLE_NAME } from './hit-tables';
import { attributesKeyOf, flowEntries, gearEntry, gearValues } from './sheet-yaml';
import {
  CampaignSkill,
  CampaignStat,
  CampaignState,
  DERIVED_SECTIONS,
  DerivedSection,
  DerivedValue,
  Gear,
  GearInput,
  HitLocation,
  HitLocationBox,
  HitLocationTable,
  HitPoints,
  SheetLayout,
  StatModifierStyle,
  MAX_FIELD_CHOICES,
  MAX_FIELD_KEY,
  MAX_FIELD_LABEL,
  MAX_FIELD_VALUE,
  MAX_SHEET_FIELDS,
  SheetField,
} from './models';
import { sheetLayoutFromFile, sheetLayoutToFile } from './sheet-layout-yaml';
import { groupComments, skillsWithGroups } from './skill-groups';
import { entryAsWritten, readYamlMap, WRITTEN_NUMBERS, WrittenNumber } from './yaml-map';

/** The server's limits on the campaign's states and hit points. */
const MAX_STATS = 24;
const MAX_SKILLS = 100;
const MAX_SKILL_ENTRIES = 150;
const MAX_ABBREVIATION = 8;
const MAX_STATES = 24;
const MAX_LOCATIONS = 24;
const MAX_LOCATION_NUMBER = 999;
const MAX_NAME = 40;
const MIN_DIE = 2;
const MAX_DIE = 100;
const DEFAULT_DIE = 20;
const DEFAULT_ICON = 'stunned';

/** The version of the rules files this app writes; a newer one is refused, a missing one is the first. */
export const RULES_FILE_VERSION = 1;

const KEYS = [
  'version',
  'stats',
  'stat modifier style',
  'skills',
  'attributes',
  // what files called the attributes before
  'fields',
  'track experience',
  'states',
  'hit points',
  'gear',
  'weapons',
  'derived values',
  'sheet layout',
  'sheet panel layout',
];
const MAX_GEAR = 100;
const DERIVED_KEYS = ['section', 'formula'];
/** The server takes at most this many derived values, with names of at most this many characters. */
const MAX_DERIVED = 20;
const MAX_DERIVED_NAME = 40;
const STAT_MODIFIER_STYLES: readonly StatModifierStyle[] = ['DELTA', 'STRUCK', 'CHEVRON'];
const STATE_KEYS = ['icon', 'turns', 'may act'];
const MAX_TABLES = 12;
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
 * A campaign settings file read: the stats, skills, PC/NPC states and hit points it gives the campaign (without ids), and the entries
 * left out because they could not be used; or, when it is not a settings file at all, why.
 */
export type CampaignSettingsFile =
  | {
      ok: true;
      stats: CampaignStat[];
      statModifierStyle: StatModifierStyle;
      skills: CampaignSkill[];
      trackExperience: boolean;
      states: CampaignState[];
      hitPoints: HitPoints;
      /** The library of gear, with stats by abbreviation: they get ids once the stats are saved. */
      gear: GearInput[];
      /** The library's weapons, likewise. */
      weapons: GearInput[];
      /** What every sheet shows worked out from its stats. */
      derivedValues: DerivedValue[];
      /** What each sheet can say besides its stats, such as a race. */
      fields: SheetField[];
      /** How the sheets are laid out; null for the default layout. */
      sheetLayout: SheetLayout | null;
      /** How the Sheet panel shows them; null for as the full sheet. */
      sheetPanelLayout: SheetLayout | null;
      ignored: string[];
    }
  | { ok: false; problems: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The campaign's stats, skills, PC/NPC states and hit point settings as a file, e.g.
 *
 * <pre>
 * stats:
 *   STR: Strength
 * stat modifier style: delta
 * skills:
 *   # Perception
 *   - Listen
 *   - Spot Hidden
 * track experience: true
 * states:
 *   Stunned:
 *     icon: stunned
 *     turns: true
 *     may act: false
 * hit points:
 *   track: true
 *   total hp: true
 *   hit locations: true
 *   locations reduce total: true
 *   armor: true
 *   tables:
 *     Humanoid:
 *       die: 20
 *       total hp box: 0,0,2,2
 *       locations:
 *         1:
 *           name: Right leg
 *           rolls: 1-3
 *           box: 2,6,2,2.5
 *         7:
 *           name: Head
 *           rolls: 19-20
 *     Four-legged animal:
 *       die: 10
 *       locations:
 *         1: { name: Hind legs, rolls: 1-4 }
 * gear:
 *   Chain byrnie: { ap: { 3: 5, 4: 5, 5: 4 } }
 *   Dragonskin: { ap: 6, stats: { CHA: -4 } }
 * weapons:
 *   Broadsword: { damage: 1D8+1, durability: 12 }
 * derived values:
 *   Damage bonus:
 *     section: weapons
 *     formula: "$STR + $SIZ > 24 ? '+1D4' : ''"
 * sheet layout:
 *   - row:
 *       - stats: { columns: 2 }
 *       - Perception: { width: 240px }
 *   - weapons
 * </pre>
 *
 * The file starts with its {@code version} (missing in the first files; a newer one is refused). The hit location
 * tables are keyed by name, which sheet files use too; the first is the one of sheets without a
 * table of their own. A file from before there could be several tables gives the die, total hp box and locations of
 * a single one among the hit points; that table is called Humanoid. Hit locations are keyed by their number, unique in
 * the table, which sheet files use too and which stays when a location is renamed or moved. A location placed in the
 * figure of a body has its box (x, y, width and height in grid cells, in halves), and so may Total HP.
 * Stats are keyed by abbreviation, as in sheet files. Stat modifier style is how sheets show a stat temporarily
 * lowered or raised: chevron (the default, left out), delta or struck. A group of skills is a comment above its first skill. Track
 * experience tells whether PCs/NPCs collect experience in their skills. Stats, states and hit locations are in the campaign's order; a
 * location hit by a single roll has just that number as its rolls. Armor (armor points; left out when off) needs hit
 * points. Gear and weapons are written as in sheet files, without on. The sheet layout (see {@link sheetLayoutToFile})
 * is left out when the campaign uses the default one, and so is the panel's when it is as the full sheet.
 */
export function campaignSettingsToYaml(
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  states: readonly CampaignState[],
  hitPoints: HitPoints,
  trackExperience = false,
  statModifierStyle: StatModifierStyle = 'CHEVRON',
  gear: readonly Gear[] = [],
  derivedValues: readonly DerivedValue[] = [],
  sheetLayout: SheetLayout | null = null,
  sheetPanelLayout: SheetLayout | null = null,
  fields: readonly SheetField[] = [],
): string {
  const file = {
    version: RULES_FILE_VERSION,
    stats: stats.length ? Object.fromEntries(stats.map((s) => [s.abbreviation, s.name])) : null,
    ...(statModifierStyle !== 'CHEVRON'
      ? { 'stat modifier style': statModifierStyle.toLowerCase() }
      : {}),
    skills: skills.length ? skills.filter((s) => !s.group).map((s) => s.name) : null,
    // Each attribute by key: its label, type and choices, when it has them.
    ...(fields.length
      ? {
          attributes: new Map(
            fields.map((f) => {
              const entry = {
                ...(f.label?.trim() ? { label: f.label.trim() } : {}),
                ...(holdsNumbers(f) ? { type: 'number' } : {}),
                ...(f.choices?.length
                  ? {
                      choices: f.choices.map((c) =>
                        holdsNumbers(f) && isAttributeNumber(c) ? new WrittenNumber(c) : c,
                      ),
                    }
                  : {}),
              };
              return [f.key, Object.keys(entry).length ? entry : null];
            }),
          ),
        }
      : {}),
    ...(trackExperience ? { 'track experience': true } : {}),
    states: states.length
      ? Object.fromEntries(
          states.map((s) => [s.name, { icon: s.icon, turns: s.hasDuration, 'may act': s.mayAct }]),
        )
      : null,
    'hit points': {
      track: hitPoints.enabled,
      'total hp': hitPoints.totalHpUsed,
      'hit locations': hitPoints.hitLocationsUsed,
      'locations reduce total': hitPoints.locationsReduceTotal,
      ...(hitPoints.armorEnabled ? { armor: true } : {}),
      // Written only when off, as rolling in the Dice log is the default.
      ...(hitPoints.hitRollsInLog === false ? { 'rolls in dice log': false } : {}),
      tables: hitPoints.tables.length
        ? new Map(hitPoints.tables.map((t) => [t.name, tableEntry(t)]))
        : null,
    },
  };
  Object.assign(file, gearSections(gear, stats));
  if (derivedValues.length) {
    (file as Record<string, unknown>)['derived values'] = new Map(
      derivedValues.map((d) => [d.name, { section: d.section, formula: d.formula }]),
    );
  }
  if (sheetLayout?.children.length) {
    (file as Record<string, unknown>)['sheet layout'] = sheetLayoutToFile(sheetLayout);
  }
  if (sheetPanelLayout?.children.length) {
    (file as Record<string, unknown>)['sheet panel layout'] = sheetLayoutToFile(sheetPanelLayout);
  }
  const doc = new Document(file, { customTags: (tags) => [...tags, WRITTEN_NUMBERS] });
  groupComments(doc.get('skills', true), skills);
  flowEntries(doc, 'gear');
  flowEntries(doc, 'weapons');
  return doc.toString({ nullStr: '' });
}

/** The {@code gear} and {@code weapons} of a file, by name, with stats by abbreviation; a list without pieces is left out. */
function gearSections(
  gear: readonly Gear[],
  stats: readonly CampaignStat[],
): Record<string, Map<string, Record<string, unknown>>> {
  const sections: Record<string, Map<string, Record<string, unknown>>> = {};
  for (const [what, list] of [
    ['gear', gearOfKind(gear, false)],
    ['weapons', gearOfKind(gear, true)],
  ] as const) {
    if (list.length) {
      sections[what] = new Map(list.map((g) => gearEntry(gearToInput(g, stats, false))));
    }
  }
  return sections;
}

/**
 * A library of gear and weapons as a file: {@code gear} and {@code weapons} by name, one line each, as a campaign
 * settings file has them. Uploading it to a library replaces the pieces of the same names.
 */
export function gearLibraryToYaml(gear: readonly Gear[], stats: readonly CampaignStat[]): string {
  const doc = new Document(gearSections(gear, stats));
  flowEntries(doc, 'gear');
  flowEntries(doc, 'weapons');
  return doc.toString({ nullStr: '' });
}

/** A table as in the tables of a settings file: its die, Total HP and roll button boxes and locations. */
function tableEntry(table: HitLocationTable): Record<string, unknown> {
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
 * The library's gear (or {@code weapons}); names used twice (ignoring case, among the gear and weapons both, in
 * {@code names}) or longer than the server takes, and pieces beyond the server's limit, are left out.
 */
function readGear(
  value: unknown,
  ignored: string[],
  names: Set<string>,
  weapons = false,
): GearInput[] {
  const result: GearInput[] = [];
  for (const g of gearValues(value, ignored, weapons)) {
    const name = g.name.toLowerCase();
    if (g.name.length > MAX_NAME || names.has(name) || names.size >= MAX_GEAR) {
      ignored.push(`gear ${g.name}`);
      continue;
    }
    names.add(name);
    const { on, ...rest } = g;
    if (on !== undefined) {
      ignored.push(`${g.name} on`);
    }
    result.push(rest);
  }
  return result;
}

/**
 * Reads a campaign settings file. It replaces the campaign's settings, so what it leaves out is empty: no stats, no states, hit
 * points not tracked, no Total HP and no hit locations, and experience not tracked. Entries that cannot be used (unknown keys and icons, values of
 * the wrong kind, names used twice, rolls off the die or shared with an earlier location) are left out; only a file
 * that is not YAML, or not a list of entries, is refused.
 */
export function campaignSettingsFromYaml(
  text: string,
  icons: readonly string[],
): CampaignSettingsFile {
  const read = readYamlMap(text, 'The file must list stats, states and hit points.');
  if (!read.ok) {
    return read;
  }
  const { doc, file } = read;
  const version = file['version'];
  if (version !== undefined && !(typeof version === 'number' && version <= RULES_FILE_VERSION)) {
    return {
      ok: false,
      problems: [
        `It was made by a newer version of RemoteRPG (rules file version ${String(version)}).`,
      ],
    };
  }
  const ignored: string[] = Object.keys(file).filter((k) => !KEYS.includes(k));
  const attributesKey = attributesKeyOf(file, ignored);
  const gearNames = new Set<string>();
  const skills = readSkills(doc, text, ignored);
  const stats = readStats(file['stats'], ignored);
  const names = {
    groups: skills.filter((s) => s.group).map((s) => s.name),
    stats: stats.map((s) => s.abbreviation),
  };
  return {
    ok: true,
    stats,
    statModifierStyle: readStatModifierStyle(file['stat modifier style'], ignored),
    skills,
    trackExperience: readTrackExperience(file['track experience'], ignored),
    states: readStates(file['states'], icons, ignored),
    hitPoints: readHitPoints(doc, file['hit points'], ignored),
    gear: readGear(file['gear'], ignored, gearNames),
    weapons: readGear(file['weapons'], ignored, gearNames, true),
    derivedValues: readDerivedValues(file['derived values'], ignored),
    fields: readAttributes(entryAsWritten(doc, attributesKey), attributesKey, ignored),
    sheetLayout: sheetLayoutFromFile(file['sheet layout'], names, ignored),
    sheetPanelLayout: sheetLayoutFromFile(file['sheet panel layout'], names, ignored),
    ignored,
  };
}

/**
 * Name: { section, formula }; a missing section is stats. Values without a formula, with an unknown section, with a
 * name used twice (ignoring case) or too long, and those beyond the server's limit, are left out. The server checks
 * the formulas.
 */
function readDerivedValues(value: unknown, ignored: string[]): DerivedValue[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('derived values');
    return [];
  }
  const names = new Set<string>();
  const result: DerivedValue[] = [];
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (!name || name.length > MAX_DERIVED_NAME || names.has(name.toLowerCase())) {
      ignored.push(`derived value ${key}`);
      continue;
    }
    if (!isRecord(entry)) {
      ignored.push(`derived value ${name} ${shown(entry)}`);
      continue;
    }
    ignored.push(
      ...Object.keys(entry)
        .filter((k) => !DERIVED_KEYS.includes(k))
        .map((k) => `derived value ${name} ${k}`),
    );
    const section = entry['section'] ?? 'stats';
    const formula = entry['formula'];
    if (typeof section !== 'string' || !DERIVED_SECTIONS.includes(section as DerivedSection)) {
      ignored.push(`derived value ${name} section ${shown(section)}`);
      continue;
    }
    if ((typeof formula !== 'string' && typeof formula !== 'number') || !String(formula).trim()) {
      ignored.push(`derived value ${name} formula ${shown(formula)}`);
      continue;
    }
    if (result.length >= MAX_DERIVED) {
      ignored.push(`derived value ${name}`);
      continue;
    }
    names.add(name.toLowerCase());
    result.push({ name, section: section as DerivedSection, formula: String(formula).trim() });
  }
  return result;
}

/**
 * The campaign's attributes, as written (see {@link entryAsWritten}) under {@code what}: Key: { label, type, choices },
 * or just the key; the type is text (when missing) or number. A key that is not a variable name, too long or used twice
 * (ignoring case), attributes beyond the server's limit, an unknown type, and choices that are too long, repeated or
 * not numbers when the type is, are left out. The server checks that no stat has the key.
 */
function readAttributes(value: unknown, what: string, ignored: string[]): SheetField[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push(what);
    return [];
  }
  const keys = new Set<string>();
  const result: SheetField[] = [];
  for (const [name, entry] of Object.entries(value)) {
    const key = name.trim();
    if (
      !/^\p{L}[\p{L}\p{Nd}_]*$/u.test(key) ||
      key.length > MAX_FIELD_KEY ||
      keys.has(key.toLowerCase()) ||
      result.length >= MAX_SHEET_FIELDS
    ) {
      ignored.push(`attribute ${name}`);
      continue;
    }
    if (entry !== null && entry !== undefined && !isRecord(entry)) {
      ignored.push(`attribute ${key} ${shown(entry)}`);
      continue;
    }
    const field: SheetField = { key, choices: [] };
    if (isRecord(entry)) {
      ignored.push(
        ...Object.keys(entry)
          .filter((k) => k !== 'label' && k !== 'type' && k !== 'choices')
          .map((k) => `attribute ${key} ${k}`),
      );
      const label = entry['label'];
      if (typeof label === 'string' && label.trim() && label.trim().length <= MAX_FIELD_LABEL) {
        field.label = label.trim();
      } else if (label !== undefined && label !== null) {
        ignored.push(`attribute ${key} label ${shown(label)}`);
      }
      const type = entry['type'];
      if (type === 'number') {
        field.type = 'NUMBER';
      } else if (type !== undefined && type !== null && type !== 'text') {
        ignored.push(`attribute ${key} type ${shown(type)}`);
      }
      const choices = entry['choices'];
      if (Array.isArray(choices)) {
        for (const choice of choices) {
          const text = typeof choice === 'string' ? choice.trim() : '';
          if (
            !text ||
            text.length > MAX_FIELD_VALUE ||
            (holdsNumbers(field) && !isAttributeNumber(text)) ||
            field.choices!.some((c) => sameAttributeValue(field, c, text)) ||
            field.choices!.length >= MAX_FIELD_CHOICES
          ) {
            ignored.push(`attribute ${key} choice ${shown(choice)}`);
            continue;
          }
          field.choices!.push(text);
        }
      } else if (choices !== undefined && choices !== null) {
        ignored.push(`attribute ${key} choices`);
      }
    }
    keys.add(key.toLowerCase());
    result.push(field);
  }
  return result;
}

function readTrackExperience(value: unknown, ignored: string[]): boolean {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`track experience ${shown(value)}`);
  }
  return false;
}

/** delta, struck or chevron, ignoring case; CHEVRON when missing or anything else. */
function readStatModifierStyle(value: unknown, ignored: string[]): StatModifierStyle {
  const style = typeof value === 'string' ? value.trim().toUpperCase() : '';
  const known = STAT_MODIFIER_STYLES.find((s) => s === style);
  if (known) {
    return known;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`stat modifier style ${shown(value)}`);
  }
  return 'CHEVRON';
}

/** Abbreviation: name; both needed, and neither used twice (ignoring case). */
function readStats(value: unknown, ignored: string[]): CampaignStat[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('stats');
    return [];
  }
  const stats: CampaignStat[] = [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  for (const [key, given] of Object.entries(value)) {
    const abbreviation = key.trim();
    const name = typeof given === 'string' ? given.trim() : '';
    const usable =
      abbreviation &&
      abbreviation.length <= MAX_ABBREVIATION &&
      name &&
      name.length <= MAX_NAME &&
      stats.length < MAX_STATS &&
      !stats.some((s) => same(s.abbreviation, abbreviation) || same(s.name, name));
    if (usable) {
      stats.push({ id: null, name, abbreviation });
    } else {
      ignored.push(
        given === null || given === undefined ? `stat ${key}` : `stat ${key} ${shown(given)}`,
      );
    }
  }
  return stats;
}

/** Skill names, none used twice (ignoring case), with the groups the comments among them name. */
function readSkills(doc: Document, text: string, ignored: string[]): CampaignSkill[] {
  const node = doc.get('skills', true);
  if (node === undefined || node === null || (isScalar(node) && node.value === null)) {
    return [];
  }
  if (!isSeq(node)) {
    ignored.push('skills');
    return [];
  }
  const skills: CampaignSkill[] = [];
  const names = new Set<string>();
  for (const entry of skillsWithGroups(doc, text)) {
    const value = entry.name;
    const name = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
    const usable =
      name &&
      name.length <= MAX_NAME &&
      skills.length < MAX_SKILL_ENTRIES &&
      (entry.group || (names.size < MAX_SKILLS && !names.has(name.toLowerCase())));
    if (usable) {
      skills.push({ id: null, name, group: entry.group });
      if (!entry.group) {
        names.add(name.toLowerCase());
      }
    } else {
      ignored.push(`${entry.group ? 'skill group' : 'skill'} ${shown(value)}`);
    }
  }
  return skills;
}

function readStates(value: unknown, icons: readonly string[], ignored: string[]): CampaignState[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push('states');
    return [];
  }
  const states: CampaignState[] = [];
  const names = new Set<string>();
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (
      !name ||
      name.length > MAX_NAME ||
      names.has(name.toLowerCase()) ||
      states.length >= MAX_STATES
    ) {
      ignored.push(`state ${key}`);
      continue;
    }
    const fields = entry === null ? {} : entry;
    if (!isRecord(fields)) {
      ignored.push(`state ${name}`);
      continue;
    }
    ignored.push(
      ...Object.keys(fields)
        .filter((k) => !STATE_KEYS.includes(k))
        .map((k) => `${name} ${k}`),
    );
    names.add(name.toLowerCase());
    let icon = DEFAULT_ICON;
    if (fields['icon'] !== undefined && fields['icon'] !== null) {
      const given = String(fields['icon']).trim().toLowerCase();
      if (icons.includes(given)) {
        icon = given;
      } else {
        ignored.push(`${name} icon ${given}`);
      }
    }
    states.push({
      id: null,
      name,
      icon,
      hasDuration: flag(fields, 'turns', true, name, ignored),
      mayAct: flag(fields, 'may act', true, name, ignored),
    });
  }
  return states;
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

function readHitPoints(doc: Document, value: unknown, ignored: string[]): HitPoints {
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
    ...Object.keys(value)
      .filter((k) => !HP_KEYS.includes(k) && !(legacy && LEGACY_TABLE_KEYS.includes(k)))
      .map((k) => `hit points ${k}`),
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
    ignored.push(
      ...Object.keys(fields)
        .filter((k) => !TABLE_KEYS.includes(k))
        .map((k) => `${name} ${k}`),
    );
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
  if (typeof die === 'number' && Number.isInteger(die) && die >= MIN_DIE && die <= MAX_DIE) {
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
        ...Object.keys(entry)
          .filter((k) => !LOCATION_KEYS.includes(k) || (number === null && k === 'name'))
          .map((k) => `${label} ${k}`),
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

/** A yes/no entry: its value, or {@code fallback} when it is missing or not true or false. */
function flag(
  fields: Record<string, unknown>,
  key: string,
  fallback: boolean,
  owner: string,
  ignored: string[],
): boolean {
  const value = fields[key];
  if (typeof value === 'boolean') {
    return value;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`${owner} ${key} ${shown(value)}`);
  }
  return fallback;
}

function shown(value: unknown): string {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * The read settings with the ids of the campaign's stats of the same abbreviation, skills, groups and states of the
 * same names (ignoring case) and hit locations of the same numbers, so sheets keep their values and HP, and PCs and
 * NPCs their states, in those that stay; a renamed hit location stays.
 */
export function matchedToCampaign(
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  states: readonly CampaignState[],
  hitPoints: HitPoints,
  current: {
    stats: readonly CampaignStat[];
    skills: readonly CampaignSkill[];
    states: readonly CampaignState[];
    hitPoints: HitPoints;
  },
): {
  stats: CampaignStat[];
  skills: CampaignSkill[];
  states: CampaignState[];
  hitPoints: HitPoints;
} {
  const taken = new Set<string>();
  const skillId = (skill: CampaignSkill) => {
    const id =
      current.skills.find(
        (c) =>
          c.id &&
          !taken.has(c.id) &&
          c.group === skill.group &&
          c.name.trim().toLowerCase() === skill.name.toLowerCase(),
      )?.id ?? null;
    if (id) {
      taken.add(id);
    }
    return id;
  };
  const idOf = (list: readonly { id: string | null; name: string }[], name: string) =>
    list.find((x) => x.name.trim().toLowerCase() === name.toLowerCase())?.id ?? null;
  return {
    stats: stats.map((s) => ({
      ...s,
      id:
        current.stats.find(
          (c) => c.abbreviation.trim().toLowerCase() === s.abbreviation.toLowerCase(),
        )?.id ?? null,
    })),
    skills: skills.map((s) => ({ ...s, id: skillId(s) })),
    states: states.map((s) => ({ ...s, id: idOf(current.states, s.name) })),
    hitPoints: {
      ...hitPoints,
      tables: hitPoints.tables.map((t) => {
        // A single table is the campaign's single table, also when renamed (or read from a file from before tables).
        const same =
          current.hitPoints.tables.find(
            (c) => c.name.trim().toLowerCase() === t.name.toLowerCase(),
          ) ??
          (hitPoints.tables.length === 1 && current.hitPoints.tables.length === 1
            ? current.hitPoints.tables[0]
            : undefined);
        const locations = same?.locations ?? [];
        return {
          ...t,
          id: same?.id ?? null,
          locations: t.locations.map((l) => ({
            ...l,
            id:
              l.number === null
                ? // TODO: remove matching by name with reading hit locations keyed by name.
                  idOf(locations, l.name)
                : (locations.find((c) => c.number === l.number)?.id ?? null),
          })),
        };
      }),
    },
  };
}
