import { RandomTable, TableEntry, TableType, TableVariable } from './generator-models';
import { isYamlName } from './file-names';
import { HIT_LOCATIONS_TYPE } from './hit-tables';

/**
 * Random tables in the JSON format of the magic-item project, and the game masters' projects that hold them. A
 * result's {@code $[name]} rolls the table of that name: a sub-table of the table (or of the tables around it) first,
 * then a table of the project.
 */

/** The file name of one of several filled-in forms: orc.yaml's third is orc-3.yaml; a single one keeps the name. */
export function filledFileName(form: string, index: number, count: number): string {
  if (count <= 1) {
    return form;
  }
  const dot = form.lastIndexOf('.');
  return dot < 0 ? `${form}-${index + 1}` : `${form.slice(0, dot)}-${index + 1}${form.slice(dot)}`;
}

/** How the variables are written in a roll's Variables box, with ? for the values: {@code value=?, ras='?'}. */
export function variablesHint(variables: readonly TableVariable[]): string {
  return variables.map((v) => `${v.name}=${v.text ? "'?'" : '?'}`).join(', ');
}

/** What a roll needs and what it can do without: "Needs value. Can use ras."; empty without variables. */
export function variablesNote(variables: readonly TableVariable[]): string {
  const names = (required: boolean) =>
    variables
      .filter((v) => v.required === required)
      .map((v) => v.name)
      .join(', ');
  return [
    ['Needs', names(true)],
    ['Can use', names(false)],
  ]
    .filter(([, list]) => list)
    .map(([what, list]) => `${what} ${list}.`)
    .join(' ');
}

/** "kind: path, road" lines for the attributes a table roll collected, in name order, leaving out empty ones. */
export function attributeLines(attributes: Record<string, string[]>): string[] {
  return Object.keys(attributes)
    .sort((a, b) => a.localeCompare(b))
    .filter((name) => attributes[name].length > 0)
    .map((name) => `${name}: ${attributes[name].join(', ')}`);
}

/** Form names are file names, with the extension; table names never have a dot. */
export function isFormName(name: string): boolean {
  return name.includes('.');
}

/** A form name from free text: a file name without folders, {@code .txt} when it has no extension. */
export function toFormName(text: string): string {
  const name = text
    .trim()
    .replace(/[/\\]+/g, '_')
    .replace(/^\.+/, '');
  return !name || isFormName(name) ? name : `${name}.txt`;
}

/** What a filled-in form makes for the map: a PC or NPC (its text is a character sheet), or an object. */
export type MadeKind = 'PC' | 'NPC' | 'OBJECT';

/**
 * What a filled-in form makes, or null for none: YAML whose first line is {@code type: PC}, {@code type: NPC} or
 * {@code type: Object} (blank lines, comments and a {@code ---} before it aside).
 */
export function madeKind(name: string, text: string): MadeKind | null {
  const type = /^(PC|NPC|Object|OBJECT|object)$/.exec(formType(name, text) ?? '')?.[1];
  return (type?.toUpperCase() as MadeKind | undefined) ?? null;
}

/**
 * Whether the form holds a hit location table for campaigns to copy, rather than text to fill in: YAML whose first
 * line is {@code type: Hit locations} (any case), as {@link madeKind} reads it.
 */
export function isHitLocationsForm(name: string, text: string): boolean {
  return formType(name, text)?.toLowerCase() === HIT_LOCATIONS_TYPE.toLowerCase();
}

/**
 * The {@code type} a YAML form's first line gives, quotes taken off (blank lines, comments and a {@code ---} before it
 * aside); null for a form that is not YAML or starts otherwise.
 */
function formType(name: string, text: string): string | null {
  if (!isYamlName(name)) {
    return null;
  }
  const first = text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line && line !== '---' && !line.startsWith('#'));
  if (!first?.startsWith('type:')) {
    return null;
  }
  return /^["']?([^"']*)["']?$/.exec(first.slice('type:'.length).trim())?.[1].trim() ?? null;
}

/** The server rolls a table at most this many times at once. */
export const MAX_ROLLS = 100;

/** Letters (any language and case), digits and underscores: what {@code $[name]} can refer to. */
export const TABLE_NAME = /^[\p{L}\p{N}_]+$/u;

export function isTableName(name: string): boolean {
  return TABLE_NAME.test(name);
}

/**
 * What is wrong with a row's result, as the server reads it (ResultTemplate.parse), or null: a {@code ${} or
 * {@code $[} never closed, or a {@code $[...]} that does not hold a table name (spaces around it are left out). Plain
 * brackets, {@code $$} and {@code $1} are text and references the server takes as they are.
 */
export function resultProblem(text: string): string | null {
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] !== '$') {
      continue;
    }
    const next = text[i + 1];
    if (next === '$') {
      i++;
    } else if (next === '[' || next === '{') {
      const end = text.indexOf(next === '[' ? ']' : '}', i + 2);
      if (end < 0) {
        return `$${next} is never closed`;
      }
      const inner = text.slice(i + 2, end).trim();
      if (next === '[' && !isTableName(inner)) {
        return `$[${inner}] must hold a table name: letters, digits and _`;
      }
      i = end;
    }
  }
  return null;
}

/** A table name made from free text: spaces and other characters become underscores. */
export function toTableName(text: string): string {
  return text
    .trim()
    .replace(/[^\p{L}\p{N}_]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

/** A table name as the UI shows it: underscores as spaces. */
export function displayTableName(name: string): string {
  return name.replace(/_/g, ' ');
}

/**
 * A table name as typed in the UI, as it is saved: trimmed, then spaces as underscores. Unlike {@link toTableName} it
 * keeps the other characters as they are.
 */
export function storedTableName(text: string): string {
  return text.trim().replace(/\s/g, '_');
}

/** The table with its own and its sub-tables' names as {@link storedTableName} saves them. */
export function withStoredNames(table: RandomTable): RandomTable {
  return {
    ...table,
    name: storedTableName(table.name),
    ...(table.subTables ? { subTables: table.subTables.map(withStoredNames) } : {}),
  };
}

export function weightOf(entry: TableEntry): number {
  return entry.weight ?? 1;
}

/**
 * The entry's share of the table's total weight, in percent, or null when the table weighs nothing or the entry is
 * its fallback row, which is not drawn.
 */
export function shareOf(entries: readonly TableEntry[], index: number): number | null {
  const drawn = (e: TableEntry) => (e.fallback ? 0 : Math.max(0, weightOf(e)));
  const total = entries.reduce((sum, e) => sum + drawn(e), 0);
  return total > 0 && !entries[index].fallback ? (drawn(entries[index]) * 100) / total : null;
}

/**
 * The rows with row {@code index} made the table's fallback row ({@code on}), or a row like the others again: a table
 * has one fallback row, so another loses it, and a fallback row has no weight, weight mods or limits.
 */
export function withFallback(
  entries: readonly TableEntry[],
  index: number,
  on: boolean,
): TableEntry[] {
  return entries.map((entry, i) => {
    if (i === index && on) {
      return updateEntry(entry, {
        fallback: true,
        weight: undefined,
        weightMods: undefined,
        limit: undefined,
        limits: undefined,
      });
    }
    return entry.fallback ? updateEntry(entry, { fallback: undefined }) : entry;
  });
}

export function isRangeTable(table: RandomTable): boolean {
  return table.type === 'range';
}

/** A range's bounds; null is open ("*"), so {@code *} alone holds every value no other row holds. */
export interface Range {
  from: number | null;
  to: number | null;
}

const RANGE = /^\s*(-?\d+|\*)\s*-\s*(-?\d+|\*)\s*$/;

/** A row's range as the server reads it (1-4, 5-*, *-0 or *), or null when it is not one. */
export function parseRange(text: string | undefined): Range | null {
  if ((text ?? '').trim() === '*') {
    return { from: null, to: null };
  }
  const match = RANGE.exec(text ?? '');
  if (!match) {
    return null;
  }
  const from = match[1] === '*' ? null : Number(match[1]);
  const to = match[2] === '*' ? null : Number(match[2]);
  return from !== null && to !== null && from > to ? null : { from, to };
}

/**
 * A range for a row added after {@code entries}, one value no other row holds (as the server requires): the value after
 * the highest one they hold, else the first in a gap between them, else the one below the lowest (after a last row such
 * as 5-*, which holds every value above). Empty, for the user to fill, when every value is held (*-0 and 1-*). The
 * rest ({@code *} alone) holds no value of its own.
 */
export function nextRange(entries: readonly TableEntry[]): string {
  const held = entries
    .map((e) => parseRange(e.range))
    .filter((r): r is Range => r !== null && (r.from !== null || r.to !== null))
    .map((r) => ({ from: r.from ?? -Infinity, to: r.to ?? Infinity }));
  if (!held.length) {
    return '1-1';
  }
  const free = (n: number) => held.every((r) => n < r.from || n > r.to);
  const ends = held.map((r) => r.to).filter((n) => Number.isFinite(n));
  const starts = held.map((r) => r.from).filter((n) => Number.isFinite(n));
  const candidates = [
    ...(ends.length ? [Math.max(...ends) + 1] : []),
    ...[...ends].sort((a, b) => a - b).map((n) => n + 1),
    ...(starts.length ? [Math.min(...starts) - 1] : []),
  ];
  const next = candidates.find(free);
  return next === undefined ? '' : `${next}-${next}`;
}

/**
 * The table as {@code type}, its rows converted: weights become consecutive ranges from 1 (a weight of 0 still gets
 * one value), and ranges become weights of their size (1 when open). Sub-tables keep their own type.
 */
export function withType(table: RandomTable, type: TableType): RandomTable {
  if ((table.type ?? 'weight') === type) {
    return table;
  }
  let start = 1;
  const entries = (table.entries ?? []).map((entry) => {
    const { weight, range, ...rest } = entry;
    if (type === 'range') {
      const size = Math.max(1, weight ?? 1);
      const next = { range: `${start}-${start + size - 1}`, ...rest };
      start += size;
      return next;
    }
    const bounds = parseRange(range);
    const size = bounds?.from != null && bounds.to != null ? bounds.to - bounds.from + 1 : 1;
    return { weight: size, ...rest };
  });
  return { ...table, type, entries };
}

/** How many of the extra fields (expressions, attributes, parameters, weight mods, limits) a row uses. */
export function extrasOf(entry: TableEntry): number {
  return (
    (entry.expressions?.length ?? 0) +
    Object.keys(entry.attributes ?? {}).length +
    (entry.parameters?.length ?? 0) +
    Object.keys(entry.weightMods ?? {}).length +
    (entry.limit !== undefined ? 1 : 0) +
    Object.keys(entry.limits ?? {}).length +
    Object.keys(entry.forms ?? {}).length
  );
}

/**
 * The entry with {@code changes} applied; fields that end up empty (no text, an empty list or map) are left out, so
 * the saved JSON only has what is used.
 */
export function updateEntry(entry: TableEntry, changes: Partial<TableEntry>): TableEntry {
  const next: Record<string, unknown> = { ...entry, ...changes };
  for (const [key, value] of Object.entries(next)) {
    const empty =
      value === undefined ||
      value === null ||
      (Array.isArray(value) && value.length === 0) ||
      (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);
    if (empty && key !== 'result' && (key !== 'weight' || next['fallback'])) {
      delete next[key];
    }
  }
  return next as TableEntry;
}
