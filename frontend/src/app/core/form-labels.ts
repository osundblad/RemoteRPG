import { Document, isScalar, isSeq } from 'yaml';
import { isYamlName } from './file-names';
import { tidyLabels } from './labels';
import { yamlDocument } from './yaml-map';

/**
 * Where a form keeps its labels, which say what it is (Svartfolk, Människor), as the server finds them
 * ({@code FormLabels.java}, which takes them out before the form is filled in; {@code form-labels.cases.json} holds
 * the cases both are tested on): a YAML form in its top-level {@code labels} entry, any other form in a front matter
 * at its top ({@code ---}, the entry, {@code ---}). The entry is found by its lines, as a form is not YAML until its
 * tags are filled in; only the entry itself is read as YAML.
 */

/** The first line of the entry: the key at the start of a line, then its value or nothing. */
const ENTRY = /^labels[ \t]*:(?:[ \t].*)?$/;
/** The most characters of an entry that is read. */
const MAX_ENTRY = 10_000;
/** A line of a front matter's ends. */
const FENCE = /^---[ \t]*$/;

/** A line of the text: where it starts and its text without its line break. */
interface Line {
  start: number;
  text: string;
}

function linesOf(text: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  while (start < text.length) {
    const newline = text.indexOf('\n', start);
    const end = newline < 0 ? text.length : newline;
    const line = text.slice(start, end);
    lines.push({ start, text: line.endsWith('\r') ? line.slice(0, -1) : line });
    start = end + 1;
  }
  return lines;
}

/** Where a form's labels are: the lines to take out, and within them the entry, as offsets of its text. */
export interface LabelsBlock {
  /** The lines that go when the labels go: the entry, or the whole front matter. */
  start: number;
  end: number;
  /** The entry itself, {@code labels:} and its value. */
  entryStart: number;
  entryEnd: number;
  /** The first line taken out (from 1) and how many. */
  from: number;
  removed: number;
}

/** The first line from {@code from} that is not blank, or the number of lines when none is. */
function blanksFrom(lines: readonly Line[], from: number): number {
  let i = from;
  while (i < lines.length && !lines[i].text.trim()) {
    i++;
  }
  return i;
}

function continues(line: string): boolean {
  return /^[ \t]/.test(line) || line === '-' || line.startsWith('- ');
}

/** The line after the entry that starts on line {@code start}: indented lines, list items, and blanks between them. */
function entryEnd(lines: readonly Line[], start: number): number {
  let end = start + 1;
  while (end < lines.length) {
    const next = blanksFrom(lines, end);
    if (next === lines.length || !continues(lines[next].text)) {
      break;
    }
    end = next + 1;
  }
  return end;
}

function offset(lines: readonly Line[], line: number, text: string): number {
  return line < lines.length ? lines[line].start : text.length;
}

/** Where the form's labels are, as the server finds them; null when it has none. */
export function labelsBlock(name: string, text: string): LabelsBlock | null {
  const lines = linesOf(text);
  if (isYamlName(name)) {
    const at = lines.findIndex((line) => ENTRY.test(line.text));
    if (at < 0) {
      return null;
    }
    const end = entryEnd(lines, at);
    const start = lines[at].start;
    const stop = offset(lines, end, text);
    return { start, end: stop, entryStart: start, entryEnd: stop, from: at + 1, removed: end - at };
  }
  const bom = text.startsWith('\uFEFF') ? 1 : 0;
  if (!lines.length || !FENCE.test(lines[0].text.slice(bom))) {
    return null;
  }
  const at = blanksFrom(lines, 1);
  if (at === lines.length || !ENTRY.test(lines[at].text)) {
    return null;
  }
  const end = entryEnd(lines, at);
  const close = blanksFrom(lines, end);
  if (close === lines.length || !FENCE.test(lines[close].text)) {
    return null;
  }
  return {
    start: bom,
    end: offset(lines, close + 1, text),
    entryStart: lines[at].start,
    entryEnd: lines[end].start,
    from: 1,
    removed: close + 1,
  };
}

/** The form without its labels, as the server fills it in. */
export function withoutLabels(name: string, text: string): string {
  const block = labelsBlock(name, text);
  return block ? text.slice(0, block.start) + text.slice(block.end) : text;
}

/** Labels read already, by the form's kind and text: the lists of a project's forms are searched as they are typed. */
const read = new Map<string, readonly string[]>();
const READ_LIMIT = 2000;

/**
 * The labels the form carries ({@link labelsBlock}): a list, or one label on its own; trimmed and once each whatever
 * their case. None when it has none, or its entry is not YAML or longer than any form's.
 */
export function formLabels(name: string, text: string | null | undefined): readonly string[] {
  if (!text?.includes('labels')) {
    return [];
  }
  const key = (isYamlName(name) ? 'y' : 't') + text;
  const known = read.get(key);
  if (known) {
    return known;
  }
  const labels = readLabels(name, text);
  if (read.size >= READ_LIMIT) {
    read.clear();
  }
  read.set(key, labels);
  return labels;
}

function readLabels(name: string, text: string): readonly string[] {
  const block = labelsBlock(name, text);
  if (!block || block.entryEnd - block.entryStart > MAX_ENTRY) {
    return [];
  }
  const doc = yamlDocument(text.slice(block.entryStart, block.entryEnd));
  if (!doc || doc.errors.length) {
    return [];
  }
  const value = doc.get('labels', true);
  if (isSeq(value)) {
    return tidyLabels(value.items.map((item) => (isScalar(item) ? item.value : null)));
  }
  return isScalar(value) && value.value != null ? tidyLabels([value.value]) : [];
}

/** The labels as the entry's value: a list on one line, with quotes only where YAML needs them. */
function flowList(labels: readonly string[]): string {
  const doc = new Document(labels);
  (doc.contents as { flow?: boolean }).flow = true;
  return doc.toString({ flowCollectionPadding: false, lineWidth: 0 }).trim();
}

/**
 * The form carrying these labels (none: without its labels), with the rest of its text as it is. A YAML form's entry
 * goes where it was, else after its {@code name} (or {@code type}, which the app reads first), else at its top; any
 * other form's labels go in a front matter at its top.
 */
export function withFormLabels(name: string, text: string, labels: readonly string[]): string {
  const tidy = tidyLabels(labels);
  const block = labelsBlock(name, text);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const entry = tidy.length ? `labels: ${flowList(tidy)}` : null;
  if (!isYamlName(name)) {
    const front = entry ? `---${eol}${entry}${eol}---${eol}` : '';
    if (block) {
      return text.slice(0, block.start) + front + text.slice(block.end);
    }
    const bom = text.startsWith('\uFEFF') ? 1 : 0;
    return text.slice(0, bom) + front + text.slice(bom);
  }
  if (block) {
    const old = text.slice(block.start, block.end);
    const ending = old.endsWith('\n') ? (old.endsWith('\r\n') ? '\r\n' : '\n') : '';
    return text.slice(0, block.start) + (entry ? entry + ending : '') + text.slice(block.end);
  }
  if (!entry) {
    return text;
  }
  const lines = linesOf(text);
  const after = ['name', 'type']
    .map((key) => lines.findIndex((line) => new RegExp(`^${key}[ \\t]*:`).test(line.text)))
    .find((at) => at >= 0);
  if (after === undefined) {
    return entry + eol + text;
  }
  const at = offset(lines, entryEnd(lines, after), text);
  const before = text.slice(0, at);
  return before + (before.endsWith('\n') ? '' : eol) + entry + eol + text.slice(at);
}
