/**
 * Words listed as a sentence reads them: "a", "a and b", "a, b and c" (no comma before the "and"); nothing for an
 * empty list.
 */
export function listed(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** A number with at least two digits, a 0 before a single one ("07"), as hours and minutes are written. */
export function twoDigits(n: number): string {
  return String(n).padStart(2, '0');
}
