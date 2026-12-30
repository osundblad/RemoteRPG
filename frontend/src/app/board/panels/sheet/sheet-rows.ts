import { fillDerived } from '../../../core/derived-references';
import { armorPoints, armorTitle, signed, skillGear, statGear } from '../../../core/gear';
import { everyRoll, rollsOf, tableOf } from '../../../core/hit-tables';
import { CampaignStat, CharacterSheet, Gear, HitPoints } from '../../../core/models';
import { HpRow } from './sheet-hit-points';
import { armorUsed } from './sheet-rules';
import { SkillRow } from './sheet-skills';
import { StatRow } from './sheet-stats';
import { WeaponRow } from './sheet-weapon-list';

/** The key of the Total HP row; a hit location's row has the location's id. */
export const TOTAL_HP_KEY = 'total';

/** E.g. "Charisma: 16 lowered to 12 (Dragonskin -4)"; just the name when nothing changes it. */
export function changeTitle(
  name: string,
  base: number,
  value: number,
  modifier: number,
  sources: string[],
): string {
  if (!modifier && !sources.length) {
    return name;
  }
  const how = value < base ? 'lowered' : value > base ? 'raised' : 'kept';
  const what = sources.length
    ? ` (${[...(modifier ? [`temporary ${signed(modifier)}`] : []), ...sources].join(', ')})`
    : '';
  return `${name}: ${base} ${how} to ${value}${what}`;
}

/**
 * The stats with their values: {@code base} from the sheet, {@code temporary} with the temporary modifier (changed
 * here and not saved yet in {@code modifiers}, by stat id, else the sheet's), and {@code value} also with the gear that
 * is on (never below 0); {@code change} is how far that is from the base. In the campaign's order.
 */
export function statRowsOf(
  sheet: CharacterSheet | null,
  stats: readonly CampaignStat[],
  modifiers: ReadonlyMap<string, number>,
): StatRow[] {
  const values = new Map((sheet?.stats ?? []).map((v) => [v.statId, v]));
  return stats
    .filter((s) => s.id && values.has(s.id))
    .map((s) => {
      const v = values.get(s.id!)!;
      const modifier = modifiers.get(v.statId) ?? v.modifier ?? 0;
      const temporary = v.value + modifier;
      const gear = statGear(sheet, v.statId);
      const value = Math.max(0, temporary + gear.change);
      const change = value - v.value;
      return {
        statId: v.statId,
        name: s.name,
        abbreviation: s.abbreviation,
        base: v.value,
        modifier,
        temporary,
        value,
        change,
        title: changeTitle(s.name, v.value, value, modifier, gear.sources),
      };
    });
}

/** The longest derived value a skill's name shows: a sheet may have hundreds of skills. */
const MAX_IN_SKILL = 200;

/** The skills with their values from the sheet ({@code base}) and with the gear that is on ({@code value}). */
export function skillRowsOf(sheet: CharacterSheet | null): SkillRow[] {
  return (sheet?.skills ?? []).map((skill) => {
    const gear = skillGear(sheet, skill.name);
    const value = Math.max(0, skill.value + gear.change);
    const shown = fillDerived(skill.name, sheet?.values, MAX_IN_SKILL);
    return {
      ...skill,
      shown,
      base: skill.value,
      value,
      change: value - skill.value,
      title: gear.sources.length ? changeTitle(shown, skill.value, value, 0, gear.sources) : '',
    };
  });
}

/** The weapons, each with the row of the sheet's skill it is used with (by name, ignoring case; null: none). */
export function weaponRowsOf(
  weapons: readonly Gear[],
  skills: readonly SkillRow[],
): WeaponRow<SkillRow>[] {
  return weapons.map((gear) => {
    const name = (gear.skill?.trim() || gear.name).toLowerCase();
    return { gear, skill: (name && skills.find((s) => s.name.toLowerCase() === name)) || null };
  });
}

/**
 * Total HP and the hit locations, as far as the campaign tracks and uses them, with their armor points when the
 * campaign has them. {@code pending} holds the current HP changed here and not saved yet, by row key.
 */
export function hpRowsOf(
  sheet: CharacterSheet | null,
  hp: HitPoints,
  pending: ReadonlyMap<string, { value: number }>,
): HpRow[] {
  if (!sheet || !hp.enabled) {
    return [];
  }
  const totalArmor = armorUsed(hp) && !hp.hitLocationsUsed;
  const locationArmor = armorUsed(hp) && hp.hitLocationsUsed;
  const rows: Omit<HpRow, 'unsaved'>[] = [];
  const apOf = (base: number, number: number | null) => {
    const ap = armorPoints(sheet, base, number);
    return { ap: ap.change, apTitle: armorTitle(base, ap) };
  };
  const noAp = { ap: null, apTitle: '' };
  if (hp.totalHpUsed && sheet.total) {
    rows.push({
      key: TOTAL_HP_KEY,
      name: 'Total HP',
      locationId: null,
      rolls: [],
      rollsTitle: '',
      ...sheet.total,
      ...(totalArmor ? apOf(sheet.totalAp ?? 0, null) : noAp),
    });
  }
  const table = hp.hitLocationsUsed ? tableOf(hp, sheet) : null;
  if (table) {
    const byId = new Map(sheet.locations.map((l) => [l.locationId, l]));
    for (const location of table.locations) {
      const l = location.id ? byId.get(location.id) : undefined;
      if (l) {
        rows.push({
          key: l.locationId,
          name: location.name,
          locationId: l.locationId,
          current: l.current,
          max: l.max,
          rolls: table.rolls.map((_, i) => rollsOf(location, i)),
          rollsTitle: table.rolls.length > 1 ? everyRoll(table, location) : '',
          ...(locationArmor ? apOf(l.ap ?? 0, location.number) : noAp),
        });
      }
    }
  }
  return rows.map((row) => {
    const edited = pending.get(row.key);
    return { ...row, current: edited?.value ?? row.current, unsaved: !!edited };
  });
}
