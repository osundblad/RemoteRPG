import JSON5 from 'json5';

/**
 * Random tables in the JSON format of the magic-item project, and the game masters' projects that hold them. A
 * result's {@code $[name]} rolls the table of that name: a sub-table of the table (or of the tables around it) first,
 * then a table of the project.
 */

/** A table project; {@code mine} when the caller owns it, otherwise it is public and read only to them. */
export interface GeneratorProject {
  id: string;
  name: string;
  description: string;
  isPublic: boolean;
  ownerName: string;
  mine: boolean;
  tableCount: number;
  formCount: number;
  updatedAt: string;
}

/** {@code canOwn} is false for a game master without a Google sign-in: they can only use public projects. */
export interface GeneratorProjects {
  canOwn: boolean;
  projects: GeneratorProject[];
}

export interface GeneratorProjectInput {
  name: string;
  description: string;
  isPublic: boolean;
}

export interface GeneratorTableSummary {
  name: string;
  updatedAt: string;
  /** Why the table cannot be used yet (it was uploaded broken, to be fixed in the Raw tab); null when it can. */
  problem: string | null;
}

/**
 * One row. Without a weight it weighs 1; in a range table it has a {@code range} instead (see {@link parseRange}).
 * {@code $n} in the result and attributes is the n:th expression's value, {@code ${expression}} is evaluated, {@code $$} is a $;
 * {@code parameters} are set when the row is rolled, and {@code weightMods} change its weight while a parameter is
 * set, or while a condition key {@code ${$sty < 13}} (read with the roll's variables) is true. {@code limit} caps how often the row comes up in one roll; {@code limits} share a cap between rows ("a" or
 * "t:a" in the table, "g:a" across all tables). A {@code fallback} row (at most one, in a weight table) is not drawn:
 * it comes up only when the other rows weigh nothing in the roll, so it has no weight, weight mods or limits.
 */
export interface TableEntry {
  weight?: number;
  range?: string;
  result?: string;
  attributes?: Record<string, string[]>;
  weightMods?: Record<string, string>;
  parameters?: string[];
  expressions?: string[];
  limit?: number;
  limits?: Record<string, number>;
  fallback?: boolean;
  /** The forms filled in when the row is rolled: by name, an expression for how many times. */
  forms?: Record<string, string>;
}

/** How a table picks its row: by weight (the default), or the row whose range holds the table's {@code value}. */
export type TableType = 'weight' | 'range';

/**
 * {@code parameters} are set whenever the table is rolled, before its row is picked; {@code attributes} are added to
 * every result of it. Neither needs a row of its own.
 */
export interface RandomTable {
  name: string;
  type?: TableType;
  /** The name of the variable a range table looks up, e.g. {@code STO} ({@code $STO} reads the same; missing: {@code value}). */
  value?: string;
  parameters?: string[];
  attributes?: Record<string, string[]>;
  entries?: TableEntry[];
  subTables?: RandomTable[];
}

/**
 * A table of a project, with what may not work when it is rolled (for example a {@code $[name]} no table answers to).
 * One uploaded broken, to be fixed in the Raw tab, has no {@code table} but the uploaded text in {@code raw} and why it
 * cannot be used in {@code problem}.
 */
export interface GeneratorTable {
  name: string;
  table: RandomTable | null;
  warnings: string[];
  updatedAt: string;
  raw?: string | null;
  problem?: string | null;
}

export interface GeneratorRollResult {
  result: string;
  attributes: Record<string, string[]>;
  /** The forms that the rows rolled had filled in, in order. */
  made?: FilledForm[];
}

/** A form that was filled in: its name, and its text. */
export interface FilledForm {
  form: string;
  text: string;
}

/** The file name of one of several filled-in forms: orc.yaml's third is orc-3.yaml; a single one keeps the name. */
export function filledFileName(form: string, index: number, count: number): string {
  if (count <= 1) {
    return form;
  }
  const dot = form.lastIndexOf('.');
  return dot < 0 ? `${form}-${index + 1}` : `${form.slice(0, dot)}-${index + 1}${form.slice(dot)}`;
}

/**
 * A variable a table, or one it rolls, reads. {@code required}: no roll works without it; {@code text}: it is compared
 * with texts, so a value is written in quotes.
 */
export interface TableVariable {
  name: string;
  required: boolean;
  text: boolean;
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

/** A set of sample tables that comes with the app, named after its system (see the source's systems/ folder). */
export interface SampleSet {
  name: string;
  tables: number;
  forms: number;
}

export interface GeneratorUploadResult {
  added: string[];
  replaced: string[];
  conflicts: string[];
  errors: string[];
  /**
   * .json/.json5 files that may be a table or a form. When there are any, nothing was saved: the upload is to be sent
   * again saying which each of them is.
   */
  undecided: UndecidedFile[];
  /** Tables added as uploaded although they cannot be used yet, each with why: to be fixed in the Raw tab. */
  toFix: string[];
}

/** An uploaded file that may be a table or a form, and why it is not clearly a table. */
export interface UndecidedFile {
  file: string;
  reason: string;
}

/** What the uploader says an undecided file is; SKIP leaves it out of the upload. */
export type UploadFileKind = 'TABLE' | 'FORM' | 'SKIP';

export interface GeneratorFormSummary {
  name: string;
  updatedAt: string;
}

/**
 * A form: text (YAML, JSON, plain text...) whose tags are filled in when it is rolled. {@code $[table]} or
 * {@code $[table.result]} is a roll's result, {@code $[table.attribute]} its attribute's values; parameters follow a
 * space ({@code $[table race:elf, magic]}); {@code name=expression} among them sets a variable for the roll
 * ({@code $[skadebonus value=$sto+$sty]}). Tables read the form's variables. The tags of a table share one roll,
 * {@code $[table#2]} is another one.
 * <code>${expression}</code> is evaluated at every tag; {@code $$[} and <code>$${</code> are literal.
 * {@code warnings} are tags that will not roll as they are.
 */
export interface GeneratorForm {
  name: string;
  content: string;
  warnings: string[];
  updatedAt: string;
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
  if (!/\.ya?ml$/i.test(name)) {
    return null;
  }
  const first = text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line && line !== '---' && !line.startsWith('#'));
  const type = /^type:\s*["']?(PC|NPC|Object|OBJECT|object)["']?$/.exec(first ?? '')?.[1];
  return (type?.toUpperCase() as MadeKind | undefined) ?? null;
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

/** {@code key: value} lines, the editor's text form of a row's weight mods and limits. */
export function formatPairs(pairs: Record<string, string | number> | undefined): string {
  return Object.entries(pairs ?? {})
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');
}

/**
 * Lines of {@code key: value}; lines without a key are left out. Keys may hold colons themselves (parameters such as
 * {@code race:elf}, limits such as {@code g:a}), so the value is what follows the last colon.
 */
export function parsePairs(text: string): Record<string, string> {
  return parseLines(text, (line) => line.lastIndexOf(':'));
}

function parseLines(text: string, colonOf: (line: string) => number): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const colon = colonOf(line);
    const key = (colon < 0 ? line : line.slice(0, colon)).trim();
    if (key) {
      pairs[key] = colon < 0 ? '' : line.slice(colon + 1).trim();
    }
  }
  return pairs;
}

/**
 * {@code key: v1, v2} lines, the editor's text form of a row's attributes; values may hold colons, and commas inside
 * {@code ${...}}, {@code $[...]} and parentheses. A value with a comma of its own (or a quote at its start, or spaces
 * at its ends) is written in double quotes, a quote in it doubled: {@code "1d6, fire"}.
 */
export function formatAttributes(attributes: Record<string, string[]> | undefined): string {
  return Object.entries(attributes ?? {})
    .map(([key, values]) => `${key}: ${values.map(quoteValue).join(', ')}`)
    .join('\n');
}

/** The lines of {@link formatAttributes} read back. */
export function parseAttributes(text: string): Record<string, string[]> {
  const attributes: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(parseLines(text, (line) => line.indexOf(':')))) {
    attributes[key] = splitValues(value);
  }
  return attributes;
}

/** The value as {@link formatAttributes} writes it: in quotes when it would otherwise not read back as itself. */
function quoteValue(value: string): string {
  const needsQuotes =
    value !== value.trim() || value.startsWith('"') || topLevelCommas(value).length > 0;
  return needsQuotes ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Attribute values separated by commas, trimmed, without empty ones. A comma inside {@code ${...}}, {@code $[...]},
 * parentheses or double quotes belongs to its value; a value in double quotes is taken as it is, {@code ""} being a
 * quote.
 */
export function splitValues(text: string): string[] {
  const values: string[] = [];
  let start = 0;
  for (const comma of [...topLevelCommas(text), text.length]) {
    const value = unquote(text.slice(start, comma).trim());
    if (value.length > 0) {
      values.push(value);
    }
    start = comma + 1;
  }
  return values;
}

/** The value written in double quotes, read back; any other value as it is. */
function unquote(value: string): string {
  return value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1).replaceAll('""', '"')
    : value;
}

/** Where the commas are that separate values: outside expressions, rolls, parentheses and quotes. */
function topLevelCommas(text: string): number[] {
  const commas: number[] = [];
  const closers: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      quoted = c !== '"';
    } else if (c === '"' && closers.length === 0) {
      quoted = true;
    } else if (c === '$' && (text[i + 1] === '{' || text[i + 1] === '[')) {
      closers.push(text[i + 1] === '{' ? '}' : ']');
      i++;
    } else if (c === '(') {
      closers.push(')');
    } else if (c === closers[closers.length - 1]) {
      closers.pop();
    } else if (c === ',' && closers.length === 0) {
      commas.push(i);
    }
  }
  return commas;
}

/** Comma separated values, trimmed, without empty ones. */
export function splitList(text: string): string[] {
  return text
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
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

/** Whether two tables are the same, ignoring the order of fields and fields left empty (as the server drops them). */
export function sameTable(a: RandomTable, b: RandomTable): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const v = canonical((value as Record<string, unknown>)[key]);
      const empty =
        v === undefined ||
        v === null ||
        v === '' ||
        (Array.isArray(v) && v.length === 0) ||
        (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0);
      if (!empty) {
        out[key] = v;
      }
    }
    return out;
  }
  return value;
}

/** The table as a magic-item table file. */
export function tableFileText(table: RandomTable): string {
  return JSON.stringify({ table }, null, 2) + '\n';
}

/** The table as the editor's Raw tab shows it. */
export function tableJson(table: RandomTable): string {
  return JSON.stringify(table, null, 2);
}

/**
 * The table in {@code text}, or what is wrong with it: a syntax error with its line and column, or a shape no table
 * has. The server checks the rest when it is saved.
 */
export function parseTableJson(text: string): { table: RandomTable } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    // JSON5 too (comments, unquoted names, trailing commas), as table files are uploaded.
    try {
      value = JSON5.parse(text);
    } catch (e5) {
      return { error: json5ErrorText(e5) ?? jsonErrorText(text, errorMessage(e)) };
    }
  }
  // A table file as uploaded, {"table": {...}}, holds the table.
  if (isObject(value) && value['name'] === undefined && isObject(value['table'])) {
    value = value['table'];
  }
  const error = tableShapeError(value, 'The table');
  return error ? { error } : { table: value as RandomTable };
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** "Line 3, column 7: invalid character '}'" from JSON5's error, or null when it has no position. */
function json5ErrorText(e: unknown): string | null {
  const error = e as { lineNumber?: number; columnNumber?: number; message?: string };
  if (typeof error?.lineNumber !== 'number' || typeof error.columnNumber !== 'number') {
    return null;
  }
  const detail = (error.message ?? '').replace(/^JSON5: /, '').replace(/ at \d+:\d+$/, '');
  return `Line ${error.lineNumber}, column ${error.columnNumber}: ${detail}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function tableShapeError(value: unknown, what: string): string | null {
  if (!isObject(value)) {
    return `${what} must be a JSON object.`;
  }
  if (typeof value['name'] !== 'string' || !value['name'].trim()) {
    return `${what} needs a "name".`;
  }
  const named = `${what} ${value['name']}`;
  for (const key of ['entries', 'subTables']) {
    if (value[key] !== undefined && value[key] !== null && !Array.isArray(value[key])) {
      return `${named}: "${key}" must be a list.`;
    }
  }
  const tableError =
    textError(value, 'type') ??
    textError(value, 'value') ??
    textListError(value, 'parameters') ??
    attributesError(value);
  if (tableError) {
    return `${named}: ${tableError}`;
  }
  const entries = (value['entries'] as unknown[] | undefined) ?? [];
  for (let i = 0; i < entries.length; i++) {
    if (!isObject(entries[i])) {
      return `${named}: row ${i + 1} must be a JSON object.`;
    }
    const rowError = rowShapeError(entries[i] as Record<string, unknown>);
    if (rowError) {
      return `${named}, row ${i + 1}: ${rowError}`;
    }
  }
  for (const sub of (value['subTables'] as unknown[] | undefined) ?? []) {
    const error = tableShapeError(sub, 'A sub-table');
    if (error) {
      return error;
    }
  }
  return null;
}

/**
 * What is wrong with a row's shape, as the server reads it (EntryJson): text where text belongs, whole numbers where
 * numbers do, lists of text, and attributes as names with lists of text; a field that is null is left out, as the
 * server leaves it. Null, when nothing is wrong.
 */
function rowShapeError(row: Record<string, unknown>): string | null {
  return (
    wholeNumberError(row, 'weight') ??
    textError(row, 'range') ??
    textError(row, 'result') ??
    attributesError(row) ??
    mapError(row, 'weightMods', (v) => typeof v === 'string' || typeof v === 'number', 'text') ??
    textListError(row, 'parameters') ??
    textListError(row, 'expressions') ??
    wholeNumberError(row, 'limit') ??
    mapError(row, 'limits', isWholeNumber, 'a whole number') ??
    booleanError(row, 'fallback') ??
    mapError(row, 'forms', (v) => typeof v === 'string' || typeof v === 'number', 'text')
  );
}

/** A field that, when given, is true or false (or that as text, which the server reads as such). */
function booleanError(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  return field === undefined ||
    field === null ||
    typeof field === 'boolean' ||
    field === 'true' ||
    field === 'false'
    ? null
    : `"${key}" must be true or false.`;
}

function isWholeNumber(value: unknown): boolean {
  return (
    (typeof value === 'number' && Number.isInteger(value)) ||
    (typeof value === 'string' && /^\s*-?\d+\s*$/.test(value))
  );
}

/** A field that, when given, is text. */
function textError(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  return field === undefined || field === null || typeof field === 'string'
    ? null
    : `"${key}" must be text.`;
}

/** A field that, when given, is a whole number (or text holding one, which the server reads as such). */
function wholeNumberError(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  return field === undefined || field === null || isWholeNumber(field)
    ? null
    : `"${key}" must be a whole number.`;
}

/** A field that, when given, is a list of text. */
function textListError(value: Record<string, unknown>, key: string): string | null {
  const field = value[key];
  if (field === undefined || field === null) {
    return null;
  }
  if (!Array.isArray(field)) {
    return `"${key}" must be a list.`;
  }
  const bad = field.findIndex((v) => typeof v !== 'string');
  return bad < 0 ? null : `"${key}" item ${bad + 1} must be text.`;
}

/** Attributes, when given: names with a list of text each, as {@code "type": ["weapon"]}. */
function attributesError(value: Record<string, unknown>): string | null {
  const attributes = value['attributes'];
  if (attributes === undefined || attributes === null) {
    return null;
  }
  if (!isObject(attributes)) {
    return '"attributes" must be an object.';
  }
  for (const [name, values] of Object.entries(attributes)) {
    if (!Array.isArray(values)) {
      return `attribute "${name}" must be a list, as "${name}": ["..."].`;
    }
    const bad = values.findIndex((v) => typeof v !== 'string');
    if (bad >= 0) {
      return `attribute "${name}" value ${bad + 1} must be text.`;
    }
  }
  return null;
}

/** A field that, when given, is an object whose values all pass {@code ok}. */
function mapError(
  value: Record<string, unknown>,
  key: string,
  ok: (v: unknown) => boolean,
  kind: string,
): string | null {
  const field = value[key];
  if (field === undefined || field === null) {
    return null;
  }
  if (!isObject(field)) {
    return `"${key}" must be an object.`;
  }
  const bad = Object.entries(field).find(([, v]) => !ok(v));
  return bad ? `"${key}" ${bad[0]} must be ${kind}.` : null;
}

/** The parser's message, led by the line and column when it gives a position. */
function jsonErrorText(text: string, message: string): string {
  const detail = message
    .replace(/^JSON\.parse: /, '')
    .replace(/\s*\(line \d+ column \d+\)/, '')
    .replace(/(\s+in JSON)?\s+at position \d+/, '');
  const position = /at position (\d+)/.exec(message);
  const offset = position
    ? Number(position[1])
    : /end of (JSON )?(data|input)/i.test(message)
      ? text.length
      : null;
  if (offset === null) {
    return detail;
  }
  const before = text.slice(0, offset).split('\n');
  return `Line ${before.length}, column ${before[before.length - 1].length + 1}: ${detail}`;
}

/** A file name for a project's or table's download. */
export function safeFileName(name: string, fallback: string): string {
  const safe = name.replace(/[^\p{L}\p{N} _-]+/gu, '_').trim();
  return safe || fallback;
}

/** Offers {@code blob} for download as {@code fileName}. */
export function downloadBlob(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
