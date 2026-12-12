/** Whether the names are those of a range such as "Orc [2-5]", rather than the one name given. */
export function isRange(names: readonly string[], given: string): boolean {
  return names.length > 1 || names[0] !== given.trim();
}

/**
 * Expands a name like "Orc [2-5]" into ["Orc 2", "Orc 3", "Orc 4", "Orc 5"]. Returns the original label (trimmed)
 * when there is no valid ascending range. The count is capped so a huge range cannot flood the board.
 */
export function expandRange(label: string): string[] {
  const match = label.match(/^(.*?)\[(!)?(\d+)-(\d+)](.*)$/);
  if (!match) {
    return [label.trim()];
  }
  const [, before, hideRange, fromText, toText, after] = match;
  const from = Number(fromText);
  const to = Number(toText);
  if (to < from || to - from >= 50) {
    return [label.trim()];
  }
  const names: string[] = [];
  for (let n = from; n <= to; n++) {
    if (hideRange === '!') {
      names.push(`${before}${after}`.trim());
    } else {
      names.push(`${before}${n}${after}`.trim());
    }
  }
  return names;
}
