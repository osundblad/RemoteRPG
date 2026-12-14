import { RandomTable } from './generator-models';
import { NAME_ORDER } from './name-order';

/**
 * A label of tables and forms (Svartfolk, Människor), which says what they are, as the items carry it: under the name
 * most of them spell it, and how many carry it.
 */
export interface ItemLabel {
  /** The label whatever its case and spacing ({@link labelKey}): two labels of the same key are one. */
  key: string;
  name: string;
  count: number;
}

/** A label as it is compared: trimmed, its spaces collapsed, in lower case, so "svartfolk" and "Svartfolk" are one. */
export function labelKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/** Labels trimmed and once each whatever their case, as first written; blank ones left out. */
export function tidyLabels(labels: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const tidy: string[] = [];
  for (const label of labels) {
    const name = String(label ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    if (name && !seen.has(labelKey(name))) {
      seen.add(labelKey(name));
      tidy.push(name);
    }
  }
  return tidy;
}

/**
 * The labels the items carry, each item's labels in a list of their own: every label once, under the name most of
 * the items spell it (of names spelled as often, the first in code-point order), with how many items carry it, in
 * {@link NAME_ORDER}.
 */
export function countLabels(lists: readonly (readonly string[])[]): ItemLabel[] {
  const byKey = new Map<string, { count: number; spellings: Map<string, number> }>();
  for (const list of lists) {
    for (const name of tidyLabels(list)) {
      const key = labelKey(name);
      const label = byKey.get(key) ?? { count: 0, spellings: new Map<string, number>() };
      label.count++;
      label.spellings.set(name, (label.spellings.get(name) ?? 0) + 1);
      byKey.set(key, label);
    }
  }
  return [...byKey]
    .map(([key, { count, spellings }]) => ({
      key,
      count,
      name: [...spellings].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))[0][0],
    }))
    .sort((a, b) => NAME_ORDER.compare(a.name, b.name));
}

/**
 * Whether a word finds a label: the label holds it (ignoring case), or, for a word of five letters or more, one of the
 * label's words starts with all of the word but its last two letters (at least four), so that a word in another form
 * finds it: "människa" finds Människor, "humanoid" Humanoider. Only labels are matched this loosely: there are few of
 * them, chosen to be found.
 */
export function labelMatches(label: string, word: string): boolean {
  const name = labelKey(label);
  const typed = labelKey(word);
  if (!typed || name.includes(typed)) {
    return !!typed;
  }
  if ([...typed].length < 5) {
    return false;
  }
  const stem = [...typed].slice(0, Math.max(4, [...typed].length - 2)).join('');
  return name.split(/[\s\-–—/]+/).some((part) => part.startsWith(stem));
}

/** The operator that keeps only the items carrying a label: {@code label:Svartfolk}, {@code label:"Två ord"}. */
export const LABEL_OPERATOR = 'label:';

/** A part of a search as typed: where it is, its text, and for a {@code label:} part the label it names. */
export interface QueryToken {
  start: number;
  end: number;
  text: string;
  /** The label after {@code label:}, without quotes ('' when none is named yet); undefined for a plain word. */
  label?: string;
}

/** A search as typed: its plain words, the labels it asks for, and its parts. */
export interface Query {
  words: string[];
  labels: string[];
  tokens: QueryToken[];
}

/**
 * A search read into its parts, separated by spaces: {@code label:} (in any case) and a label, which may be in quotes
 * to hold spaces (a quote not yet closed runs to the end), or else a plain word.
 */
export function parseQuery(typed: string): Query {
  const tokens: QueryToken[] = [];
  let i = 0;
  while (i < typed.length) {
    if (/\s/.test(typed[i])) {
      i++;
      continue;
    }
    const start = i;
    if (typed.slice(i, i + LABEL_OPERATOR.length).toLowerCase() === LABEL_OPERATOR) {
      i += LABEL_OPERATOR.length;
      let label: string;
      if (typed[i] === '"') {
        const close = typed.indexOf('"', i + 1);
        const end = close < 0 ? typed.length : close;
        label = typed.slice(i + 1, end);
        i = close < 0 ? typed.length : close + 1;
      } else {
        const from = i;
        while (i < typed.length && !/\s/.test(typed[i])) {
          i++;
        }
        label = typed.slice(from, i);
      }
      tokens.push({ start, end: i, text: typed.slice(start, i), label: label.trim() });
      continue;
    }
    while (i < typed.length && !/\s/.test(typed[i])) {
      i++;
    }
    tokens.push({ start, end: i, text: typed.slice(start, i) });
  }
  return {
    tokens,
    words: tokens.filter((t) => t.label === undefined).map((t) => t.text),
    labels: tokens.flatMap((t) => (t.label ? [t.label] : [])),
  };
}

/** The {@code label:} part that names a label, in quotes when it holds a space. */
export function labelToken(name: string): string {
  return LABEL_OPERATOR + (/\s/.test(name) ? `"${name}"` : name);
}

/** What a search field may complete the part being typed to: what replaces it ({@code start} to {@code end}). */
export interface Completion {
  start: number;
  end: number;
  insert: string;
  /** What the list shows. */
  text: string;
  /** Shown after it, dimmed: how many carry a label, or what the operator does. */
  detail: string;
}

/** How many labels a completion list offers at most. */
const COMPLETIONS = 8;

/**
 * What the part of the search at the caret may be completed to: {@code label:} once three letters of it are typed,
 * and after {@code label:} the labels that what follows finds ({@link labelMatches}; all of them while nothing
 * follows), those starting with it first, leaving out those the search names already. A label is completed with a
 * space after it, ready for the next word; {@code label:} without, ready for its label.
 */
export function labelCompletions(
  typed: string,
  caret: number,
  labels: readonly ItemLabel[],
): Completion[] {
  const query = parseQuery(typed);
  const token = query.tokens.find((t) => t.start < caret && caret <= t.end);
  if (!token) {
    return [];
  }
  if (token.label === undefined) {
    const part = typed.slice(token.start, caret).toLowerCase();
    return part.length >= 3 &&
      caret === token.end &&
      LABEL_OPERATOR.startsWith(part) &&
      part !== LABEL_OPERATOR
      ? [{ ...token, insert: LABEL_OPERATOR, text: LABEL_OPERATOR, detail: 'find by label' }]
      : [];
  }
  const named = new Set(
    query.tokens.filter((t) => t !== token && t.label).map((t) => labelKey(t.label!)),
  );
  const typedLabel = token.label;
  const starts = (label: ItemLabel) =>
    typedLabel && label.key.startsWith(labelKey(typedLabel)) ? 0 : 1;
  return labels
    .filter(
      (label) => !named.has(label.key) && (!typedLabel || labelMatches(label.name, typedLabel)),
    )
    .sort((a, b) => starts(a) - starts(b) || NAME_ORDER.compare(a.name, b.name))
    .slice(0, COMPLETIONS)
    .map((label) => ({
      start: token.start,
      end: token.end,
      insert: labelToken(label.name) + ' ',
      text: label.name,
      detail: String(label.count),
    }));
}

/**
 * The search after a click on a label of the list: without that label when the search names it (exactly, whatever
 * its case), else the labels the search names and this one, ready for a word (the words typed to find the label are
 * dropped).
 */
export function toggleLabelQuery(typed: string, name: string): string {
  const query = parseQuery(typed);
  const key = labelKey(name);
  const named = query.tokens.find((t) => t.label && labelKey(t.label) === key);
  const kept = named
    ? query.tokens.filter((t) => t !== named)
    : [...query.tokens.filter((t) => t.label), { text: labelToken(name) }];
  const text = kept.map((t) => t.text).join(' ');
  return text ? text + ' ' : '';
}

/** Whether the search names this label (whatever its case), so the list shows it chosen. */
export function namesLabel(query: Query, name: string): boolean {
  const key = labelKey(name);
  return query.tokens.some((t) => t.label && labelKey(t.label) === key);
}

/** The table with these labels, right after its name; without the key when there are none. */
export function withTableLabels(table: RandomTable, labels: readonly string[]): RandomTable {
  const tidy = tidyLabels(labels);
  const { name, labels: _old, ...rest } = table;
  void _old;
  return (tidy.length ? { name, labels: tidy, ...rest } : { name, ...rest }) as RandomTable;
}
