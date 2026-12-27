import { Document, isMap, isPair } from 'yaml';
import { leaveOutUnknown, leftOut } from './left-out';
import {
  isRecord,
  LONGEST_NAME,
  shown,
  textOf,
  tooLongName,
  unknownKeys,
  wholeNumberIn,
} from './plain-values';
import { attributeValue, holdsNumbers, isAttributeNumber } from './attributes';
import { gearOfKind, gearToInput } from './gear';
import { tableNamed, tableOf } from './hit-tables';
import {
  CampaignSkill,
  CampaignStat,
  CharacterSheet,
  GearInput,
  HitLocationTable,
  HitPoints,
  MAX_FIELD_VALUE,
  MOST_OF_A_RESOURCE,
  Resource,
  SheetField,
  SheetInput,
  TokenType,
} from './models';
import { groupComments } from './skill-groups';
import { entryAsWritten, readYamlMap, WRITTEN_NUMBERS, WrittenNumber } from './yaml-map';
import { flowEntries, gearEntry, gearValues } from './gear-yaml';
import { TOKEN_SIZES } from './token-size';

/** The highest stat, skill or max HP value a sheet may have. */
export const MAX_SHEET_VALUE = 999;
/** Experience in a skill goes from 0 up, as far as the server can count. */
export const MAX_EXPERIENCE = 2_147_483_647;

/**
 * The look a sheet file gives the tokens made from it: how many squares across, the color, and the name of a picture
 * file beside it in a ZIP archive. Each is missing when the file has none (or one that cannot be used).
 */
export interface SheetLook {
  size?: number;
  color?: string;
  picture?: string;
}

/**
 * A sheet file read: the type and name it gives the character (if any), the sheet, the look of new tokens made from
 * it, and the entries left out because they could not be used; or, when it is not a sheet file at all, why.
 */
export type SheetFile =
  | {
      ok: true;
      type: TokenType | null;
      name: string | null;
      sheet: SheetInput;
      look: SheetLook;
      ignored: string[];
    }
  | { ok: false; problems: string[] };

/** {@code fields} is what files called the attributes before. */
const KEYS = [
  'type',
  'name',
  'size',
  'color',
  'picture',
  'description',
  'attributes',
  'fields',
  'stats',
  'skills',
  'hp',
  'gear',
  'weapons',
  'resources',
  // What a creature's form is, for finding it among the others: no part of its sheet.
  'labels',
];
const RESOURCE_KEYS = ['max', 'current'];
const HP_KEYS = ['table', 'total', 'locations', 'ap'];
const SKILL_KEYS = ['value', 'experience', 'held'];
const LOCATION_KEYS = ['name', 'hp', 'ap'];

/**
 * The sheet file of a character, e.g.
 *
 * <pre>
 * type: NPC
 * name: Orc
 * size: 2
 * color: "#556b2f"
 * picture: Orc.png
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
 *   Broadsword: { damage: 1D8+1, skill: Sword, durability: 12, type: melee }
 *   Dagger: { on: false, damage: 1D4, durability: 8, stats: { DEX: 1 } }
 * </pre>
 *
 * Stats are keyed by abbreviation and hit locations by number, in the order of the sheet's hit location table; the
 * location's name is only there to make the file readable and is not read back. The table is named only when it is
 * not the campaign's first, which a file without one gets. Only max HP is written. With armor, each hit location the
 * campaign uses has its base armor points, or Total HP has them ({@code hp.ap}) when it uses none. Gear is on unless
 * it says {@code on: false}; its armor points are at every location (or Total HP), or by hit location number with
 * {@code all} for every location. Weapons are gear with damage, the skill they are used with (by the name of one of
 * the sheet's skills), a max durability and a type (melee, thrown or ranged); what is left of the durability is kept on
 * the sheet, like current HP, and not written. {@code size}, {@code color} and {@code picture} are the look of new
 * tokens made from the file (a picture names a file beside it in a ZIP archive); a token's own sheet file gives its
 * size and color, and uploading it onto a token leaves the token's look as it is. Every campaign stat and skill, and
 * Total HP and the hit locations the campaign uses, are listed, those without a value left empty (read back as not
 * set), so the file is also a template to fill in. The campaign's skills come first, in its order with its groups as
 * comments, then the sheet's other skills. A skill with experience has its value and experience, and the experience
 * the GM holds back (only in the GM's sheets). The description (Markdown) is the one the character's tokens share.
 * The campaign's attributes are listed likewise, by key, a number as it is written (+2). The resources the character
 * has are listed by name, with how much it has, and its own maximum where each character has one:
 * {@code Spell slots: { max: 4, current: 2 }}.
 */
export function sheetToYaml(
  type: TokenType,
  name: string,
  sheet: CharacterSheet,
  stats: readonly CampaignStat[],
  skills: readonly CampaignSkill[],
  hitPoints: HitPoints,
  fields: readonly SheetField[] = [],
  look: SheetLook = {},
  resources: readonly Resource[] = [],
): string {
  const statValues = new Map(sheet.stats.map((s) => [s.statId, s.value]));
  const locationMax = new Map(sheet.locations.map((l) => [l.locationId, l.max]));
  const file: Record<string, unknown> = { type, name };
  if (look.size !== undefined && look.size !== 1) {
    file['size'] = look.size;
  }
  if (look.color) {
    file['color'] = look.color;
  }
  if (look.picture) {
    file['picture'] = look.picture;
  }
  file['description'] = sheet.description || null;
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
  if (sheet.resources?.length) {
    const ownMax = new Set(resources.filter((r) => r.ownMax).map((r) => r.id));
    file['resources'] = new Map(
      sheet.resources.map((r) => [
        r.name,
        ownMax.has(r.id) ? { max: r.max, current: r.current } : r.current,
      ]),
    );
  }
  const doc = new Document(file, { customTags: (tags) => [...tags, WRITTEN_NUMBERS] });
  flowEntries(doc, 'gear');
  flowEntries(doc, 'weapons');
  flowEntries(doc, 'resources');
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
  const ignored = leftOut([...read.ignored, ...unknownKeys(file, KEYS)]);
  let type: TokenType | null = null;
  if (file['type'] !== undefined && file['type'] !== null) {
    const value = textOf(file['type']).trim().toUpperCase();
    if (value === 'PC' || value === 'NPC') {
      type = value;
    } else {
      ignored.push(`type ${value}`);
    }
  }
  let name: string | null = null;
  if (file['name'] !== undefined && file['name'] !== null) {
    name = textOf(file['name']).trim() || null;
    if (name && name.length > LONGEST_NAME) {
      ignored.push(`name ${tooLongName(name)}`);
      name = null;
    }
  }
  const look = lookOf(file, ignored);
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
  const resources = resourceValues(file['resources'], ignored);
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
      leaveOutUnknown(ignored, hp, HP_KEYS, 'hp');
      const tableName = hp['table'];
      if (typeof tableName === 'string' && tableName.trim()) {
        if (tableName.trim().length > LONGEST_NAME) {
          ignored.push(`table ${tooLongName(tableName.trim())}`);
        } else {
          table = tableName.trim();
        }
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
      ...resources,
    },
    look,
    ignored,
  };
}

/**
 * The resources of a sheet file, by name: how much the character has (a number, or {@code current}) and its own
 * maximum ({@code max}; left empty, it no longer has the resource). Values that are no whole numbers from 0 to 999 are
 * left out; the server matches the names to the campaign's, ignoring case.
 */
function resourceValues(
  value: unknown,
  ignored: string[],
): Pick<SheetInput, 'resources' | 'resourceMax'> {
  if (value === undefined || value === null) {
    return {};
  }
  if (!isRecord(value)) {
    ignored.push('resources');
    return {};
  }
  const amounts: Record<string, number> = {};
  const maxes: Record<string, number | null> = {};
  const amount = (name: string, v: unknown, what: string) => {
    if (isResourceValue(v)) {
      amounts[name] = v;
    } else if (v !== undefined && v !== null) {
      ignored.push(`${what} ${shown(v)}`);
    }
  };
  for (const [key, entry] of Object.entries(value)) {
    const name = key.trim();
    if (!isRecord(entry)) {
      amount(name, entry, name);
      continue;
    }
    leaveOutUnknown(ignored, entry, RESOURCE_KEYS, name);
    amount(name, entry['current'], `${name} current`);
    if ('max' in entry) {
      const max = entry['max'];
      if (max === null || isResourceValue(max)) {
        maxes[name] = max;
      } else {
        ignored.push(`${name} max ${shown(max)}`);
      }
    }
  }
  return {
    ...(Object.keys(amounts).length ? { resources: amounts } : {}),
    ...(Object.keys(maxes).length ? { resourceMax: maxes } : {}),
  };
}

function isResourceValue(value: unknown): value is number {
  return wholeNumberIn(value, 0, MOST_OF_A_RESOURCE);
}

/** The look of new tokens a sheet file gives: a size there is, a color as #rrggbb or #rrggbbaa, a picture's name. */
export function lookOf(file: Record<string, unknown>, ignored: string[]): SheetLook {
  const look: SheetLook = {};
  const size = file['size'];
  if (typeof size === 'number' && (TOKEN_SIZES as readonly number[]).includes(size)) {
    look.size = size;
  } else if (size !== undefined && size !== null) {
    ignored.push(`size ${shown(size)}`);
  }
  const color = file['color'];
  if (typeof color === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color.trim())) {
    look.color = color.trim().toLowerCase();
  } else if (color !== undefined && color !== null) {
    ignored.push(`color ${shown(color)}`);
  }
  const picture = file['picture'];
  if (typeof picture === 'string' && picture.trim()) {
    look.picture = picture.trim();
  } else if (picture !== undefined && picture !== null) {
    ignored.push(`picture ${shown(picture)}`);
  }
  return look;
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
      leaveOutUnknown(ignored, entry, SKILL_KEYS, name);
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
  return wholeNumberIn(value, 0, MAX_EXPERIENCE);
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
      leaveOutUnknown(ignored, entry, LOCATION_KEYS, `location ${number}`);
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
  return wholeNumberIn(value, 0, MAX_SHEET_VALUE);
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
  const ignored = leftOut();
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
