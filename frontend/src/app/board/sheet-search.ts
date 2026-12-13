import { effectiveSkill, effectiveStat } from '../core/gear';
import { CampaignStat, CharacterSheet, Resource, ResourceAmount } from '../core/models';

/** A stat, resource or skill to search for in the PC/NPC list; {@code label} is how completion offers it. */
export type SheetSearchEntry =
  | { kind: 'stat'; statId: string; label: string; keys: string[] }
  | { kind: 'resource'; id: string; label: string; keys: string[] }
  | { kind: 'skill'; name: string; label: string; keys: string[] };

function key(text: string): string {
  return text.trim().toLocaleLowerCase();
}

/**
 * The campaign's stats, as e.g. "Strength (STR)", then its resources, then every skill on the sheets, each name once
 * ignoring case.
 */
export function sheetSearchEntries(
  stats: readonly CampaignStat[],
  sheets: readonly CharacterSheet[],
  resources: readonly Resource[] = [],
): SheetSearchEntry[] {
  const entries: SheetSearchEntry[] = [];
  for (const s of stats) {
    if (s.id) {
      const label = `${s.name} (${s.abbreviation})`;
      entries.push({
        kind: 'stat',
        statId: s.id,
        label,
        keys: [key(s.name), key(s.abbreviation), key(label)],
      });
    }
  }
  for (const r of resources) {
    if (r.id) {
      entries.push({ kind: 'resource', id: r.id, label: r.name, keys: [key(r.name)] });
    }
  }
  const skills = new Map<string, string>();
  for (const sheet of sheets) {
    for (const skill of sheet.skills) {
      const k = key(skill.name);
      if (!skills.has(k)) {
        skills.set(k, skill.name);
      }
    }
  }
  [...skills.entries()]
    .sort(([, a], [, b]) => a.localeCompare(b))
    .forEach(([k, name]) => entries.push({ kind: 'skill', name, label: name, keys: [k] }));
  return entries;
}

/**
 * The entries the query matches, ignoring case: those it names exactly (name, abbreviation or label) if any, else
 * those with the query anywhere in a name or abbreviation. An empty query matches nothing.
 */
export function matchSheetSearch(
  entries: readonly SheetSearchEntry[],
  query: string,
): SheetSearchEntry[] {
  const q = key(query);
  if (!q) {
    return [];
  }
  const exact = entries.filter((e) => e.keys.includes(q));
  return exact.length ? exact : entries.filter((e) => e.keys.some((k) => k.includes(q)));
}

/**
 * The sheet's value for the entry, a stat with its temporary modifier, and stats and skills with the gear that is
 * on; or null when the character does not have that stat or skill, and for a resource, which {@link sheetAmount}
 * gives.
 */
export function sheetValue(
  sheet: CharacterSheet | undefined,
  entry: SheetSearchEntry,
): number | null {
  if (!sheet) {
    return null;
  }
  if (entry.kind === 'stat') {
    const stat = sheet.stats.find((s) => s.statId === entry.statId);
    return stat ? effectiveStat(sheet, stat) : null;
  }
  if (entry.kind === 'resource') {
    return null;
  }
  const name = key(entry.name);
  const skill = sheet.skills.find((s) => key(s.name) === name);
  return skill ? effectiveSkill(sheet, skill) : null;
}

/** How much of the entry's resource the sheet's character has; null when it has none or the entry is no resource. */
export function sheetAmount(
  sheet: Pick<CharacterSheet, 'resources'> | undefined,
  entry: SheetSearchEntry,
): ResourceAmount | null {
  if (entry.kind !== 'resource') {
    return null;
  }
  return sheet?.resources?.find((r) => r.id === entry.id) ?? null;
}
