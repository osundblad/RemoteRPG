import { attributeValue } from '../../../core/attributes';
import { gearFromInput, gearOfKind, gearToInput } from '../../../core/gear';
import { tableOf } from '../../../core/hit-tables';
import {
  CampaignStat,
  CharacterSheet,
  Gear,
  HitLocation,
  HitLocationTable,
  HitPoints,
  MAX_FIELD_VALUE,
  SheetField,
  SheetInput,
} from '../../../core/models';
import { MAX_EXPERIENCE, MAX_SHEET_VALUE, sheetTable } from '../../../core/sheet-yaml';
import { cleanGear } from '../../../ui/gear-editor';

/**
 * The values being edited in Edit sheet, as typed: stats, max HP and base armor points by id; empty means not set.
 */
export interface SheetDraft {
  stats: Record<string, string>;
  skills: SkillDraft[];
  total: string;
  locations: Record<string, string>;
  totalAp: string;
  locationAp: Record<string, string>;
  gear: Gear[];
  weapons: Gear[];
  /** The hit location table chosen; null: the campaign's first. */
  tableId: string | null;
  description: string;
  /** The attributes' values by key, as typed or chosen; empty means not set. */
  fields: Record<string, string>;
}

/**
 * A skill as the form shows it. A creature's form text (see core/creature-form) also says which entry of the text the
 * row came from ({@code origin}), and why its name or value can only be changed in the text, when it can't here.
 */
export interface SkillDraft {
  name: string;
  value: string;
  experience: string;
  held: string;
  origin?: number;
  nameLock?: string;
  valueLock?: string;
}

/** What the form's values are read against: the campaign's stats and hit points, and who fills the form in. */
export interface DraftContext {
  stats: readonly CampaignStat[];
  hitPoints: HitPoints;
  /** The GM's form says what experience is held back from the player. */
  isGm: boolean;
  /** The campaign's attributes (missing: none). */
  fields?: readonly SheetField[];
}

function copyGear(g: Gear): Gear {
  return {
    ...g,
    armor: g.armor.map((a) => ({ ...a })),
    stats: g.stats.map((s) => ({ ...s })),
    skills: g.skills.map((s) => ({ ...s })),
  };
}

function sheetValue(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() && Number.isInteger(value) && value >= 0 && value <= MAX_SHEET_VALUE
    ? value
    : null;
}

/** Experience as typed: a whole number from 0 up; anything else is none. */
function experienceValue(text: string): number {
  const value = Number(text.trim());
  return Number.isInteger(value) && value > 0 && value <= MAX_EXPERIENCE ? value : 0;
}

/** The sheet's values as the form shows them when it opens. */
export function draftOfSheet(sheet: CharacterSheet): SheetDraft {
  return {
    stats: Object.fromEntries(sheet.stats.map((s) => [s.statId, String(s.value)])),
    skills: sheet.skills.map((s) => ({
      name: s.name,
      value: String(s.value),
      experience: s.experience ? String(s.experience) : '',
      held: s.heldExperience ? String(s.heldExperience) : '',
    })),
    total: sheet.total ? String(sheet.total.max) : '',
    locations: Object.fromEntries(sheet.locations.map((l) => [l.locationId, String(l.max)])),
    totalAp: sheet.totalAp ? String(sheet.totalAp) : '',
    locationAp: Object.fromEntries(
      sheet.locations.filter((l) => l.ap).map((l) => [l.locationId, String(l.ap)]),
    ),
    gear: gearOfKind(sheet.gear, false).map(copyGear),
    weapons: gearOfKind(sheet.gear, true).map(copyGear),
    tableId: sheet.tableId ?? null,
    description: sheet.description ?? '',
    fields: { ...(sheet.fields ?? {}) },
  };
}

/** Total HP is edited when the campaign uses it, or the sheet has it. */
export function editsTotal(hp: HitPoints, sheet: CharacterSheet | null): boolean {
  return (hp.enabled && hp.totalHpUsed) || !!sheet?.total;
}

/** The table's hit locations edited: all of them when the campaign uses them, else those the sheet has. */
export function editedLocations(
  hp: HitPoints,
  table: HitLocationTable | null,
  sheet: CharacterSheet | null,
): HitLocation[] {
  const had = new Set((sheet?.locations ?? []).map((l) => l.locationId));
  return (table?.locations ?? []).filter(
    (l) => l.id && ((hp.enabled && hp.hitLocationsUsed) || had.has(l.id)),
  );
}

/**
 * The form's values as a sheet file gives them, leaving out empty and invalid values; {@code sheet} is the sheet as
 * saved, whose gear the form's replaces.
 */
export function inputOf(
  d: SheetDraft,
  sheet: CharacterSheet | null,
  context: DraftContext,
): SheetInput {
  const { stats, hitPoints } = context;
  const input: SheetInput = { stats: {}, skills: {}, hp: { total: null, locations: {} } };
  const experience: Record<string, number> = {};
  const held: Record<string, number> = {};
  for (const stat of stats) {
    const value = sheetValue(d.stats[stat.id!] ?? '');
    if (value !== null) {
      input.stats[stat.abbreviation] = value;
    }
  }
  for (const skill of d.skills) {
    const value = sheetValue(skill.value);
    const name = skill.name.trim();
    if (name && value !== null && !(name in input.skills)) {
      input.skills[name] = value;
      if (experienceValue(skill.experience)) {
        experience[name] = experienceValue(skill.experience);
      }
      if (experienceValue(skill.held)) {
        held[name] = experienceValue(skill.held);
      }
    }
  }
  input.hp.total = editsTotal(hitPoints, sheet) ? sheetValue(d.total) : null;
  const table = tableOf(hitPoints, d);
  if (table && table !== hitPoints.tables[0]) {
    input.hp.table = table.name;
  }
  const locationAp: Record<string, number> = {};
  for (const location of editedLocations(hitPoints, table, sheet)) {
    const value = sheetValue(d.locations[location.id!] ?? '');
    if (value !== null) {
      input.hp.locations[location.name] = value;
      const ap = sheetValue(d.locationAp[location.id!] ?? '');
      if (ap) {
        locationAp[location.name] = ap;
      }
    }
  }
  const totalAp = sheetValue(d.totalAp);
  if (totalAp) {
    input.hp.ap = totalAp;
  }
  if (Object.keys(locationAp).length) {
    input.hp.locationAp = locationAp;
  }
  // Without gear (or weapons) in the form or on the sheet there is nothing to replace.
  if (d.gear.length || gearOfKind(sheet?.gear, false).length) {
    input.gear = cleanGear(d.gear, stats).map((g) => gearToInput(g, stats, true));
  }
  if (d.weapons.length || gearOfKind(sheet?.gear, true).length) {
    input.weapons = cleanGear(d.weapons, stats).map((g) => gearToInput(g, stats, true, true));
  }
  const fields = context.fields ?? [];
  return {
    ...input,
    description: d.description.trim(),
    // Every attribute the campaign has, so one emptied in the form is taken away; none when it has none.
    ...(fields.length
      ? {
          fields: Object.fromEntries(
            fields
              .map(
                (f) => [f.key, attributeValue(f, d.fields[f.key] ?? '', MAX_FIELD_VALUE)] as const,
              )
              .filter((entry): entry is readonly [string, string] => entry[1] !== null),
          ),
        }
      : {}),
    ...(Object.keys(experience).length ? { experience } : {}),
    // The GM's form always says what is held, so emptying the fields takes it away.
    ...(context.isGm ? { heldExperience: held } : {}),
  };
}

/** The form's values as a sheet, for downloading; {@code sheet} is the sheet as saved. */
export function sheetOfDraft(
  d: SheetDraft,
  sheet: CharacterSheet,
  context: DraftContext,
): CharacterSheet {
  const { stats, hitPoints } = context;
  const input = inputOf(d, sheet, context);
  const key = (name: string) => name.trim().toLowerCase();
  const statIds = new Map(stats.map((s) => [key(s.abbreviation), s.id!]));
  return {
    ...sheet,
    stats: Object.entries(input.stats).map(([abbreviation, value]) => ({
      statId: statIds.get(key(abbreviation))!,
      value,
    })),
    skills: Object.entries(input.skills).map(([name, value]) => ({
      name,
      value,
      experience: input.experience?.[name] ?? 0,
      heldExperience: input.heldExperience?.[name] || null,
    })),
    total: input.hp.total === null ? null : { max: input.hp.total, current: input.hp.total },
    locations: editedLocations(hitPoints, tableOf(hitPoints, d), sheet)
      .filter((l) => l.name in input.hp.locations)
      .map((l) => {
        const max = input.hp.locations[l.name];
        return { locationId: l.id!, max, current: max, ap: input.hp.locationAp?.[l.name] ?? 0 };
      }),
    totalAp: input.hp.ap ?? 0,
    gear: cleanGear([...d.gear, ...d.weapons], stats),
    tableId: d.tableId,
    description: input.description,
    fields: input.fields ?? sheet.fields,
  };
}

/** A sheet with no values, for a character that has none yet (e.g. a creature of the library being made). */
export function emptySheet(id: string): CharacterSheet {
  return { characterId: id, tokenIds: [id], stats: [], skills: [], total: null, locations: [] };
}

/**
 * A file's values as a sheet of the campaign, at full health, e.g. a library creature's to show or download: what
 * the campaign has no stat or hit location for is left out. It has no derived values, which the server works out. Its
 * gear, which a file gives without ids, is numbered after {@code id}, so the sheet's lists tell the items apart.
 */
export function sheetOfInput(input: SheetInput, id: string, context: DraftContext): CharacterSheet {
  const d = draftOfInput(input, draftOfSheet(emptySheet(id)), context);
  // As saved with the input's hit points, so a Total HP or hit location the campaign does not track is kept too.
  const total = sheetValue(d.total);
  const saved: CharacterSheet = {
    ...emptySheet(id),
    total: total === null ? null : { max: total, current: total },
    locations: Object.entries(d.locations).flatMap(([locationId, text]) => {
      const max = sheetValue(text);
      return max === null ? [] : [{ locationId, max, current: max }];
    }),
  };
  const sheet = sheetOfDraft(d, saved, context);
  return sheet.gear
    ? { ...sheet, gear: sheet.gear.map((g, i) => (g.id ? g : { ...g, id: `${id}-gear-${i}` })) }
    : sheet;
}

/**
 * A file's values as the form's, matched to the campaign's stats and hit locations. A file without held experience
 * leaves what the form held in the skills it still has.
 */
export function draftOfInput(
  input: SheetInput,
  before: SheetDraft,
  context: Pick<DraftContext, 'stats' | 'hitPoints' | 'fields'>,
): SheetDraft {
  const { stats: campaignStats, hitPoints } = context;
  const key = (name: string) => name.trim().toLowerCase();
  const stats = new Map(Object.entries(input.stats).map(([k, v]) => [key(k), v]));
  const experience = new Map(Object.entries(input.experience ?? {}).map(([k, v]) => [key(k), v]));
  const held = input.heldExperience
    ? new Map(Object.entries(input.heldExperience).map(([k, v]) => [key(k), String(v)]))
    : new Map(before.skills.map((s) => [key(s.name), s.held]));
  const locations = new Map(Object.entries(input.hp.locations).map(([k, v]) => [key(k), v]));
  const locationValue = (l: { number: number | null; name: string }) =>
    (l.number !== null ? locations.get(String(l.number)) : undefined) ?? locations.get(key(l.name));
  const table = sheetTable(input, hitPoints).table;
  const tableLocations = (table?.locations ?? []).filter((l) => l.id);
  const aps = new Map(Object.entries(input.hp.locationAp ?? {}).map(([k, v]) => [key(k), v]));
  const locationAp = (l: { number: number | null; name: string }) =>
    (l.number !== null ? aps.get(String(l.number)) : undefined) ?? aps.get(key(l.name));
  const text = (value: number | null | undefined) => (value == null ? '' : String(value));
  return {
    stats: Object.fromEntries(
      campaignStats.map((s) => [s.id!, text(stats.get(key(s.abbreviation)))]),
    ),
    skills: Object.entries(input.skills).map(([name, value]) => ({
      name,
      value: String(value),
      experience: text(experience.get(key(name)) || null),
      held: held.get(key(name)) ?? '',
    })),
    total: text(input.hp.total),
    locations: {
      ...before.locations,
      ...Object.fromEntries(tableLocations.map((l) => [l.id!, text(locationValue(l))])),
    },
    totalAp: text(input.hp.ap || null),
    locationAp: {
      ...before.locationAp,
      ...Object.fromEntries(tableLocations.map((l) => [l.id!, text(locationAp(l) || null)])),
    },
    gear: input.gear ? input.gear.map((g) => gearFromInput(g, campaignStats, true)) : before.gear,
    weapons: input.weapons
      ? input.weapons.map((g) => {
          const weapon = gearFromInput(g, campaignStats, true, true);
          const had = before.weapons.find((w) => key(w.name) === key(weapon.name));
          // Like current HP, what is left of a weapon's durability stays when the file is read again.
          return had?.durability != null && weapon.durabilityMax != null
            ? { ...weapon, durability: Math.min(had.durability, weapon.durabilityMax) }
            : weapon;
        })
      : before.weapons,
    tableId: table?.id ?? null,
    description: input.description ?? before.description,
    // A file's values by the campaign's keys (ignoring case); without any the form keeps its own.
    fields: input.fields
      ? Object.fromEntries(
          (context.fields ?? []).flatMap((f) => {
            const value = Object.entries(input.fields ?? {}).find(
              ([k]) => key(k) === key(f.key),
            )?.[1];
            return value?.trim() ? [[f.key, value.trim()]] : [];
          }),
        )
      : before.fields,
  };
}
