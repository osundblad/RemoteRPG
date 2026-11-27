/*
 * Reading plain values of a shape not known beforehand: a YAML file's entries, or JSON kept in the browser's storage.
 */

/** Whether a value is a plain object (not null, not an array): the shape of a record, or of a YAML map. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A value as it is named in a message: a map or list as JSON, anything else as itself. */
export function shown(value: unknown): string {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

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
