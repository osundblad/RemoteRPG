import { LibraryLabel } from '../core/models';

/** How many labels a list shows at most; with hundreds, typing narrows them. */
export const LABEL_LIMIT = 30;

/** The labels a list shows for a search, and how many more match than it shows. */
export interface LabelMatches {
  shown: LibraryLabel[];
  more: number;
}

/**
 * The labels whose names contain the search (ignoring case), leaving out some, at most {@code limit} of them. Which
 * ones are shown: with an empty search the most used; otherwise those whose names start with the search first, then
 * the most used. They are listed A to Z.
 */
export function matchLabels(
  labels: readonly LibraryLabel[],
  query: string,
  leaveOut: ReadonlySet<string> = new Set(),
  limit = LABEL_LIMIT,
): LabelMatches {
  const search = query.trim().toLowerCase();
  const matching = labels.filter(
    (l) => !leaveOut.has(l.id) && l.name.toLowerCase().includes(search),
  );
  const byName = (a: LibraryLabel, b: LibraryLabel) => a.name.localeCompare(b.name);
  const starts = (l: LibraryLabel) => (search && l.name.toLowerCase().startsWith(search) ? 0 : 1);
  const shown = [...matching]
    .sort((a, b) => starts(a) - starts(b) || b.count - a.count || byName(a, b))
    .slice(0, limit)
    .sort(byName);
  return { shown, more: matching.length - shown.length };
}
