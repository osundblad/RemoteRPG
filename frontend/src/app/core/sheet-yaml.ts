import { Document, isMap, isPair } from 'yaml';
import { attributeValue, holdsNumbers, isAttributeNumber } from './attributes';
import {
  gearOfKind,
  gearToInput,
  MAX_DAMAGE,
  MAX_DURABILITY,
  MAX_GEAR_CHANGE,
  MAX_WEAPON_SKILL,
} from './gear';
import { tableNamed, tableOf } from './hit-tables';
import {
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  GearInput,
  HitLocationTable,
  HitPoints,
  MAX_FIELD_VALUE,
  SheetField,
  SheetInput,
  TokenType,
} from './models';
import { groupComments } from './skill-groups';
import { entryAsWritten, readYamlMap, WRITTEN_NUMBERS, WrittenNumber } from './yaml-map';

/** The highest stat, skill or max HP value a sheet may have. */
export const MAX_SHEET_VALUE = 999;
/** Experience in a skill goes from 0 up, as far as the server can count. */
export const MAX_EXPERIENCE = 2_147_483_647;

/**
 * A sheet file read: the type and name it gives the character (if any), the sheet, and the entries left out because
 * they could not be used; or, when it is not a sheet file at all, why.
 */
export type SheetFile =
  | { ok: true; type: TokenType | null; name: string | null; sheet: SheetInput; ignored: string[] }
  | { ok: false; problems: string[] };

/** {@code fields} is what files called the attributes before. */
const KEYS = [
  'type',
  'name',
  'description',
  'attributes',
  'fields',
  'stats',
  'skills',
  'hp',
  'gear',
  'weapons',
];
const HP_KEYS = ['table', 'total', 'locations', 'ap'];
const SKILL_KEYS = ['value', 'experience', 'held'];
const LOCATION_KEYS = ['name', 'hp', 'ap'];
const GEAR_KEYS = ['on', 'ap', 'locations', 'stats', 'skills'];
const WEAPON_KEYS = [...GEAR_KEYS, 'damage', 'skill', 'durability'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The sheet file of a character, e.g.
 *
 * <pre>
 * type: NPC
 * name: Orc
 * description: Guards the **gate**
 * attributes:
 *   hand: left
 *   sight: +2
 * stats:
 *   STR: 13
 * skills:
 *   # Combat
 *   Broadsword: 75
 *   Shield: { value: 40, experience: 2, held: 1 }
 *   Dodge:
 * hp:
 *   table: Humanoid
 *   total: 15
 *   locations:
 *     7:
 *       name: Head
 *       hp: 5
 *       ap: 2
 * gear:
 *   Chain byrnie: { ap: { 3: 5, 4: 5, 5: 4 } }
 *   Dragonskin: { on: false, ap: 6, stats: { CHA: -4 } }
 *   Helmet: { ap: { all: 1, 7: 3 } }
 * weapons:
 *   Broadsword: { damage: 1D8+1, skill: Sword, durability: 12 }
 *   Dagger: { on: false, damage: 1D4, durability: 8, stats: { DEX: 1 } }
 * </pre>
 *
 * Stats are keyed by abbreviation and hit locations by number, in the order of the sheet's hit location table; the
 * location's name is only there to make the file readable and is not read back. The table is named only when it is
 * not the campaign's first, which a file without one gets. Only max HP is written. With armor, each hit location the
 * campaign uses has its base armor points, or Total HP has them ({@code hp.ap}) when it uses none. Gear is on unless
 * it says {@code on: false}; its armor points are at every location (or Total HP), or by hit location number with
 * {@code all} for every location. Weapons are gear with damage, the skill they are used with (by the name of one of
 * the sheet's skills) and a max durability; what is left of it is kept on
 * the sheet, like current HP, and not written. Every campaign stat and skill, and
 * Total HP and the hit locations the campaign uses, are listed, those without a value left empty (read back as not
 * set), so the file is also a template to fill in. The campaign's skills come first, in its order with its groups as
 * comments, then the sheet's other skills. A skill with experience has its value and experience, and the experience
 * the GM holds back (only in the GM's sheets). The description (Markdown) is the one the character's tokens share.
 * The campaign's attributes are listed likewise, by key, a number as it is written (+2).
 */
export function sheetToYaml(
  type: TokenType,
  name: string,
  sheet: CharacterSheet,
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  hitPoints: HitPoints,
  fields: readonly SheetField[] = [],
): string {
  const statValues = new Map(sheet.stats.map((s) => [s.statId, s.value]));
  const locationMax = new Map(sheet.locations.map((l) => [l.locationId, l.max]));
  const file: Record<string, unknown> = { type, name, description: sheet.description || null };
  if (fields.length) {
    // Every attribute of the campaign, empty when the sheet has no value, as the stats are: the file is a template too.
    file['attributes'] = new Map(
      fields.map((f) => {
        const value = sheet.fields?.[f.key] ?? null;
        return [
          f.key,
          value && holdsNumbers(f) && isAttributeNumber(value) ? new WrittenNumber(value) : value,
        ];
      }),
    );
  }
  file['stats'] = orEmpty(
    stats.map((s) => [s.abbreviation, (s.id && statValues.get(s.id)) ?? null]),
  );
  const key = (skillName: string) => skillName.trim().toLowerCase();
  const written = (s: CharacterSheet['skills'][number]) =>
    s.experience || s.heldExperience
      ? {
          value: s.value,
          ...(s.experience ? { experience: s.experience } : {}),
          ...(s.heldExperience ? { held: s.heldExperience } : {}),
        }
      : s.value;
  const skillValues = new Map(sheet.skills.map((s) => [key(s.name), written(s)]));
  const listed = skills.filter((s) => !s.group);
  const listedKeys = new Set(listed.map((s) => key(s.name)));
  const skillEntries: [string, unknown][] = [
    ...listed.map((s): [string, unknown] => [s.name, skillValues.get(key(s.name)) ?? null]),
    ...sheet.skills
      .filter((s) => !listedKeys.has(key(s.name)))
      .map((s): [string, unknown] => [s.name, written(s)]),
  ];
  // A Map keeps the order; an object would put number-like names first.
  file['skills'] = skillEntries.length ? new Map(skillEntries) : null;
  const hp: Record<string, unknown> = {};
  const table = tableOf(hitPoints, sheet);
  if (table && table !== hitPoints.tables[0]) {
    hp['table'] = table.name;
  }
  if (sheet.total || (hitPoints.enabled && hitPoints.totalHpUsed)) {
    hp['total'] = sheet.total?.max ?? null;
  }
  const armor = !!hitPoints.armorEnabled;
  if (sheet.totalAp || (armor && !hitPoints.hitLocationsUsed)) {
    hp['ap'] = sheet.totalAp || null;
  }
  const allLocations = hitPoints.enabled && hitPoints.hitLocationsUsed;
  const locations = (table?.locations ?? []).filter(
    (l) => allLocations || (l.id && locationMax.has(l.id)),
  );
  const locationAp = new Map(sheet.locations.map((l) => [l.locationId, l.ap ?? 0]));
  if (locations.length) {
    // A Map keeps the table's order; an object would put its number keys in numeric order.
    hp['locations'] = new Map(
      locations.map((l, i) => {
        const ap = (l.id && locationAp.get(l.id)) || null;
        return [
          l.number ?? i + 1,
          {
            name: l.name,
            hp: (l.id && locationMax.get(l.id)) ?? null,
            ...(armor || ap ? { ap } : {}),
          },
        ];
      }),
    );
  }
  file['hp'] = Object.keys(hp).length ? hp : null;
  for (const [what, list] of [
    ['gear', gearOfKind(sheet.gear, false)],
    ['weapons', gearOfKind(sheet.gear, true)],
  ] as const) {
    if (list.length) {
      file[what] = new Map(list.map((g) => gearEntry(gearToInput(g, stats, true))));
    }
  }
  const doc = new Document(file, { customTags: (tags) => [...tags, WRITTEN_NUMBERS] });
  flowEntries(doc, 'gear');
  flowEntries(doc, 'weapons');
  const skillsNode = doc.get('skills', true);
  if (isMap(skillsNode)) {
    for (const pair of skillsNode.items) {
      if (isPair(pair) && isMap(pair.value)) {
        pair.value.flow = true;
      }
    }
  }
  groupComments(skillsNode, skills);
  return doc.toString({ nullStr: '' });
}

/**
 * A piece of gear or a weapon as a file writes it, by name: {@code on: false} only when off, armor points as by
 * {@link armorEntry}, then its changes, damage and max durability.
 */
export function gearEntry(input: GearInput): [string, Record<string, unknown>] {
  const { name, on, ap, locationAp, ...rest } = input;
  return [name, { ...(on === false ? { on } : {}), ...armorEntry(ap, locationAp), ...rest }];
}

/** Writes the entries of the map at {@code key} on one line each, e.g. {@code Helmet: { ap: 1 }}. */
export function flowEntries(doc: Document, key: string): void {
  const node = doc.get(key, true);
  if (isMap(node)) {
    for (const pair of node.items) {
      if (isPair(pair) && isMap(pair.value)) {
        pair.value.flow = true;
      }
    }
  }
}

/** Gear's armor points as a file writes them: {@code ap: 2} at every location, or by location number with all. */
export function armorEntry(
  ap: number | null | undefined,
  locationAp: Record<number, number> | null | undefined,
): { ap?: unknown } {
  const byLocation = Object.entries(locationAp ?? {}).map(([n, v]): [number, number] => [
    Number(n),
    v,
  ]);
  if (!byLocation.length) {
    return ap ? { ap } : {};
  }
  return {
    ap: new Map<string | number, number>([...(ap ? [['all', ap] as const] : []), ...byLocation]),
  };
}

/** The entries as a map, or null (written as nothing) instead of an empty map, which YAML writes as {}. */
function orEmpty(entries: [string, unknown][]): Record<string, unknown> | null {
  return entries.length ? Object.fromEntries(entries) : null;
}

/**
 * Reads a sheet file, leaving out what cannot be used (unknown entries, a type other than PC or NPC, values that are
 * not whole numbers from 0 to 999); only a file that is not YAML, or not a list of entries, is refused. Names are
 * matched to the campaign's by {@link withoutUnknownNames} and by the server.
 */
export function sheetFromYaml(text: string): SheetFile {
  const read = readYamlMap(text, 'The file must list type, name, stats, skills and hp.');
  if (!read.ok) {
    return read;
  }
  const file = read.file;
  const ignored: string[] = Object.keys(file).filter((k) => !KEYS.includes(k));
  let type: TokenType | null = null;
  if (file['type'] !== undefined && file['type'] !== null) {
    const value = String(file['type']).trim().toUpperCase();
    if (value === 'PC' || value === 'NPC') {
      type = value;
    } else {
      ignored.push(`type ${value}`);
    }
  }
  let name: string | null = null;
  if (file['name'] !== undefined && file['name'] !== null) {
    name = String(file['name']).trim() || null;
  }
  // Left empty, it takes the description away; a file without it keeps the one there is.
  let description: string | null = null;
  if ('description' in file) {
    const value = file['description'];
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
      description = String(value ?? '').trim();
    } else {
      ignored.push('description');
    }
  }

  const values = (what: string, value: unknown): Record<string, number> => {
    if (value === undefined || value === null) {
      return {};
    }
    if (!isRecord(value)) {
      ignored.push(what);
      return {};
    }
    const result: Record<string, number> = {};
    for (const [key, v] of Object.entries(value)) {
      if (v === null) {
        continue; // left empty: not set
      }
      if (isSheetValue(v)) {
        result[key] = v;
      } else {
        ignored.push(`${key} ${shown(v)}`);
      }
    }
    return result;
  };

  const stats = values('stats', file['stats']);
  let fieldValues: Record<string, string> | null = null;
  const attributesKey = attributesKeyOf(file, ignored);
  // As written: YAML reads +2 as the number 2.
  const attributes = entryAsWritten(read.doc, attributesKey);
  if (attributes !== undefined && attributes !== null) {
    if (!isRecord(attributes)) {
      ignored.push(attributesKey);
    } else {
      fieldValues = {};
      for (const [key, value] of Object.entries(attributes)) {
        if (value === null || value === undefined) {
          continue;
        }
        if (typeof value === 'string' && value.trim()) {
          fieldValues[key] = value.trim();
        } else {
          ignored.push(`${key} ${shown(value)}`);
        }
      }
    }
  }
  const { skills, experience, held } = skillValues(file['skills'], ignored);
  let table: string | null = null;
  let total: number | null = null;
  let totalAp: number | null = null;
  let locations: Record<string, number> = {};
  let locationAp: Record<string, number> = {};
  const hp = file['hp'];
  if (hp !== undefined && hp !== null) {
    if (!isRecord(hp)) {
      ignored.push('hp');
    } else {
      ignored.push(
        ...Object.keys(hp)
          .filter((k) => !HP_KEYS.includes(k))
          .map((k) => `hp ${k}`),
      );
      const tableName = hp['table'];
      if (typeof tableName === 'string' && tableName.trim()) {
        table = tableName.trim();
      } else if (tableName !== undefined && tableName !== null) {
        ignored.push(`table ${shown(tableName)}`);
      }
      const t = hp['total'];
      if (isSheetValue(t)) {
        total = t;
      } else if (t !== undefined && t !== null) {
        ignored.push(`total ${shown(t)}`);
      }
      const ap = hp['ap'];
      if (isSheetValue(ap)) {
        totalAp = ap;
      } else if (ap !== undefined && ap !== null) {
        ignored.push(`ap ${shown(ap)}`);
      }
      ({ hp: locations, ap: locationAp } = locationValues(hp['locations'], ignored));
    }
  }
  return {
    ok: true,
    type,
    name,
    sheet: {
      stats,
      skills,
      hp: {
        total,
        locations,
        ...(totalAp !== null ? { ap: totalAp } : {}),
        ...(Object.keys(locationAp).length ? { locationAp } : {}),
        ...(table !== null ? { table } : {}),
      },
      ...(Object.keys(experience).length ? { experience } : {}),
      ...(Object.keys(held).length ? { heldExperience: held } : {}),
      ...('gear' in file ? { gear: gearValues(file['gear'], ignored) } : {}),
      ...('weapons' in file ? { weapons: gearValues(file['weapons'], ignored, true) } : {}),
      ...(description !== null ? { description } : {}),
      ...(fieldValues !== null ? { fields: fieldValues } : {}),
    },
    ignored,
  };
}

/**
 * The key a sheet or settings file has its attributes under: {@code attributes}, or {@code fields} as older files call
 * them; of both, the older is left out.
 */
export function attributesKeyOf(
  file: Record<string, unknown>,
  ignored: string[],
): 'attributes' | 'fields' {
  if (!('attributes' in file)) {
    return 'fields';
  }
  if ('fields' in file) {
    ignored.push('fields');
  }
  return 'attributes';
}

export type GearFile =
  { ok: true; gear: GearInput[]; weapons: GearInput[] } | { ok: false; problems: string[] };

/**
 * Reads the gear and weapons in a file: the {@code gear} and {@code weapons} of a sheet or campaign settings file, or
 * a file of nothing but gear (or with {@code bare} 'weapons', weapons) by name. What cannot be used is left out as by
 * {@link gearValues}, and the rest of a sheet or settings file ignored.
 */
export function gearFromYaml(
  text: string,
  ignored: string[],
  bare: 'gear' | 'weapons' = 'gear',
): GearFile {
  const read = readYamlMap(text, 'The file must list gear by name.');
  if (!read.ok) {
    return read;
  }
  const file = read.file;
  const listed = 'gear' in file || 'weapons' in file;
  const gear = gearValues(listed ? file['gear'] : bare === 'gear' ? file : undefined, ignored);
  const weapons = gearValues(
    listed ? file['weapons'] : bare === 'weapons' ? file : undefined,
    ignored,
    true,
  );
  return gear.length || weapons.length
    ? { ok: true, gear, weapons }
    : { ok: false, problems: ['The file has no gear.'] };
}

/**
 * Gear by name, from {@code Dragonskin: { on: false, ap: { all: 1, 3: 6 }, stats: { CHA: -4 } }} ({@code ap: 1}
 * alone: at every location), leaving out what cannot be used: changes that are not whole numbers from -999 to 999,
 * and location numbers that are not whole numbers from 1 up. A name without anything is gear that does nothing.
 * {@code weapons} also have {@code damage} (at most 40 characters), the {@code skill} they are used with (a name of
 * at most 40 characters) and {@code durability} (a whole number from 0 to 999).
 */
export function gearValues(value: unknown, ignored: string[], weapons = false): GearInput[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    ignored.push(weapons ? 'weapons' : 'gear');
    return [];
  }
  const keys = weapons ? WEAPON_KEYS : GEAR_KEYS;
  const result: GearInput[] = [];
  for (const [name, entry] of Object.entries(value)) {
    if (!name.trim()) {
      continue;
    }
    if (entry !== null && !isRecord(entry)) {
      ignored.push(`${name} ${shown(entry)}`);
      continue;
    }
    const e = entry ?? {};
    ignored.push(
      ...Object.keys(e)
        .filter((k) => !keys.includes(k))
        .map((k) => `${name} ${k}`),
    );
    const gear: GearInput = { name: name.trim() };
    if (weapons) {
      const damage = e['damage'];
      if ((typeof damage === 'string' || typeof damage === 'number') && String(damage).trim()) {
        if (String(damage).trim().length <= MAX_DAMAGE) {
          gear.damage = String(damage).trim();
        } else {
          ignored.push(`${name} damage ${shown(damage)}`);
        }
      } else if (damage !== undefined && damage !== null && damage !== '') {
        ignored.push(`${name} damage ${shown(damage)}`);
      }
      const skill = e['skill'];
      if (typeof skill === 'string' && skill.trim() && skill.trim().length <= MAX_WEAPON_SKILL) {
        gear.skill = skill.trim();
      } else if (skill !== undefined && skill !== null && skill !== '') {
        ignored.push(`${name} skill ${shown(skill)}`);
      }
      const durability = e['durability'];
      if (
        typeof durability === 'number' &&
        Number.isInteger(durability) &&
        durability >= 0 &&
        durability <= MAX_DURABILITY
      ) {
        gear.durability = durability;
      } else if (durability !== undefined && durability !== null) {
        ignored.push(`${name} durability ${shown(durability)}`);
      }
    }
    if (typeof e['on'] === 'boolean') {
      gear.on = e['on'];
    } else if (e['on'] !== undefined && e['on'] !== null) {
      ignored.push(`${name} on ${shown(e['on'])}`);
    }
    const ap = e['ap'];
    if (isGearChange(ap)) {
      gear.ap = ap;
    } else if (isRecord(ap)) {
      const locationAp: Record<number, number> = {};
      for (const [k, v] of Object.entries(ap)) {
        const number = Number(k);
        if (!isGearChange(v)) {
          if (v !== null) {
            ignored.push(`${name} ap ${k} ${shown(v)}`);
          }
        } else if (k.trim().toLowerCase() === 'all') {
          gear.ap = v;
        } else if (Number.isInteger(number) && number >= 1) {
          locationAp[number] = v;
        } else {
          ignored.push(`${name} ap ${k}`);
        }
      }
      if (Object.keys(locationAp).length) {
        gear.locationAp = locationAp;
      }
    } else if (ap !== undefined && ap !== null) {
      ignored.push(`${name} ap ${shown(ap)}`);
    }
    // TODO: remove reading the armor's locations as a list once the files from before AP per location are converted.
    const locations = e['locations'];
    if (Array.isArray(locations) && gear.ap) {
      const numbers = locations.filter(
        (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1,
      );
      if (numbers.length < locations.length) {
        ignored.push(`${name} locations ${shown(locations)}`);
      }
      if (numbers.length) {
        gear.locationAp = Object.fromEntries(numbers.map((n) => [n, gear.ap!]));
        delete gear.ap;
      }
    } else if (locations !== undefined && locations !== null) {
      ignored.push(`${name} locations ${shown(locations)}`);
    }
    for (const what of ['stats', 'skills'] as const) {
      const changes = e[what];
      if (changes === undefined || changes === null) {
        continue;
      }
      if (!isRecord(changes)) {
        ignored.push(`${name} ${what}`);
        continue;
      }
      const kept: Record<string, number> = {};
      for (const [k, v] of Object.entries(changes)) {
        if (isGearChange(v)) {
          kept[k] = v;
        } else if (v !== null) {
          ignored.push(`${name} ${k} ${shown(v)}`);
        }
      }
      if (Object.keys(kept).length) {
        gear[what] = kept;
      }
    }
    result.push(gear);
  }
  return result;
}

function isGearChange(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= -MAX_GEAR_CHANGE &&
    value <= MAX_GEAR_CHANGE
  );
}

/**
 * Skill values by name, from {@code Dodge: 40} or {@code Dodge: { value: 40, experience: 2, held: 1 }}, and the
 * experience and held experience.
 */
function skillValues(
  value: unknown,
  ignored: string[],
): {
  skills: Record<string, number>;
  experience: Record<string, number>;
  held: Record<string, number>;
} {
  const skills: Record<string, number> = {};
  const experience: Record<string, number> = {};
  const held: Record<string, number> = {};
  if (value === undefined || value === null) {
    return { skills, experience, held };
  }
  if (!isRecord(value)) {
    ignored.push('skills');
    return { skills, experience, held };
  }
  for (const [name, entry] of Object.entries(value)) {
    let v = entry;
    if (isRecord(entry)) {
      ignored.push(
        ...Object.keys(entry)
          .filter((k) => !SKILL_KEYS.includes(k))
          .map((k) => `${name} ${k}`),
      );
      v = entry['value'];
      for (const [key, into] of [
        ['experience', experience],
        ['held', held],
      ] as const) {
        const xp = entry[key];
        if (isExperience(xp)) {
          into[name] = xp;
        } else if (xp !== undefined && xp !== null) {
          ignored.push(`${name} ${key} ${shown(xp)}`);
        }
      }
    }
    if (v === null || v === undefined) {
      continue; // left empty: not set
    }
    if (isSheetValue(v)) {
      skills[name] = v;
    } else {
      ignored.push(`${name} ${shown(v)}`);
    }
  }
  return { skills, experience, held };
}

function isExperience(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_EXPERIENCE
  );
}

/** A location number written as a key, e.g. "3" or " 03 ", or null when the key is not a number. */
function locationNumber(key: string): number | null {
  return /^\s*\d{1,9}\s*$/.test(key) ? Number(key) : null;
}

/**
 * Max HP and armor points by hit location number ("3"), from {@code 3: {name: Head, hp: 5, ap: 2}} (the name is not
 * read) or {@code 3: 5}. A key that is not a number is a location name, from a file made before locations had
 * numbers: {@code Head: 5}.
 */
function locationValues(
  value: unknown,
  ignored: string[],
): { hp: Record<string, number>; ap: Record<string, number> } {
  const result: Record<string, number> = {};
  const apResult: Record<string, number> = {};
  if (value === undefined || value === null) {
    return { hp: result, ap: apResult };
  }
  if (!isRecord(value)) {
    ignored.push('hp locations');
    return { hp: result, ap: apResult };
  }
  for (const [key, entry] of Object.entries(value)) {
    const number = locationNumber(key);
    let hp = entry;
    if (number !== null && isRecord(entry)) {
      ignored.push(
        ...Object.keys(entry)
          .filter((k) => !LOCATION_KEYS.includes(k))
          .map((k) => `location ${number} ${k}`),
      );
      hp = entry['hp'];
      const ap = entry['ap'];
      if (isSheetValue(ap)) {
        apResult[String(number)] = ap;
      } else if (ap !== undefined && ap !== null) {
        ignored.push(`location ${number} ap ${shown(ap)}`);
      }
    }
    // TODO: remove reading hit locations keyed by name once the files from before location numbers are converted.
    const label = number === null ? key : `location ${number}`;
    if (hp === undefined || hp === null) {
      continue; // left empty: not set
    }
    if (isSheetValue(hp)) {
      result[number === null ? key : String(number)] = hp;
    } else {
      ignored.push(`${label} ${shown(hp)}`);
    }
  }
  return { hp: result, ap: apResult };
}

function isSheetValue(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SHEET_VALUE
  );
}

function shown(value: unknown): string {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * Leaves out the stats (matched by abbreviation, ignoring case, as the server does) and hit locations (by number)
 * the campaign does not have, and tells which they were.
 */
export function withoutUnknownNames(
  sheet: SheetInput,
  stats: readonly CampaignStat[],
  locations: readonly { name: string; number: number | null }[],
  fields?: readonly SheetField[],
): { sheet: SheetInput; ignored: string[] } {
  const key = (name: string) => name.trim().toLowerCase();
  const statKeys = new Set(stats.map((s) => key(s.abbreviation)));
  const numbers = new Set(locations.map((l) => l.number));
  // TODO: remove matching hit locations by name with reading them keyed by name.
  const locationNames = new Set(locations.map((l) => key(l.name)));
  const ignored: string[] = [];
  const keep = (
    values: Record<string, number>,
    known: (name: string) => boolean,
    shownAs: (name: string) => string,
  ) =>
    Object.fromEntries(
      Object.entries(values).filter(([name]) => known(name) || !ignored.push(shownAs(name))),
    );
  const knownLocation = (k: string) => {
    const number = locationNumber(k);
    return number === null ? locationNames.has(key(k)) : numbers.has(number);
  };
  const locationShown = (k: string) => (locationNumber(k) === null ? k : `location ${k}`);
  const knownStats = keep(
    sheet.stats,
    (k) => statKeys.has(key(k)),
    (k) => k,
  );
  const knownLocations = keep(sheet.hp.locations, knownLocation, locationShown);
  const locationAp = sheet.hp.locationAp
    ? Object.fromEntries(Object.entries(sheet.hp.locationAp).filter(([k]) => knownLocation(k)))
    : null;
  const known = (g: GearInput): GearInput => {
    const statsKept = g.stats
      ? keep(
          g.stats,
          (k) => statKeys.has(key(k)),
          (k) => `${g.name} ${k}`,
        )
      : null;
    const locationAp = g.locationAp
      ? keep(
          g.locationAp,
          (k) => numbers.has(Number(k)),
          (k) => `${g.name} location ${k}`,
        )
      : null;
    return { ...g, locationAp, stats: statsKept };
  };
  const gear = sheet.gear?.map(known);
  const weapons = sheet.weapons?.map(known);
  // The attributes by the campaign's keys, a choice as the campaign writes it; without the campaign's, as they are.
  let fieldValues = sheet.fields ?? null;
  if (fieldValues && fields) {
    const kept: Record<string, string> = {};
    for (const [name, value] of Object.entries(fieldValues)) {
      const field = fields.find((f) => key(f.key) === key(name));
      const keptValue = field ? attributeValue(field, value, MAX_FIELD_VALUE) : null;
      if (field && keptValue !== null) {
        kept[field.key] = keptValue;
      } else {
        ignored.push(field ? `${name} ${value}` : name);
      }
    }
    fieldValues = kept;
  }
  return {
    sheet: {
      stats: knownStats,
      skills: sheet.skills,
      ...(sheet.experience ? { experience: sheet.experience } : {}),
      ...(sheet.heldExperience ? { heldExperience: sheet.heldExperience } : {}),
      hp: {
        total: sheet.hp.total,
        locations: knownLocations,
        ...(sheet.hp.ap != null ? { ap: sheet.hp.ap } : {}),
        ...(locationAp ? { locationAp } : {}),
        ...(sheet.hp.table ? { table: sheet.hp.table } : {}),
      },
      ...(gear ? { gear } : {}),
      ...(weapons ? { weapons } : {}),
      ...(sheet.description != null ? { description: sheet.description } : {}),
      ...(fieldValues ? { fields: fieldValues } : {}),
    },
    ignored,
  };
}

/**
 * The hit location table a sheet file's values are for: the one it names (ignoring case), else the campaign's first,
 * which the server gives it too. A name the campaign has no table of is left out, and told.
 */
export function sheetTable(
  sheet: SheetInput,
  hitPoints: HitPoints,
): { sheet: SheetInput; table: HitLocationTable | null; ignored: string[] } {
  const name = sheet.hp.table;
  const named = tableNamed(hitPoints, name);
  if (!name || named) {
    return { sheet, table: named ?? hitPoints.tables[0] ?? null, ignored: [] };
  }
  const hp = { ...sheet.hp };
  delete hp.table;
  return {
    sheet: { ...sheet, hp },
    table: hitPoints.tables[0] ?? null,
    ignored: [`table ${name}`],
  };
}

/** Offers {@code text} for download as {@code fileName}. */
export function downloadText(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/yaml' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** A file name for a character's sheet file. */
export function sheetFileName(name: string): string {
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, '_').trim();
  return `${safe || 'character'}.yaml`;
}
