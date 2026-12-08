/**
 * Whether two values have the same content, compared as JSON: for a computed signal over part of the board, whose
 * snapshot (on every reconnect or resync) brings new objects with the same content. With this as its {@code equal},
 * a draft linked to it is kept rather than started again from what has not changed. The order of an object's fields
 * does not count (the server writes a sheet layout's fields in another order than the client), that of a list does.
 */
export function sameJson<T>(a: T, b: T): boolean {
  return a === b || JSON.stringify(a, fieldsInOrder) === JSON.stringify(b, fieldsInOrder);
}

/** Each object with its fields sorted by name, so equal content is written alike whatever order it was built in. */
function fieldsInOrder(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) {
    sorted[key] = (value as Record<string, unknown>)[key];
  }
  return sorted;
}
