import { hasDice } from './creature-form';
import { madeKind } from './generator';
import { formLabels } from './form-labels';
import { tableNamed } from './hit-tables';
import { bodiesFor, LibraryBody } from './library-bodies';
import { MAX_TABLES } from './rules-limits';
import { Found, NAME_ORDER, search, SearchOptions } from './search';
import {
  CampaignStat,
  CampaignTableProject,
  Creature,
  HitPoints,
  SheetField,
  SheetInput,
  TableForm,
} from './models';
import { sheetFromYaml, sheetTable, withoutUnknownNames } from './sheet-yaml';

/** The longest name a creature may have, as the server allows: room is left for the number of its tokens. */
export const MAX_CREATURE_NAME = 40;
/** The most creatures a campaign's library holds, as the server allows. */
export const MAX_CREATURES = 200;

/** A name ending in a number, as tokens are numbered: "Orc 3". */
const NUMBERED = /^(.*\S)\s+\d+$/;
/** A range in a name, as the add form takes several NPCs at once: "Orc [2-5]", "Orc[!1-3]". */
const RANGE = /\s*\[!?\d+-\d+]\s*/;

/** A creature as the server sends it, with what it leaves out filled in. */
export function creatureFrom(raw: Creature): Creature {
  return {
    ...raw,
    form: raw.form ?? '',
    description: raw.description || null,
    size: raw.size ?? 1,
    imageId: raw.imageId ?? null,
    source: raw.source ?? null,
  };
}

/** Whether a name ends in a number, which a creature's may not: its tokens are numbered after it. */
export function endsInNumber(name: string): boolean {
  return NUMBERED.test(name.trim());
}

/** A sheet as the NPCs added from a creature get it: without experience, as they start without any. */
export function freshSheet(sheet: SheetInput): SheetInput {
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

/** A creature's form is a sheet in YAML, keeping its labels as an entry of its own, as this name says. */
const CREATURE_FORM = 'creature.yaml';

/**
 * The creatures to offer for what is typed (without a range), as {@link search} finds them: by their name, the one
 * their form gives or a label of their form, else by their form's text. With nothing typed, all of them, those used
 * lately first in the order they were used.
 */
export function creatureChoices(
  creatures: readonly Creature[],
  typed: string,
  recent: readonly string[] = [],
  options: SearchOptions = {},
): Found<Creature>[] {
  const text = typedCreatureName(typed);
  if (!text) {
    const rank = (c: Creature) => {
      const at = recent.indexOf(c.id ?? '');
      return at < 0 ? recent.length : at;
    };
    return [...creatures]
      .sort((a, b) => rank(a) - rank(b) || NAME_ORDER.compare(a.name, b.name))
      .map((item): Found<Creature> => ({ item, rank: 0, line: null }));
  }
  return search(
    creatures,
    text,
    {
      title: (c) => c.name,
      names: (c) => [c.name, rolledName(c.form)],
      labels: (c) => formLabels(CREATURE_FORM, c.form),
      text: (c) => c.form,
    },
    options,
  );
}

/**
 * What a creature's form gives, from rolls of it (its text itself when it has no dice): its NPCs' Total HP and number
 * of weapons, lowest to highest (no HP: none has any), its first NPC's number of skills and the name it rolls (when
 * it rolls one), what of its NPCs the campaign has no place for, the hit location table they name that the campaign
 * lacks, and why it can't be rolled.
 */
export interface CreatureSpread {
  hp: readonly [number, number] | null;
  weapons: readonly [number, number];
  skills: number;
  name: string | null;
  misfits: string[];
  table: MissingTable | null;
  problem: string | null;
}

/**
 * A hit location table a creature's NPCs name that the campaign does not have: the one a table project of the campaign
 * has of that name, which comes along with them, or none, as no project has it or the campaign has no room for it.
 */
export interface MissingTable {
  name: string;
  body: LibraryBody | null;
  /** A table project has it, but the campaign has as many tables as it may have: the NPCs use its first. */
  full: boolean;
}

/** The campaign's lists a creature's NPCs are made against. */
export interface SpreadContext {
  stats: readonly CampaignStat[];
  hitPoints: HitPoints;
  fields: readonly SheetField[];
  /**
   * The hit location tables of the campaign's table projects (and those that come with RemoteRPG's creatures), which
   * NPCs naming one the campaign lacks bring along; none when left out.
   */
  bodies?: readonly LibraryBody[];
}

/** How many times the lists roll a creature with dice, to show the range of its NPCs. */
export const SPREAD_ROLLS = 20;

/** What the rolls of a creature's form gave (see {@link CreatureSpread}); a roll that is no sheet is a problem. */
export function spreadOf(rolls: readonly string[], context: SpreadContext): CreatureSpread {
  const sheets: { sheet: SheetInput; name: string | null }[] = [];
  for (const text of rolls) {
    // A blank form is a creature without values yet, not a broken one.
    const read = sheetFromYaml(text.trim() ? text : '{}');
    if (!read.ok) {
      return { ...NO_SPREAD, problem: `It rolls no sheet: ${read.problems[0]}` };
    }
    sheets.push({ sheet: read.sheet, name: read.name });
  }
  if (!sheets.length) {
    return { ...NO_SPREAD, problem: 'It rolled nothing.' };
  }
  const range = (values: number[]): readonly [number, number] => [
    Math.min(...values),
    Math.max(...values),
  ];
  const hp = sheets.flatMap((s) => (s.sheet.hp.total === null ? [] : [s.sheet.hp.total]));
  const first = sheets[0].sheet;
  return {
    hp: hp.length ? range(hp) : null,
    weapons: range(sheets.map((s) => s.sheet.weapons?.length ?? 0)),
    skills: Object.keys(first.skills).length,
    name: sheets[0].name,
    ...creatureMisfits(first, context),
    problem: null,
  };
}

const NO_SPREAD: CreatureSpread = {
  hp: null,
  weapons: [0, 0],
  skills: 0,
  name: null,
  misfits: [],
  table: null,
  problem: null,
};

/** The spread of a creature whose form can't be rolled, and why. */
export function failedSpread(problem: string): CreatureSpread {
  return { ...NO_SPREAD, problem };
}

/** A range as a list shows it: "9–14", or "12" when both ends are the same. */
export function rangeText(range: readonly [number, number]): string {
  return range[0] === range[1] ? String(range[0]) : `${range[0]}–${range[1]}`;
}

/**
 * A creature's line in a list: "2×2 · HP 9–14 · 1–2 weapons", its size only when it is not 1; "rolled each time" for
 * one with dice whose rolls are not back yet.
 */
export function creatureSummary(creature: Creature, spread: CreatureSpread | undefined): string {
  const parts: string[] = [];
  if (creature.size !== 1) {
    parts.push(creature.size === 0.5 ? '½ square' : `${creature.size}×${creature.size}`);
  }
  if (!spread || spread.problem) {
    return [...parts, ...(hasDice(creature.form) ? ['rolled each time'] : [])].join(' · ');
  }
  if (spread.hp) {
    parts.push(`HP ${rangeText(spread.hp)}`);
  }
  if (spread.weapons[1]) {
    parts.push(`${rangeText(spread.weapons)} weapon${spread.weapons[1] === 1 ? '' : 's'}`);
  }
  if (spread.skills && !hasDice(creature.form)) {
    parts.push(`${spread.skills} skill${spread.skills === 1 ? '' : 's'}`);
  }
  return parts.join(' · ') || 'No sheet values';
}

/**
 * What of a creature's sheet the campaign does not have, and a token made from it leaves out ({@code misfits}): stats
 * it has no abbreviation for, hit locations its table lacks, attributes it does not have; and the hit location table it
 * names that the campaign lacks ({@code table}). A table a table project has comes along (see {@link bodiesFor}), and
 * the hit locations are those of that table; else they are those of the campaign's first, which the NPCs then use.
 */
export function creatureMisfits(
  sheet: SheetInput,
  context: SpreadContext,
): { misfits: string[]; table: MissingTable | null } {
  const { stats, hitPoints, fields } = context;
  const name = sheet.hp.table?.trim() ?? '';
  const missing = !!name && !tableNamed(hitPoints, name);
  const brought = missing ? bodiesFor([name], hitPoints, context.bodies ?? []) : null;
  const body = brought?.bring[0] ?? null;
  const table = body ? { sheet, table: body.table } : sheetTable(sheet, hitPoints);
  const known = withoutUnknownNames(table.sheet, stats, table.table?.locations ?? [], fields);
  return {
    misfits: known.ignored,
    table: missing ? { name, body, full: !!brought?.full.length } : null,
  };
}

/**
 * What of a creature's NPCs the campaign has no place for, in words, empty when they fit: the hit location table they
 * name when it does not come along, and why, then the rest ("table Kentaurer (no table project of this campaign has
 * it); LUCK (not in this campaign)").
 */
export function leftOutText(spread: Pick<CreatureSpread, 'misfits' | 'table'>): string {
  const rest = spread.misfits.length ? `${spread.misfits.join(', ')} (not in this campaign)` : '';
  return [tableLeftOut(spread.table), rest].filter((part) => !!part).join('; ');
}

/**
 * The hit location table NPCs name that does not come along, and why ("table Kentaurer (no table project of this
 * campaign has it)"); empty when the campaign has it or it comes along.
 */
export function tableLeftOut(table: MissingTable | null): string {
  if (!table || table.body) {
    return '';
  }
  const why = table.full
    ? `the campaign has ${MAX_TABLES} hit location tables`
    : 'no table project of this campaign has it';
  return `table ${table.name} (${why})`;
}

/**
 * Where the hit location table NPCs name comes from: "The hit location table Kentaurer comes from Drakar & Demoner";
 * empty when none comes along.
 */
export function tableComesText(table: MissingTable | null): string {
  return table?.body
    ? `The hit location table ${table.body.table.name.trim()} comes from ${table.body.project}`
    : '';
}

/** An NPC form of a table project linked to the campaign, as the library offers it. */
export interface NpcForm {
  form: TableForm;
  /** The project's name. */
  project: string;
  /** The form's name without its extension: "orch normal". */
  label: string;
  /** The name the NPCs it makes get, when the form gives it as plain text ("Orch"); null when it rolls one. */
  rolledName: string | null;
  /** The form's text, which Copy to campaign copies. */
  content: string;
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
            content: f.content,
          })),
  );
}

/** A form's name without its extension: "orch normal.yaml" is "orch normal". */
export function formLabel(name: string): string {
  return name.replace(/\.[^./]+$/, '');
}

/** Whether the two name the same form. */
export function sameForm(a: TableForm | null, b: TableForm | null): boolean {
  return !!a && !!b && a.projectId === b.projectId && a.name === b.name;
}

/** The name a form gives on its own line ("name: Orch"), when it is plain text and not rolled. */
export function rolledName(content: string): string | null {
  const line = /^name:[ \t]*(.*?)[ \t]*$/m.exec(content)?.[1] ?? '';
  const name = line.replace(/^(["'])(.*)\1$/, '$2').trim();
  return name && !/[$#{}[\]]/.test(name) ? name : null;
}

/** What a list calls a table project's form: the name it gives its NPCs, else the form's name. */
export function formTitle(form: NpcForm): string {
  return form.rolledName ?? form.label;
}

/**
 * The table projects' forms offered for what is typed (without a range), as {@link search} finds them: by their name,
 * the one they give or a label, else by their text; all of them with nothing typed, by {@link formTitle}.
 */
export function formChoices(
  forms: readonly NpcForm[],
  typed: string,
  options: SearchOptions = {},
): Found<NpcForm>[] {
  return search(
    forms,
    typedCreatureName(typed),
    {
      title: formTitle,
      names: (f) => [f.label, f.rolledName],
      labels: (f) => formLabels(f.form.name, f.content),
      text: (f) => f.content,
    },
    options,
  );
}

/** The creature of the library copied from the form, if any (the first). */
export function copyOf(form: NpcForm, creatures: readonly Creature[]): Creature | undefined {
  return creatures.find((c) => sameForm(c.source, form.form));
}
