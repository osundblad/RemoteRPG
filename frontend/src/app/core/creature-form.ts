import { Document, isMap, isNode, isScalar, Pair, Scalar, visit, YAMLMap } from 'yaml';
import type { DraftContext, SheetDraft, SkillDraft } from '../board/panels/sheet/sheet-draft';
import { gearFromInput, gearToInput } from './gear';
import { gearEntry, gearValues } from './gear-yaml';
import { tableNamed } from './hit-tables';
import { CharacterSheet, Gear, HitLocation, HitLocationTable } from './models';
import { LONGEST_NAME, textOf, tooLongName } from './plain-values';
import { lookOf, SheetLook } from './sheet-yaml';
import {
  keyText,
  readYamlMap,
  TOO_DEEP,
  WRITTEN_NUMBERS,
  WrittenNumber,
  yamlDocument,
  yamlProblems,
} from './yaml-map';

/**
 * A library creature's form: a sheet file in the generator's form syntax, rolled anew for each NPC added from it. Any
 * value may be a number, as in a sheet file, or {@code ${...}}: dice ({@code ${3T6}}), a formula, or a roll kept for
 * the values below ({@code ${fys=3T6}}, used as {@code $fys}); {@code $[table]} rolls a table of the campaign's table
 * projects. A form without either gives the same NPC every time. The creature's name, look and description are fields
 * of its own, so the form has no {@code type}, {@code name}, {@code size}, {@code color}, {@code picture} or plain
 * {@code description}: a name or description that rolls stays in it.
 *
 * Edit sheet shows a form in the board's sheet form, whose cells then take dice: this module reads the form into the
 * sheet form's values, saying which can only be changed in the text, and writes what the sheet form changed back into
 * the text, keeping its comments, its order and what it rolls.
 */

/** The longest form text a creature may have (the server's limit too). */
export const MAX_FORM_LENGTH = 20_000;

/** Why a value can't be changed in the sheet form. */
export const FORMULA_LOCK = 'A formula: change it in the text';
export const TABLE_LOCK = 'Rolled from a table: change it in the text';
export const TEXT_LOCK = 'Change it in the text';

/** Whether the form rolls anything: dice, a formula or a table. */
export function hasDice(form: string): boolean {
  return /\$[{[]/.test(form);
}

/** Whether the form gives its NPCs a name of its own (one that rolls, as a creature's form keeps no other). */
export function rollsName(form: string): boolean {
  return /^name[ \t]*:/m.test(form);
}

/** A {@code ${...}} or {@code $[...]} of a form, and whether it is a table rolled on a line of its own. */
interface FormToken {
  text: string;
  table: boolean;
  line: boolean;
}

/** A form with its tokens replaced by names YAML reads as plain words, so it can be read as a sheet file. */
interface Masked {
  text: string;
  tokens: FormToken[];
}

const PLACEHOLDER = /__rrpg(\d+)__/;
const USES_PLACEHOLDER = 'The text has __rrpg in it, which the sheet form uses itself.';

/**
 * The form with each {@code ${...}} and {@code $[...]} replaced by a placeholder, or why it can't be: one not ended,
 * or one over several lines. A table on a line of its own, which rolls entries into the map it is in, becomes a key.
 */
function mask(text: string): Masked | { problem: string } {
  if (text.includes('__rrpg')) {
    return { problem: USES_PLACEHOLDER };
  }
  const tokens: FormToken[] = [];
  let out = '';
  let i = 0;
  let blank = true; // nothing but blanks on the line so far
  while (i < text.length) {
    const open = text[i] === '$' ? text[i + 1] : '';
    if (open !== '{' && open !== '[') {
      blank = text[i] === '\n' || (blank && !text[i].trim());
      out += text[i++];
      continue;
    }
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let j = i + 1;
    for (; j < text.length; j++) {
      if (text[j] === open) {
        depth++;
      } else if (text[j] === close && --depth === 0) {
        break;
      }
    }
    const token = text.slice(i, j + 1);
    if (j >= text.length || token.includes('\n')) {
      return {
        problem: `Line ${lineOf(text, i)}: $${open} has no ${close} to end it on its line.`,
      };
    }
    // The rest of a line is looked at once at most: a line may have very many tokens.
    const line = open === '[' && blank && nothingFrom(text, j + 1);
    blank = false;
    out += `__rrpg${tokens.length}__${line ? ':' : ''}`;
    tokens.push({ text: token, table: open === '[', line });
    i = j + 1;
  }
  return { text: out, tokens };
}

/** Whether the line has nothing but blanks and a comment from {@code index} on. */
function nothingFrom(text: string, index: number): boolean {
  const end = text.indexOf('\n', index);
  const rest = text.slice(index, end === -1 ? text.length : end);
  const comment = rest.search(/(^|\s)#/);
  return !(comment === -1 ? rest : rest.slice(0, comment)).trim();
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

/** The text with the placeholders put back as the form had them (a table's own line without the colon it got, but with the blanks before its
 * comment). */
function unmask(text: string, tokens: readonly FormToken[]): string {
  return text.replace(/__rrpg(\d+)__(:[ \t]*)?/g, (all, n: string, colon: string | undefined) => {
    const token = tokens[Number(n)];
    if (!token) {
      return all;
    }
    return token.text + (token.line ? (colon ?? '').slice(1) : (colon ?? ''));
  });
}

/** A value of the form as a cell of the sheet form shows it: its text, why it is locked, and a roll kept as $name. */
interface Cell {
  text: string;
  lock?: string;
  assign?: string;
}

/** {@code fys=3T6}: a roll kept under a name for the values below; not {@code ==}. */
const ASSIGNMENT = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*=(?!=)([\s\S]*)$/u;

function cellOf(node: unknown, tokens: readonly FormToken[]): Cell {
  if (node == null) {
    return { text: '' };
  }
  if (!isScalar(node)) {
    return { text: unmask(String(node), tokens), lock: TEXT_LOCK };
  }
  const value = node.value;
  if (value == null) {
    return { text: '' };
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return { text: node.source ?? String(value) };
  }
  const text = String(value);
  const only = /^__rrpg(\d+)__$/.exec(text.trim());
  if (only) {
    const token = tokens[Number(only[1])];
    if (token.table) {
      return { text: token.text, lock: TABLE_LOCK };
    }
    const inner = token.text.slice(2, -1);
    const assignment = ASSIGNMENT.exec(inner);
    const expression = (assignment ? assignment[2] : inner).trim();
    return {
      text: expression,
      ...(expression.includes('$') ? { lock: FORMULA_LOCK } : {}),
      ...(assignment ? { assign: assignment[1] } : {}),
    };
  }
  return PLACEHOLDER.test(text) ? { text: unmask(text, tokens), lock: TEXT_LOCK } : { text };
}

/**
 * What a cell typed in the sheet form writes into the form: nothing when empty, a whole number as it is, anything else
 * as {@code ${...}} (added to the tokens, as a placeholder). A value kept under a name for the values below keeps it,
 * a number too ({@code ${sty=12}}), so they still find it.
 */
function written(typed: string, before: Cell | undefined, tokens: FormToken[]): unknown {
  const text = typed.trim();
  if (!text) {
    return null;
  }
  if (/^\d+$/.test(text) && !before?.assign) {
    return Number(text);
  }
  let expression = text.startsWith('${') && text.endsWith('}') ? text.slice(2, -1) : text;
  if (before?.assign && !ASSIGNMENT.test(expression)) {
    expression = `${before.assign}=${expression}`;
  }
  tokens.push({ text: `\${${expression}}`, table: false, line: false });
  return `__rrpg${tokens.length - 1}__`;
}

/** The form read for the sheet form: its values, what can't be changed there, and what it rolls into its gear. */
export interface FormSheet {
  ok: true;
  draft: SheetDraft;
  /** Why a value can only be changed in the text, by the cell: stats.id, total, totalAp, locations.id, ... */
  locks: ReadonlyMap<string, string>;
  /** The entries of the gear and the weapons that roll, as written: shown, and kept as they are. */
  rolledGear: string[];
  rolledWeapons: string[];
  /** A sheet with the Total HP and hit locations the form has, so the sheet form shows those it does not track too. */
  sheet: CharacterSheet;
}

/** Reading a form for the sheet form: what it gives, or why the sheet form can't show it. */
export type FormRead = FormSheet | { ok: false; problem: string };

/** The read form with what writing back needs. */
interface Reading extends FormSheet {
  doc: Document;
  tokens: FormToken[];
  cells: Map<string, Cell>;
  skillCells: Map<number, Cell>;
  table: HitLocationTable | null;
}

/** The campaign's stats, hit points and attributes the form is read against, as the sheet form's values are. */
export type FormContext = Pick<DraftContext, 'stats' | 'hitPoints' | 'fields'>;

/** The form read into the sheet form's values (empty where it has none), or why it can't be. */
export function formSheet(form: string, context: FormContext): FormRead {
  const read = readForm(form, context);
  if (!read.ok) {
    return read;
  }
  const { ok, draft, locks, rolledGear, rolledWeapons, sheet } = read;
  return { ok, draft, locks, rolledGear, rolledWeapons, sheet };
}

/**
 * The hit location table a form names ({@code hp: table: Kentaurer}), as plain text; empty when it names none or the
 * form cannot be read. A name the form rolls is not plain text, and no table is named after it.
 */
export function formTableName(form: string): string {
  const masked = mask(form);
  if ('problem' in masked) {
    return '';
  }
  const doc = parse(masked.text);
  if (!(doc instanceof Document)) {
    return '';
  }
  const cell = cellOf(mapAt(doc.contents as YAMLMap, 'hp')?.get('table', true), masked.tokens);
  return cell.lock ? '' : cell.text.trim();
}

/** Whether a value or name of the document reads as a placeholder the masked {@code text} does not have there. */
function writesPlaceholder(doc: Document, text: string): boolean {
  const all = (of: string) => of.match(/__rrpg\d+__/g)?.join() ?? '';
  let found = false;
  visit(doc, {
    Scalar: (_, node) => {
      found =
        typeof node.value === 'string' &&
        node.value.includes('__rrpg') &&
        !!node.range &&
        // The node's own text may have others first, in a comment beside its {@code |}.
        !all(text.slice(node.range[0], node.range[1])).endsWith(all(node.value));
      return found ? visit.BREAK : undefined;
    },
  });
  return found;
}

/** The form's text as a document whose content is a map, or why it cannot be read. */
function parse(text: string): Document | { problem: string } {
  const doc = yamlDocument(text, (tags) => [...tags, WRITTEN_NUMBERS]);
  if (!doc) {
    return { problem: TOO_DEEP };
  }
  const problems = yamlProblems(doc, text);
  if (problems) {
    return { problem: problems[0] };
  }
  if (writesPlaceholder(doc, text)) {
    return { problem: USES_PLACEHOLDER };
  }
  if (doc.contents == null || (isScalar(doc.contents) && doc.contents.value == null)) {
    doc.contents = new YAMLMap();
  }
  if (!isMap(doc.contents)) {
    return { problem: 'The text is no sheet: it should be a list of entries such as stats:.' };
  }
  keepCommentLines(doc, text);
  return doc;
}

/**
 * Puts a comment line that follows an entry without a value (`Smyga:`) above the next entry, as the text has it: the
 * yaml library keeps it as the empty value's own comment, which it would write on the entry's line. A comment on the
 * entry's own line stays there; the blank lines around the comment are read from the text.
 */
function keepCommentLines(doc: Document, text: string): void {
  visit(doc, {
    Map(_, map) {
      map.items.forEach((pair, i) => {
        const value = pair.value;
        if (!isScalar(value) || value.value != null || !value.comment || !value.range) {
          return;
        }
        const between = text.slice(value.range[0], value.range[2]);
        const before = between.slice(0, Math.max(between.indexOf('#'), 0));
        if (!before.includes('\n')) {
          return;
        }
        const comment = value.comment;
        value.comment = undefined;
        const next = map.items[i + 1]?.key;
        if (isNode(next)) {
          const node = next;
          const blankAfter = /^\n[ \t]*\n/.test(text.slice(value.range[2]));
          node.commentBefore = node.commentBefore
            ? `${comment}${blankAfter ? '\n' : ''}\n${node.commentBefore}`
            : comment;
          node.spaceBefore = /\n[ \t]*\n/.test(before);
        } else {
          map.comment = map.comment ? `${comment}\n${map.comment}` : comment;
        }
      });
    },
  });
}

function readForm(form: string, context: FormContext): Reading | { ok: false; problem: string } {
  const masked = mask(form);
  if ('problem' in masked) {
    return { ok: false, problem: masked.problem };
  }
  const doc = parse(masked.text);
  if (!(doc instanceof Document)) {
    return { ok: false, problem: doc.problem };
  }
  const { tokens } = masked;
  const cells = new Map<string, Cell>();
  const locks = new Map<string, string>();
  const take = (key: string, node: unknown): string => {
    const cell = cellOf(node, tokens);
    cells.set(key, cell);
    if (cell.lock) {
      locks.set(key, cell.lock);
    }
    return cell.text;
  };
  const top = doc.contents as YAMLMap;

  const statsNode = mapAt(top, 'stats');
  const stats: Record<string, string> = {};
  for (const stat of context.stats.filter((s) => s.id)) {
    stats[stat.id!] = take(
      `stats.${stat.id}`,
      pairOf(statsNode, sameText(stat.abbreviation))?.value,
    );
  }

  const skillCells = new Map<number, Cell>();
  const skills: SkillDraft[] = (mapAt(top, 'skills')?.items ?? []).map((pair, i) => {
    const name = keyText(pair.key);
    const rolled = PLACEHOLDER.test(name);
    const valueNode = isMap(pair.value) ? pair.value.get('value', true) : pair.value;
    const cell = cellOf(valueNode, tokens);
    skillCells.set(i, cell);
    const line = rolled && tokens[Number(PLACEHOLDER.exec(name)![1])].line;
    const valueLock = line ? TABLE_LOCK : cell.lock;
    return {
      name: rolled ? unmask(name, tokens) : name,
      value: line ? '' : cell.text,
      experience: '',
      held: '',
      origin: i,
      ...(rolled ? { nameLock: TABLE_LOCK } : {}),
      ...(valueLock ? { valueLock } : {}),
    };
  });

  const hp = mapAt(top, 'hp');
  const total = take('total', hp?.get('total', true));
  const totalAp = take('totalAp', hp?.get('ap', true));
  const tableName = hp ? plainText(hp.get('table', true)) : '';
  const table = tableNamed(context.hitPoints, tableName) ?? context.hitPoints.tables[0] ?? null;
  if (tableName && !tableNamed(context.hitPoints, tableName)) {
    locks.set('table', TEXT_LOCK);
  }
  const locationsNode = hp ? mapAt(hp, 'locations') : null;
  const locations: Record<string, string> = {};
  const locationAp: Record<string, string> = {};
  const sheetLocations: CharacterSheet['locations'] = [];
  for (const location of (table?.locations ?? []).filter((l) => l.id)) {
    const entry = pairOf(locationsNode, locationKey(location))?.value;
    if (entry !== undefined) {
      sheetLocations.push({ locationId: location.id!, max: 0, current: 0 });
    }
    locations[location.id!] = take(
      `locations.${location.id}`,
      isMap(entry) ? entry.get('hp', true) : entry,
    );
    locationAp[location.id!] = take(
      `locationAp.${location.id}`,
      isMap(entry) ? entry.get('ap', true) : undefined,
    );
  }

  const fieldsNode = mapAt(top, 'attributes') ?? mapAt(top, 'fields');
  const fields: Record<string, string> = {};
  for (const field of context.fields ?? []) {
    const text = take(`fields.${field.key}`, pairOf(fieldsNode, sameText(field.key))?.value);
    if (text) {
      fields[field.key] = text;
    }
  }

  const gear: Record<'gear' | 'weapons', Gear[]> = { gear: [], weapons: [] };
  const rolled: Record<'gear' | 'weapons', string[]> = { gear: [], weapons: [] };
  for (const what of ['gear', 'weapons'] as const) {
    (mapAt(top, what)?.items ?? []).forEach((pair, i) => {
      const source = sourceOf(pair, masked.text);
      const entries = PLACEHOLDER.test(source)
        ? []
        : gearValues({ [keyText(pair.key)]: nodeValue(pair.value) }, [], what === 'weapons');
      if (entries.length === 1) {
        const item = gearFromInput(entries[0], context.stats, true, what === 'weapons');
        gear[what].push({ ...item, id: `form-${what}-${i}` });
      } else {
        rolled[what].push(unmask(source, tokens).trim());
      }
    });
  }

  const draft: SheetDraft = {
    stats,
    skills,
    total,
    locations,
    totalAp,
    locationAp,
    gear: gear.gear,
    weapons: gear.weapons,
    tableId: table?.id ?? null,
    description: take('description', top.get('description', true)),
    fields,
  };
  const sheet: CharacterSheet = {
    characterId: 'form',
    tokenIds: [],
    stats: [],
    skills: [],
    total: hp?.has('total') ? { max: 0, current: 0 } : null,
    locations: sheetLocations,
    tableId: table?.id ?? null,
  };
  return {
    ok: true,
    draft,
    locks,
    rolledGear: rolled.gear,
    rolledWeapons: rolled.weapons,
    sheet,
    doc,
    tokens,
    cells,
    skillCells,
    table,
  };
}

/**
 * The form with the sheet form's values written into it: only what changed is written, a cell that takes a roll kept
 * under a name keeps the name, and what the sheet form can't show (comments, the order, what rolls, entries the
 * campaign has no stat for) stays as it was. A form the sheet form can't show is given back as it is.
 */
export function formWithDraft(form: string, after: SheetDraft, context: FormContext): string {
  const read = readForm(form, context);
  if (!read.ok) {
    return form;
  }
  const { doc, cells, locks, draft: before } = read;
  const tokens = [...read.tokens];
  const top = doc.contents as YAMLMap;
  let changed = false;
  const value = (key: string, typed: string) => written(typed, cells.get(key), tokens);
  const differs = (key: string, a: string, b: string) => a !== b && !locks.has(key);

  for (const stat of context.stats.filter((s) => s.id)) {
    const key = `stats.${stat.id}`;
    if (differs(key, before.stats[stat.id!] ?? '', after.stats[stat.id!] ?? '')) {
      setPair(
        doc,
        mapIn(doc, top, 'stats'),
        sameText(stat.abbreviation),
        stat.abbreviation,
        value(key, after.stats[stat.id!] ?? ''),
      );
      changed = true;
    }
  }

  if (skillsChanged(before.skills, after.skills)) {
    writeSkills(doc, top, read, after.skills, tokens);
    changed = true;
  }

  if (differs('total', before.total, after.total)) {
    setPair(doc, mapIn(doc, top, 'hp'), sameText('total'), 'total', value('total', after.total));
    changed = true;
  }
  if (differs('totalAp', before.totalAp, after.totalAp)) {
    setPair(doc, mapIn(doc, top, 'hp'), sameText('ap'), 'ap', value('totalAp', after.totalAp));
    changed = true;
  }
  if (before.tableId !== after.tableId && !locks.has('table')) {
    writeTable(doc, top, after, context, tokens);
    changed = true;
  } else {
    for (const location of (read.table?.locations ?? []).filter((l) => l.id)) {
      for (const [what, field] of [
        ['locations', 'hp'],
        ['locationAp', 'ap'],
      ] as const) {
        const key = `${what}.${location.id}`;
        const typed = after[what][location.id!] ?? '';
        if (differs(key, before[what][location.id!] ?? '', typed)) {
          writeLocation(doc, top, location, field, value(key, typed));
          changed = true;
        }
      }
    }
  }

  for (const field of context.fields ?? []) {
    const key = `fields.${field.key}`;
    const typed = after.fields[field.key] ?? '';
    if (differs(key, before.fields[field.key] ?? '', typed)) {
      const node = mapAt(top, 'attributes')
        ? 'attributes'
        : mapAt(top, 'fields')
          ? 'fields'
          : 'attributes';
      setPair(doc, mapIn(doc, top, node), sameText(field.key), field.key, attributeWritten(typed));
      changed = true;
    }
  }

  if (differs('description', before.description, after.description)) {
    const text = after.description.trim();
    setPair(doc, top, sameText('description'), 'description', text || null);
    changed = true;
  }

  for (const what of ['gear', 'weapons'] as const) {
    if (JSON.stringify(before[what]) !== JSON.stringify(after[what])) {
      writeGear(doc, top, what, after[what], context);
      changed = true;
    }
  }

  if (!changed) {
    return form;
  }
  keepWrittenNumbers(doc);
  return unmask(doc.toString({ nullStr: '', lineWidth: 0 }), tokens);
}

function skillsChanged(before: readonly SkillDraft[], after: readonly SkillDraft[]): boolean {
  return (
    before.length !== after.length ||
    after.some((s, i) => {
      const b = before[i];
      return s.origin !== b.origin || s.name !== b.name || s.value !== b.value;
    })
  );
}

/**
 * The skills as the sheet form has them: the entries it kept, changed where it changed them, then the new ones. The
 * comment above an entry taken away (a group's name) moves to the entry after it.
 */
function writeSkills(
  doc: Document,
  top: YAMLMap,
  read: Reading,
  after: readonly SkillDraft[],
  tokens: FormToken[],
): void {
  const map = mapIn(doc, top, 'skills');
  const old = [...map.items];
  const kept = new Map(after.filter((s) => s.origin !== undefined).map((s) => [s.origin!, s]));
  const items: Pair[] = [];
  let comment: string | null = null;
  old.forEach((pair, i) => {
    const row = kept.get(i);
    const key = pair.key as Scalar | null;
    if (!row) {
      comment = [comment, key?.commentBefore].filter(Boolean).join('\n') || null;
      return;
    }
    const before = read.draft.skills.find((s) => s.origin === i)!;
    let next = pair;
    if (row.name !== before.name || row.value !== before.value) {
      const name = row.nameLock ? pair.key : doc.createNode(row.name.trim());
      const value = row.valueLock
        ? pair.value
        : withComment(
            skillValue(doc, pair.value, written(row.value, read.skillCells.get(i), tokens)),
            pair.value,
          );
      next = new Pair(name, value);
      if (isScalar(next.key) && key?.commentBefore && next.key !== key) {
        next.key.commentBefore = key.commentBefore;
        next.key.spaceBefore = key.spaceBefore;
      }
    }
    if (comment && isScalar(next.key)) {
      next.key.commentBefore = [comment, next.key.commentBefore].filter(Boolean).join('\n');
      comment = null;
    }
    items.push(next);
  });
  for (const row of after.filter((s) => s.origin === undefined && s.name.trim())) {
    items.push(
      new Pair(doc.createNode(row.name.trim()), toNode(doc, written(row.value, undefined, tokens))),
    );
  }
  map.items = items;
}

/** A skill's value as written: in a map ({@code { value: 40, ... }}) when it was one, else on its own. */
function skillValue(doc: Document, old: unknown, value: unknown): unknown {
  if (isMap(old)) {
    const map = old.clone() as YAMLMap;
    map.set('value', toNode(doc, value));
    return map;
  }
  return toNode(doc, value);
}

/** Another hit location table chosen: named (unless it is the campaign's first) and its locations written anew. */
function writeTable(
  doc: Document,
  top: YAMLMap,
  after: SheetDraft,
  context: FormContext,
  tokens: FormToken[],
): void {
  const hp = mapIn(doc, top, 'hp');
  const table = context.hitPoints.tables.find((t) => t.id === after.tableId) ?? null;
  if (!table || table === context.hitPoints.tables[0]) {
    hp.delete('table');
  } else {
    setPair(doc, hp, sameText('table'), 'table', table.name);
  }
  const locations = new YAMLMap();
  (table?.locations ?? [])
    .filter((l) => l.id)
    .forEach((l, i) => {
      const hpValue = written(after.locations[l.id!] ?? '', undefined, tokens);
      const ap = written(after.locationAp[l.id!] ?? '', undefined, tokens);
      if (hpValue === null && ap === null) {
        return;
      }
      const entry = new YAMLMap();
      entry.set('name', l.name);
      entry.set('hp', toNode(doc, hpValue));
      if (ap !== null) {
        entry.set('ap', toNode(doc, ap));
      }
      locations.items.push(new Pair(doc.createNode(l.number ?? i + 1), entry));
    });
  if (locations.items.length) {
    hp.set('locations', locations);
  } else {
    hp.delete('locations');
  }
}

/** A hit location's max HP or armor points: in its entry, made when it has none. */
function writeLocation(
  doc: Document,
  top: YAMLMap,
  location: HitLocation,
  field: 'hp' | 'ap',
  value: unknown,
): void {
  const locations = mapIn(doc, mapIn(doc, top, 'hp'), 'locations');
  const pair = pairOf(locations, locationKey(location));
  if (pair && isMap(pair.value)) {
    setPair(doc, pair.value, sameText(field), field, value);
    return;
  }
  const entry = new YAMLMap();
  entry.set('name', location.name);
  // An entry of only its HP (7: 5) keeps them when its armor is written.
  entry.set('hp', field === 'hp' ? toNode(doc, value) : (pair?.value ?? null));
  if (field === 'ap') {
    entry.set('ap', toNode(doc, value));
  }
  if (pair) {
    pair.value = entry;
  } else {
    locations.items.push(new Pair(doc.createNode(location.number ?? location.name), entry));
  }
}

/**
 * The gear or weapons as the sheet form has them, by the entries the form read: changed ones written anew on one
 * line, those taken away left out, those that roll kept where they are, and new ones at the end.
 */
function writeGear(
  doc: Document,
  top: YAMLMap,
  what: 'gear' | 'weapons',
  after: readonly Gear[],
  context: FormContext,
): void {
  const map = mapIn(doc, top, what);
  const byId = new Map(after.map((g) => [g.id, g]));
  const entry = (g: Gear) => {
    const [name, value] = gearEntry(gearToInput(g, context.stats, true));
    const node = doc.createNode(value);
    if (isMap(node)) {
      node.flow = true;
    }
    return new Pair(doc.createNode(name), node);
  };
  const items: Pair[] = [];
  map.items.forEach((pair, i) => {
    const id = `form-${what}-${i}`;
    if (!PLACEHOLDER.test(keyText(pair.key)) && !byId.has(id) && isFormGear(pair)) {
      return;
    }
    const gear = byId.get(id);
    items.push(gear ? entry(gear) : pair);
  });
  for (const gear of after.filter((g) => !g.id?.startsWith(`form-${what}-`))) {
    items.push(entry(gear));
  }
  map.items = items;
}

/** Whether an entry of the gear is one the sheet form showed (not one that rolls or that it could not read). */
function isFormGear(pair: Pair): boolean {
  return !PLACEHOLDER.test(JSON.stringify(nodeValue(pair.value)) ?? '');
}

/** An attribute as written: a whole number as it is typed (+2), other text as text, nothing when empty. */
function attributeWritten(typed: string): unknown {
  const text = typed.trim();
  if (!text) {
    return null;
  }
  return /^[+-]?\d+$/.test(text) ? new WrittenNumber(text) : text;
}

/** Numbers written as the form had them (+2, 07), which YAML would write anew (2, 7). */
function keepWrittenNumbers(doc: Document): void {
  visit(doc, {
    Scalar(_, node) {
      if (
        typeof node.value === 'number' &&
        node.source !== undefined &&
        node.source !== String(node.value)
      ) {
        node.value = new WrittenNumber(node.source);
      }
    },
  });
}

/** The map at {@code key} of {@code parent}, or null when it has none (or something else there). */
function mapAt(parent: YAMLMap | null, key: string): YAMLMap<unknown, unknown> | null {
  const node = parent?.items.filter((p) => keyText(p.key) === key).at(-1)?.value;
  return isMap(node) ? node : null;
}

/** The map at {@code key} of {@code parent}, put there (in place of anything else) when it has none. */
function mapIn(doc: Document, parent: YAMLMap, key: string): YAMLMap {
  const pair = parent.items.filter((p) => keyText(p.key) === key).at(-1);
  if (pair && isMap(pair.value)) {
    return pair.value;
  }
  const map = new YAMLMap();
  if (pair) {
    pair.value = map;
  } else {
    parent.items.push(new Pair(doc.createNode(key), map));
  }
  return map;
}

/** Sets the entry {@code matches} finds (of several, the last) to {@code value}, or adds it as {@code key}. */
function setPair(
  doc: Document,
  map: YAMLMap,
  matches: (key: unknown) => boolean,
  key: unknown,
  value: unknown,
): void {
  const pair = map.items.filter((p) => matches(p.key)).at(-1);
  if (pair) {
    pair.value = withComment(toNode(doc, value), pair.value);
  } else {
    map.items.push(new Pair(doc.createNode(key), toNode(doc, value)));
  }
}

function toNode(doc: Document, value: unknown): unknown {
  return value === null ? null : doc.createNode(value);
}

/** A new value with the comment on the line of the value it replaces ({@code STY: 12 # strong}). */
function withComment(node: unknown, old: unknown): unknown {
  const comment = isScalar(old) || isMap(old) ? old.comment : undefined;
  if (!comment) {
    return node;
  }
  const commented = (node ?? new Scalar(null)) as Scalar;
  commented.comment = comment;
  return commented;
}

function pairOf(map: YAMLMap | null, matches: (key: unknown) => boolean): Pair | undefined {
  return map?.items.filter((p) => matches(p.key)).at(-1);
}

/** Matches a key of the same text, ignoring case (as the server matches names). */
function sameText(text: string): (key: unknown) => boolean {
  const wanted = text.trim().toLowerCase();
  return (key) => keyText(key).trim().toLowerCase() === wanted;
}

/** Matches a hit location's entry: by its number, else by its name (as files from before numbers have it). */
function locationKey(location: HitLocation): (key: unknown) => boolean {
  const byName = sameText(location.name);
  return (key) =>
    (location.number !== null && keyText(key).trim() === String(location.number)) || byName(key);
}

function plainText(node: unknown): string {
  return isScalar(node) && node.value != null ? String(node.value) : '';
}

function nodeValue(node: unknown): unknown {
  return node && typeof node === 'object' && 'toJSON' in node
    ? (node as { toJSON(): unknown }).toJSON()
    : (node ?? null);
}

/** An entry as the masked text has it, from its key to the end of its value. */
function sourceOf(pair: Pair, text: string): string {
  const start = (pair.key as Scalar | null)?.range?.[0];
  const end = (pair.value as Scalar | null)?.range?.[1] ?? (pair.key as Scalar | null)?.range?.[1];
  return start === undefined || end === undefined ? keyText(pair.key) : text.slice(start, end);
}

/**
 * A sheet file (or a table project's form, or an older creature file) split into what a creature keeps as fields of
 * its own (its name, look and description) and the form: the text without those entries. A name or description that
 * rolls stays in the form, and the creature has none; {@code formFile} is the table project's form a creature file of
 * before named instead of a sheet ({@code form: "orch normal.yaml"}). A text that can't be read is kept as it is, with
 * why.
 */
export interface FormParts {
  form: string;
  name: string | null;
  description: string | null;
  look: SheetLook;
  /** The look's values that cannot be used ({@code size 7}) and a name too long, which the creature does without. */
  ignored: string[];
  formFile: string | null;
  problem: string | null;
}

const LOOK_KEYS = ['size', 'color', 'picture'];
const OWN_KEYS = ['type', 'name', ...LOOK_KEYS, 'description', 'form'];

export function formParts(text: string): FormParts {
  try {
    return splitForm(text);
  } catch {
    // Such as an alias of a name or a description, which are taken out of the form.
    return { ...wholeForm(text), problem: 'Something in it cannot be read' };
  }
}

/** A form as it is, with nothing taken out of it. */
function wholeForm(form: string): FormParts {
  return {
    form,
    name: null,
    description: null,
    look: {},
    ignored: [],
    formFile: null,
    problem: null,
  };
}

function splitForm(text: string): FormParts {
  const none = wholeForm(text);
  const masked = mask(text);
  if ('problem' in masked) {
    return { ...none, problem: masked.problem };
  }
  const doc = parse(masked.text);
  if (!(doc instanceof Document)) {
    return { ...none, problem: doc.problem };
  }
  const top = doc.contents as YAMLMap;
  const read = readYamlMap(masked.text, '');
  const ignored: string[] = [];
  const look = read.ok ? lookOf(read.file, ignored) : {};
  if (!read.ok) {
    // Such as an alias repeated more often than the yaml library takes: the form is kept as it is.
    const lost = LOOK_KEYS.filter((key) => top.items.some((pair) => keyText(pair.key) === key));
    ignored.push(...lost.map((key) => `${key} (${read.problems[0]})`));
  }
  const parts = { ...none, look, ignored };
  let longName: string | null = null;
  const items = top.items.filter((pair) => {
    const key = keyText(pair.key);
    if (!OWN_KEYS.includes(key)) {
      return true;
    }
    const value = nodeValue(pair.value);
    const plain = value == null ? '' : textOf(value);
    if ((key === 'name' || key === 'description') && PLACEHOLDER.test(plain)) {
      return true;
    }
    if (key === 'name') {
      if (plain.trim().length > LONGEST_NAME) {
        longName ??= plain.trim(); // told once, however often a name is given
      } else {
        parts.name = plain.trim() || null;
      }
    } else if (key === 'description') {
      parts.description = plain.trim() || null;
    } else if (key === 'form') {
      parts.formFile = plain.trim() || null;
    }
    return false;
  });
  if (longName !== null) {
    ignored.push(`name ${tooLongName(longName)}`);
  }
  if (items.length === top.items.length) {
    return parts;
  }
  top.items = items;
  keepWrittenNumbers(doc);
  const form = items.length
    ? unmask(doc.toString({ nullStr: '', lineWidth: 0 }), masked.tokens)
    : '';
  // A comment above the first entry taken away (the file's own) stays with the document, not with an entry.
  return { ...parts, form: form.replace(/^\s*\n/, '') };
}

/**
 * A creature as a sheet file: its name (unless its form rolls one), look and description, then its form. {@code
 * picture} names its picture's file beside it in a ZIP archive.
 */
export function creatureText(
  creature: { name: string; form: string; description: string | null; size: number; color: string },
  picture?: string,
): string {
  const head: Record<string, unknown> = { type: 'NPC' };
  if (!rollsName(creature.form)) {
    head['name'] = creature.name;
  }
  if (creature.size !== 1) {
    head['size'] = creature.size;
  }
  head['color'] = creature.color;
  if (picture) {
    head['picture'] = picture;
  }
  if (creature.description?.trim()) {
    head['description'] = creature.description.trim();
  }
  const top = new Document(head).toString({ lineWidth: 0 });
  const form = creature.form.trim() ? creature.form.replace(/\s*$/, '\n') : '';
  return top + form;
}
