import { CampaignStat, CharacterSheet, Gear, GearInput, HitLocation, WeaponType } from './models';

/** Gear changes AP, stats and skills by at most this much either way; the server's limit. */
export const MAX_GEAR_CHANGE = 999;
/** The longest name a piece of gear may have; the server's limit. */
export const MAX_GEAR_NAME = 40;
/** The longest damage a weapon may have; the server's limit. */
export const MAX_DAMAGE = 40;
/** The longest skill name a weapon may have; the server's limit. */
export const MAX_WEAPON_SKILL = 40;
/** A weapon's durability is at most this; the server's limit. */
export const MAX_DURABILITY = 999;

/** The weapon types, in the order they are offered. */
export const WEAPON_TYPES: readonly WeaponType[] = ['melee', 'thrown', 'ranged'];

/** The weapon type named {@code text} (ignoring case and surrounding spaces), or null for none of them. */
export function weaponTypeOf(text: unknown): WeaponType | null {
  const name = typeof text === 'string' ? text.trim().toLowerCase() : '';
  return WEAPON_TYPES.find((t) => t === name) ?? null;
}

/** A weapon type as a word to show, e.g. "Melee". */
export function weaponTypeLabel(type: WeaponType): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/** What the gear that is on changes a value by, and which pieces do it, e.g. "Dragonskin -4". */
export interface GearChange {
  change: number;
  sources: string[];
}

/** A change with its sign, e.g. "+2" or "-3"; 0 has none. */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function key(name: string): string {
  return name.trim().toLowerCase();
}

function activeGear(sheet: CharacterSheet | null | undefined): Gear[] {
  return (sheet?.gear ?? []).filter((g) => g.active);
}

/** What the sheet's gear that is on changes a stat by. */
export function statGear(sheet: CharacterSheet | null | undefined, statId: string): GearChange {
  const result: GearChange = { change: 0, sources: [] };
  for (const g of activeGear(sheet)) {
    for (const s of g.stats) {
      if (s.statId === statId && s.change) {
        result.change += s.change;
        result.sources.push(`${g.name} ${signed(s.change)}`);
      }
    }
  }
  return result;
}

/** What the sheet's gear that is on changes a skill by; skills are matched by name, ignoring case. */
export function skillGear(sheet: CharacterSheet | null | undefined, skill: string): GearChange {
  const result: GearChange = { change: 0, sources: [] };
  for (const g of activeGear(sheet)) {
    for (const s of g.skills) {
      if (key(s.name) === key(skill) && s.change) {
        result.change += s.change;
        result.sources.push(`${g.name} ${signed(s.change)}`);
      }
    }
  }
  return result;
}

/**
 * The armor points at a hit location (by number), or of Total HP ({@code locationNumber} null): the base armor
 * points plus those of the gear that is on there, never below 0. Armor at every location covers Total HP too.
 */
export function armorPoints(
  sheet: CharacterSheet | null | undefined,
  base: number,
  locationNumber: number | null,
): GearChange {
  const result: GearChange = { change: base, sources: [] };
  for (const g of activeGear(sheet)) {
    const ap = g.armor
      .filter((a) => a.location === null || a.location === locationNumber)
      .reduce((sum, a) => sum + a.ap, 0);
    if (ap) {
      result.change += ap;
      result.sources.push(`${g.name} ${signed(ap)}`);
    }
  }
  result.change = Math.max(0, result.change);
  return result;
}

/** What armor points come from, e.g. "Armor points: 2 base, Leather armor +2". */
export function armorTitle(base: number, ap: GearChange): string {
  const parts = [...(base ? [`${base} base`] : []), ...ap.sources];
  return parts.length ? `Armor points: ${parts.join(', ')}` : 'Armor points';
}

/** The stat's value with its temporary modifier and the gear that is on, never below 0. */
export function effectiveStat(
  sheet: CharacterSheet | null | undefined,
  stat: { statId: string; value: number; modifier?: number },
): number {
  return Math.max(0, stat.value + (stat.modifier ?? 0) + statGear(sheet, stat.statId).change);
}

/** The skill's value with the gear that is on, never below 0. */
export function effectiveSkill(
  sheet: CharacterSheet | null | undefined,
  skill: { name: string; value: number },
): number {
  return Math.max(0, skill.value + skillGear(sheet, skill.name).change);
}

/** The sheet's gear that is not a weapon ({@code weapons} false), or its weapons. */
export function gearOfKind(list: readonly Gear[] | null | undefined, weapons: boolean): Gear[] {
  return (list ?? []).filter((g) => !!g.weapon === weapons);
}

/** A copy of a piece of gear whose armor points and modifiers can be changed without changing the original. */
export function copyGear(g: Gear): Gear {
  return {
    ...g,
    armor: g.armor.map((a) => ({ ...a })),
    stats: g.stats.map((s) => ({ ...s })),
    skills: g.skills.map((s) => ({ ...s })),
  };
}

/** Why a list of gear cannot be saved (a missing or repeated name), or null. */
export function gearProblem(list: readonly Gear[]): string | null {
  const names = new Set<string>();
  for (const g of list) {
    const name = g.name.trim().toLowerCase();
    if (!name) {
      return 'Every piece of gear needs a name.';
    }
    if (names.has(name)) {
      return `There are two pieces of gear called ${g.name.trim()}.`;
    }
    names.add(name);
    if (g.skills.some((s) => !s.name.trim())) {
      return `A skill modifier of ${g.name.trim()} needs the skill's name.`;
    }
    if (new Set(g.armor.map((a) => a.location)).size < g.armor.length) {
      return `${g.name.trim()} has armor points at the same place twice.`;
    }
  }
  return null;
}

/**
 * The gear with its names trimmed, for saving: a stat or skill changed twice keeps the first change, and stats the
 * campaign no longer has, armor of 0 points and modifiers of 0 are left out.
 */
export function cleanGear(list: readonly Gear[], stats: readonly CampaignStat[]): Gear[] {
  const statIds = new Set(stats.map((s) => s.id));
  return list.map((g) => ({
    ...g,
    name: g.name.trim(),
    ...(g.weapon ? { damage: g.damage?.trim() || null, skill: g.skill?.trim() || null } : {}),
    armor: g.armor.filter((a) => a.ap),
    stats: g.stats
      .filter((s) => s.change)
      .filter(
        (s, i, all) => statIds.has(s.statId) && all.findIndex((o) => o.statId === s.statId) === i,
      ),
    skills: g.skills
      .filter((s) => s.change)
      .map((s) => ({ ...s, name: s.name.trim() }))
      .filter(
        (s, i, all) => all.findIndex((o) => o.name.toLowerCase() === s.name.toLowerCase()) === i,
      ),
  }));
}

/**
 * What a piece of gear does, e.g. "1 AP · 5 AP Arms, Chest · CHA -4 · Dodge +5": a weapon's damage first, then armor
 * at every location, then at locations with the same armor points together. Locations and stats the campaign no
 * longer has are left out.
 */
export function describeGear(
  gear: Gear,
  stats: readonly CampaignStat[],
  locations: readonly HitLocation[],
  armor: boolean,
): string {
  const parts: string[] = [];
  if (gear.weapon && gear.damage) {
    parts.push(gear.damage);
  }
  if (armor) {
    const everywhere = gear.armor.find((a) => a.location === null);
    if (everywhere?.ap) {
      parts.push(`${everywhere.ap} AP`);
    }
    const byAp = new Map<number, string[]>();
    for (const a of gear.armor) {
      const name = locations.find((l) => a.location !== null && l.number === a.location)?.name;
      if (name && a.ap) {
        byAp.set(a.ap, [...(byAp.get(a.ap) ?? []), name]);
      }
    }
    byAp.forEach((names, ap) => parts.push(`${ap} AP ${names.join(', ')}`));
  }
  for (const s of gear.stats) {
    const stat = stats.find((c) => c.id === s.statId);
    if (stat && s.change) {
      parts.push(`${stat.abbreviation} ${signed(s.change)}`);
    }
  }
  for (const s of gear.skills) {
    if (s.change) {
      parts.push(`${s.name} ${signed(s.change)}`);
    }
  }
  return parts.join(' · ');
}

/**
 * Gear as a file writes it: stats by abbreviation, leaving out what is 0 or empty. A weapon has its damage, skill and
 * max durability, with {@code withCurrent} what is left of it, and its type.
 */
export function gearToInput(
  gear: Gear,
  stats: readonly CampaignStat[],
  withOn: boolean,
  withCurrent = false,
): GearInput {
  const statChanges: Record<string, number> = {};
  for (const s of gear.stats) {
    const stat = stats.find((c) => c.id === s.statId);
    if (stat && !(stat.abbreviation in statChanges)) {
      statChanges[stat.abbreviation] = s.change;
    }
  }
  const skillChanges: Record<string, number> = {};
  for (const s of gear.skills) {
    if (s.name.trim() && !(s.name.trim() in skillChanges)) {
      skillChanges[s.name.trim()] = s.change;
    }
  }
  const everywhere = gear.armor.find((a) => a.location === null)?.ap ?? 0;
  const locationAp: Record<number, number> = {};
  for (const a of gear.armor) {
    if (a.location !== null && a.ap && !(a.location in locationAp)) {
      locationAp[a.location] = a.ap;
    }
  }
  return {
    name: gear.name.trim(),
    ...(withOn ? { on: gear.active !== false } : {}),
    ...(everywhere ? { ap: everywhere } : {}),
    ...(Object.keys(locationAp).length ? { locationAp } : {}),
    ...(Object.keys(statChanges).length ? { stats: statChanges } : {}),
    ...(Object.keys(skillChanges).length ? { skills: skillChanges } : {}),
    ...(gear.weapon && gear.damage?.trim() ? { damage: gear.damage.trim() } : {}),
    ...(gear.weapon && gear.skill?.trim() ? { skill: gear.skill.trim() } : {}),
    ...(gear.weapon && gear.durabilityMax != null ? { durability: gear.durabilityMax } : {}),
    ...(gear.weapon && withCurrent && gear.durabilityMax != null && gear.durability != null
      ? { durabilityCurrent: gear.durability }
      : {}),
    ...(gear.weapon && gear.weaponType ? { type: gear.weaponType } : {}),
  };
}

/**
 * Gear as a file gives it, with stats by abbreviation, matched to the campaign's stats (ignoring case); on a sheet
 * it is on unless the file says otherwise. Stats the campaign does not have are left out. A weapon ({@code weapon})
 * keeps its damage, durability and type; on a sheet it has all of its durability left unless the file says otherwise.
 */
export function gearFromInput(
  input: GearInput,
  stats: readonly CampaignStat[],
  onSheet: boolean,
  weapon = false,
): Gear {
  const statIds = new Map(stats.filter((s) => s.id).map((s) => [key(s.abbreviation), s.id!]));
  const max = weapon ? (input.durability ?? null) : null;
  return {
    ...(weapon
      ? {
          weapon: true,
          damage: input.damage ?? null,
          skill: input.skill ?? null,
          durabilityMax: max,
          durability: onSheet && max !== null ? (input.durabilityCurrent ?? max) : null,
          weaponType: weaponTypeOf(input.type),
        }
      : {}),
    id: null,
    name: input.name,
    active: onSheet ? input.on !== false : null,
    armor: [
      ...(input.ap ? [{ location: null, ap: input.ap }] : []),
      ...Object.entries(input.locationAp ?? {})
        .filter(([, ap]) => ap)
        .map(([location, ap]) => ({ location: Number(location), ap })),
    ],
    stats: Object.entries(input.stats ?? {})
      .filter(([abbreviation]) => statIds.has(key(abbreviation)))
      .map(([abbreviation, change]) => ({ statId: statIds.get(key(abbreviation))!, change })),
    skills: Object.entries(input.skills ?? {}).map(([name, change]) => ({ name, change })),
  };
}
