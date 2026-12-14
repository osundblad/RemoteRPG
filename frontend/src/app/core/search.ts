/**
 * Names in alphabetical order as the browser's language sorts them (in Swedish å, ä and ö after z), ignoring case,
 * with numbers by value (Orc 2 before Orc 10). The lists of tables, forms and creatures all sort by it, rather than
 * by the order the server's database gives, which depends on how that database was set up.
 */
export const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Something {@link search} found, how well, and why when only its text holds what was typed. */
export interface Found<T> {
  item: T;
  /** 0: one of its names starts with what was typed; 1: its names hold every word of it; 2: its text holds the rest. */
  rank: 0 | 1 | 2;
  /**
   * Found by its text (rank 2): the first line of the text that holds the words no name has, tidied to be shown under
   * the name ({@link shownLine}); null when its names hold every word.
   */
  line: string | null;
}

/** What {@link search} reads of each item. */
export interface SearchFields<T> {
  /** The name the list shows: what it is sorted by. */
  title: (item: T) => string;
  /** Every name it is known by: the list's, a form's file name without its extension, the name it gives its NPCs. */
  names: (item: T) => readonly (string | null | undefined)[];
  /** Its text, found after its names: a form's own text, what a table gives. */
  text?: (item: T) => string | null | undefined;
}

/**
 * The items that hold what was typed, the same way wherever tables, forms and creatures are listed: each word typed,
 * ignoring case, anywhere in one of their names or else in their text (anywhere, not only at the start of a word, as
 * Swedish puts the word that matters last: "alv" finds Blodsalv). Those whose name starts with it come first, then
 * those whose names hold it, then those found by their text; each group in {@link NAME_ORDER} by title. With nothing
 * typed, all of them in that order.
 */
export function search<T>(items: readonly T[], typed: string, fields: SearchFields<T>): Found<T>[] {
  const words = typed.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  const found: Found<T>[] = [];
  for (const item of items) {
    const names = fields
      .names(item)
      .filter((name): name is string => !!name)
      .map((name) => name.toLocaleLowerCase());
    const missing = words.filter((word) => !names.some((name) => name.includes(word)));
    if (!missing.length) {
      const starts = !whole || names.some((name) => name.startsWith(whole));
      found.push({ item, rank: starts ? 0 : 1, line: null });
      continue;
    }
    const text = fields.text?.(item) ?? '';
    const lower = text.toLocaleLowerCase();
    if (missing.every((word) => lower.includes(word))) {
      found.push({ item, rank: 2, line: matchingLine(text, missing) });
    }
  }
  return found.sort(
    (a, b) => a.rank - b.rank || NAME_ORDER.compare(fields.title(a.item), fields.title(b.item)),
  );
}

/** How far into a line shown a word found may start before the line is shown from just before it. */
const LEAD = 24;

/**
 * The first line holding every word, else the first holding the first word; tidied to be shown, and when what was
 * found starts far into it, from the start of that word on ("…halvt …"), so that a list cutting it short still shows
 * why it was found.
 */
function matchingLine(text: string, words: readonly string[]): string {
  const lines = text.split('\n').map((line) => ({ line, lower: line.toLocaleLowerCase() }));
  const hit =
    lines.find(({ lower }) => words.every((word) => lower.includes(word))) ??
    lines.find(({ lower }) => lower.includes(words[0]));
  const line = shownLine(hit?.line ?? '');
  const lower = line.toLocaleLowerCase();
  const starts = words.map((word) => lower.indexOf(word)).filter((at) => at >= 0);
  const at = starts.length ? Math.min(...starts) : 0;
  if (at <= LEAD) {
    return line;
  }
  const space = line.lastIndexOf(' ', at - 1);
  return '…' + line.slice(space >= at - 12 ? space + 1 : at);
}

/**
 * A line of a text as a list shows it under a name: without the marks around it that only format it (a list's
 * "- ", Markdown's ** and __, quotes around the whole line) and with its spaces collapsed.
 */
export function shownLine(line: string): string {
  return line
    .trim()
    .replace(/^(?:[-*>]\s+|#+\s*)/, '')
    .replace(/\*\*|__/g, '')
    .replace(/^(["'])(.*)\1$/, '$2')
    .replace(/\s+/g, ' ')
    .trim();
}
