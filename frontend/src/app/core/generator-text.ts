/**
 * The table editor's text forms of a row's parts: {@code key: value} lines (weight mods, limits) and attribute lines
 * with comma separated values, quoted where a value holds a comma, and read back.
 */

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
