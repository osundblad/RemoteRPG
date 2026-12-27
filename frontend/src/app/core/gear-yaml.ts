import { Document, isMap, isPair } from 'yaml';
import { leaveOutUnknown } from './left-out';
import { isRecord, shown, wholeNumberIn } from './plain-values';
import {
  gearOfKind,
  gearToInput,
  MAX_DAMAGE,
  MAX_DURABILITY,
  MAX_GEAR_CHANGE,
  MAX_WEAPON_SKILL,
  weaponTypeOf,
} from './gear';
import { CampaignStat, Gear, GearInput } from './models';
import { readYamlMap } from './yaml-map';
import { MAX_GEAR, MAX_NAME } from './rules-limits';

/**
 * Gear and weapons in files: as a sheet or a campaign settings file has them (one line each, by name), a gear library
 * file, and read back with what cannot be used left out and named.
 */

const GEAR_KEYS = ['on', 'ap', 'locations', 'stats', 'skills'];
const WEAPON_KEYS = [...GEAR_KEYS, 'damage', 'skill', 'durability', 'type'];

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
  ignored.push(...read.ignored);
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
 * at most 40 characters), {@code durability} (a whole number from 0 to 999) and {@code type} (melee, thrown or
 * ranged, ignoring case).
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
    leaveOutUnknown(ignored, e, keys, name);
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
      if (wholeNumberIn(durability, 0, MAX_DURABILITY)) {
        gear.durability = durability;
      } else if (durability !== undefined && durability !== null) {
        ignored.push(`${name} durability ${shown(durability)}`);
      }
      const type = weaponTypeOf(e['type']);
      if (type) {
        gear.type = type;
      } else if (e['type'] !== undefined && e['type'] !== null && e['type'] !== '') {
        ignored.push(`${name} type ${shown(e['type'])}`);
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
  return wholeNumberIn(value, -MAX_GEAR_CHANGE, MAX_GEAR_CHANGE);
}

/** The {@code gear} and {@code weapons} of a file, by name, with stats by abbreviation; a list without pieces is left out. */
export function gearSections(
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

/**
 * The library's gear (or {@code weapons}); names used twice (ignoring case, among the gear and weapons both, in
 * {@code names}) or longer than the server takes, and pieces beyond the server's limit, are left out.
 */
export function readGear(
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
