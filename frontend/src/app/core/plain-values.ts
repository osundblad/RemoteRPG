/*
 * Reading plain values of a shape not known beforehand: a YAML file's entries, or JSON kept in the browser's storage.
 */

/** Whether a value is a plain object (not null, not an array): the shape of a record, or of a YAML map. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** How much is shown of a name or a value in a message, in characters, and of how many parts a map or list may be. */
const SHOWN_LENGTH = 200;
const SHOWN_PARTS = 50;

/** The text as a message shows it: cut when it is long, before the character at the cut, which may be half of one. */
export function cut(text: string): string {
  return text.length > SHOWN_LENGTH
    ? `${[...text.slice(0, SHOWN_LENGTH)].slice(0, -1).join('')}...`
    : text;
}

/**
 * A value as it is named in a message: a map or list as JSON, or {@code {...}} or {@code [...]} for a large one, which
 * a YAML file can repeat so often that writing them all would fill the memory; anything else as itself, cut when long.
 */
export function shown(value: unknown): string {
  if (typeof value !== 'object') {
    return cut(String(value));
  }
  let parts = 0;
  try {
    return cut(
      JSON.stringify(value, (_, part: unknown) => {
        if (++parts > SHOWN_PARTS) {
          throw new TooLarge(); // rather than going through all the rest
        }
        return typeof part === 'string' ? cut(part) : part;
      }),
    );
  } catch (e) {
    if (e instanceof TooLarge) {
      return Array.isArray(value) ? '[...]' : '{...}';
    }
    throw e;
  }
}

class TooLarge extends Error {}

/** The keys of {@code record} that are not among {@code known}, in the record's order. */
export function unknownKeys(record: Record<string, unknown>, known: readonly string[]): string[] {
  return Object.keys(record).filter((key) => !known.includes(key));
}

/** Whether a value is a whole number from {@code min} to {@code max}. */
export function wholeNumberIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** A yes/no entry: its value, or {@code fallback} when it is missing or not true or false. */
export function flag(
  fields: Record<string, unknown>,
  key: string,
  fallback: boolean,
  owner: string,
  ignored: string[],
): boolean {
  const value = fields[key];
  if (typeof value === 'boolean') {
    return value;
  }
  if (value !== undefined && value !== null) {
    ignored.push(`${owner} ${key} ${shown(value)}`);
  }
  return fallback;
}
