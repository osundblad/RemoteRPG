/**
 * Whether two values have the same content, compared as JSON: for a computed signal over part of the board, whose
 * snapshot (on every reconnect or resync) brings new objects with the same content. With this as its {@code equal},
 * a draft linked to it is kept rather than started again from what has not changed.
 */
export function sameJson<T>(a: T, b: T): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
