import JSON5 from 'json5';
import { isRecord } from './plain-values';
import { RandomTable } from './generator-models';

/**
 * A random table as JSON: written as a table file and as the editor's Raw tab shows it, compared ignoring the order of
 * its fields, and read back from text (JSON5) with what is wrong with it said plainly.
 */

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
  if (isRecord(value) && value['name'] === undefined && isRecord(value['table'])) {
    value = value['table'];
  }
  if (tooDeep(value)) {
    return { error: 'The table has lists or objects too deep within each other.' };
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

/** How many lists and objects may be within each other: a sub-table takes two. */
const MOST_NESTED = 200;

/** Whether the value holds lists and objects more than {@link MOST_NESTED} deep, whatever they are. */
function tooDeep(value: unknown): boolean {
  let level = typeof value === 'object' && value !== null ? [value] : [];
  for (let depth = 0; level.length; depth++) {
    if (depth > MOST_NESTED) {
      return true;
    }
    level = level
      .flatMap((v) => Object.values(v as object) as unknown[])
      .filter((v) => typeof v === 'object' && v !== null);
  }
  return false;
}

function tableShapeError(value: unknown, what: string): string | null {
  if (!isRecord(value)) {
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
    textListError(value, 'labels') ??
    attributesError(value);
  if (tableError) {
    return `${named}: ${tableError}`;
  }
  const entries = (value['entries'] as unknown[] | undefined) ?? [];
  for (let i = 0; i < entries.length; i++) {
    if (!isRecord(entries[i])) {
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
  if (!isRecord(attributes)) {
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
  if (!isRecord(field)) {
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
