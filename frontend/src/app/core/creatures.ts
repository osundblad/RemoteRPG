import { madeKind } from './generator';
import {
  CampaignStat,
  CampaignTableProject,
  Creature,
  CreatureForm,
  HitPoints,
  SheetField,
  SheetInput,
} from './models';
import { sheetTable, withoutUnknownNames } from './sheet-yaml';

/** The longest name a creature may have, as the server allows: room is left for the number of its tokens. */
export const MAX_CREATURE_NAME = 40;
/** The most creatures a campaign's library holds, as the server allows. */
export const MAX_CREATURES = 200;

/** A name ending in a number, as tokens are numbered: "Orc 3". */
const NUMBERED = /^(.*\S)\s+\d+$/;
/** A range in a name, as the add form takes several NPCs at once: "Orc [2-5]", "Orc[!1-3]". */
const RANGE = /\s*\[!?\d+-\d+]\s*/;

/** A creature as the server sends it, its sheet's missing parts filled in as a sheet file read would have them. */
export function creatureFrom(raw: Creature): Creature {
  const sheet = (raw.sheet ?? {}) as Partial<SheetInput>;
  const hp = sheet.hp ?? { total: null, locations: {} };
  return {
    ...raw,
    size: raw.size ?? 1,
    imageId: raw.imageId ?? null,
    form: raw.form ?? null,
    sheet: {
      ...withoutNulls(sheet),
      stats: sheet.stats ?? {},
      skills: sheet.skills ?? {},
      hp: { ...withoutNulls(hp), total: hp.total ?? null, locations: hp.locations ?? {} },
    },
  };
}

/** The object without the keys whose value is null, as the server writes what a sheet file leaves out. */
function withoutNulls<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null)) as T;
}

/** Whether a name ends in a number, which a creature's may not: its tokens are numbered after it. */
export function endsInNumber(name: string): boolean {
  return NUMBERED.test(name.trim());
}

/** A sheet as the library keeps it: without experience, as the NPCs added from a creature start without any. */
export function creatureSheet(sheet: SheetInput): SheetInput {
  const fresh = { ...sheet };
  delete fresh.experience;
  delete fresh.heldExperience;
  return fresh;
}

/** The library name of a token: its name without its number ("Orc 3" is an Orc). */
export function libraryName(label: string): string {
  const name = label.trim();
  return NUMBERED.exec(name)?.[1] ?? name;
}

/** The creature a name typed in the add form names: without a range ("Orc [2-5]" names the Orc). */
export function typedCreatureName(label: string): string {
  return label.replace(RANGE, ' ').trim();
}

/** The creature of that name, ignoring case; undefined when the library has none. */
export function creatureNamed(creatures: readonly Creature[], name: string): Creature | undefined {
  const key = name.trim().toLowerCase();
  return key ? creatures.find((c) => c.name.toLowerCase() === key) : undefined;
}

/**
 * The creatures to offer for what is typed: those whose name holds it (ignoring case and a range), those starting
 * with it first; with nothing typed, all of them, those used lately first in the order they were used.
 */
export function creatureChoices(
  creatures: readonly Creature[],
  typed: string,
  recent: readonly string[] = [],
): Creature[] {
  const text = typedCreatureName(typed).toLowerCase();
  if (!text) {
    const rank = (c: Creature) => {
      const at = recent.indexOf(c.id ?? '');
      return at < 0 ? recent.length : at;
    };
    return [...creatures].sort((a, b) => rank(a) - rank(b) || byName(a, b));
  }
  return creatures
    .filter((c) => c.name.toLowerCase().includes(text))
    .sort(
      (a, b) =>
        Number(!a.name.toLowerCase().startsWith(text)) -
          Number(!b.name.toLowerCase().startsWith(text)) || byName(a, b),
    );
}

function byName(a: Creature, b: Creature): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

/** A creature's line in a list: "2×2 · HP 18 · 3 weapons", its size only when it is not 1. */
export function creatureSummary(creature: Creature): string {
  const parts: string[] = [];
  if (creature.size !== 1) {
    parts.push(creature.size === 0.5 ? '½ square' : `${creature.size}×${creature.size}`);
  }
  if (creature.form) {
    return [...parts, `rolls ${formLabel(creature.form.name)}`].join(' · ');
  }
  if (creature.sheet.hp.total !== null) {
    parts.push(`HP ${creature.sheet.hp.total}`);
  }
  const weapons = creature.sheet.weapons?.length ?? 0;
  if (weapons) {
    parts.push(`${weapons} weapon${weapons === 1 ? '' : 's'}`);
  }
  const skills = Object.keys(creature.sheet.skills).length;
  if (skills) {
    parts.push(`${skills} skill${skills === 1 ? '' : 's'}`);
  }
  return parts.join(' · ') || 'No sheet values';
}

/**
 * What of a creature's sheet the campaign no longer has, and a token made from it leaves out: a hit location table
 * of another name, stats it has no abbreviation for, hit locations its table lacks, attributes it does not have.
 */
export function creatureMisfits(
  sheet: SheetInput,
  stats: readonly CampaignStat[],
  hitPoints: HitPoints,
  fields: readonly SheetField[],
): string[] {
  const table = sheetTable(sheet, hitPoints);
  const known = withoutUnknownNames(table.sheet, stats, table.table?.locations ?? [], fields);
  return [...table.ignored, ...known.ignored];
}

/** An NPC form of a table project linked to the campaign, as the library offers it. */
export interface NpcForm {
  form: CreatureForm;
  /** The project's name. */
  project: string;
  /** The form's name without its extension: "orch normal". */
  label: string;
  /** The name the NPCs it makes get, when the form gives it as plain text ("Orch"); null when it rolls one. */
  rolledName: string | null;
}

/** The NPC forms of the campaign's table projects, in the projects' order (those gone are left out). */
export function npcForms(projects: readonly CampaignTableProject[]): NpcForm[] {
  return projects.flatMap((project) =>
    project.name === null
      ? []
      : project.forms
          .filter((f) => madeKind(f.name, f.content) === 'NPC')
          .map((f) => ({
            form: { projectId: project.id, name: f.name },
            project: project.name!,
            label: formLabel(f.name),
            rolledName: rolledName(f.content),
          })),
  );
}

/** A form's name without its extension: "orch normal.yaml" is "orch normal". */
export function formLabel(name: string): string {
  return name.replace(/\.[^./]+$/, '');
}

/** Whether the two name the same form. */
export function sameForm(a: CreatureForm | null, b: CreatureForm | null): boolean {
  return !!a && !!b && a.projectId === b.projectId && a.name === b.name;
}

/** The name a form gives on its own line ("name: Orch"), when it is plain text and not rolled. */
function rolledName(content: string): string | null {
  const line = /^name:[ \t]*(.*?)[ \t]*$/m.exec(content)?.[1] ?? '';
  const name = line.replace(/^(["'])(.*)\1$/, '$2').trim();
  return name && !/[$#{}[\]]/.test(name) ? name : null;
}

/**
 * The forms offered as rolled each time for what is typed: the NPC forms no creature of the library rolls, whose
 * label or rolled name holds the text (ignoring case and a range); all of them with nothing typed.
 */
export function formChoices(
  forms: readonly NpcForm[],
  creatures: readonly Creature[],
  typed: string,
): NpcForm[] {
  const text = typedCreatureName(typed).toLowerCase();
  return forms.filter(
    (f) =>
      !creatures.some((c) => sameForm(c.form, f.form)) &&
      (!text ||
        f.label.toLowerCase().includes(text) ||
        !!f.rolledName?.toLowerCase().includes(text)),
  );
}
