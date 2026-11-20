/**
 * Reading and writing what the app remembers in the browser: layouts, choices, preferences, logins per tab. Storage
 * may be missing, blocked (a private window, cookies turned off) or full, and what is kept may be from an older version
 * or edited by hand; these helpers take all of that in their stride, so the app works without storage and only
 * forgets.
 */

/**
 * Which storage: {@code local} is the browser's, shared by its tabs and kept after closing it; {@code session} is the
 * tab's own, kept across reloads of that tab.
 */
export type StorageArea = 'local' | 'session';

/** A check that a value read back is of the shape expected. */
export type Guard<T> = (value: unknown) => value is T;

/** The storage of the area; reading the global itself throws where storage is blocked. */
function storageOf(area: StorageArea): Storage {
  return area === 'local' ? localStorage : sessionStorage;
}

/** The text kept under {@code key}; null when there is none or storage cannot be read. */
export function readString(key: string, area: StorageArea = 'local'): string | null {
  try {
    return storageOf(area).getItem(key);
  } catch {
    return null;
  }
}

/**
 * The value kept as JSON under {@code key}, when {@code guard} accepts it; {@code fallback} when nothing is kept, it is
 * not JSON, it is of the wrong shape or storage cannot be read.
 */
export function readJson<T>(
  key: string,
  guard: Guard<T>,
  fallback: T,
  area: StorageArea = 'local',
): T {
  const text = readString(key, area);
  if (text === null) {
    return fallback;
  }
  try {
    const value: unknown = JSON.parse(text);
    return guard(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Keeps {@code value} under {@code key}; nothing is kept when storage is blocked or full. */
export function write(key: string, value: string, area: StorageArea = 'local'): void {
  try {
    storageOf(area).setItem(key, value);
  } catch {
    // Remembering is a convenience only.
  }
}

/** Keeps {@code value} as JSON under {@code key}; nothing is kept when storage is blocked or full. */
export function writeJson(key: string, value: unknown, area: StorageArea = 'local'): void {
  try {
    storageOf(area).setItem(key, JSON.stringify(value));
  } catch {
    // Remembering is a convenience only.
  }
}

/** Forgets what is kept under {@code key}. */
export function remove(key: string, area: StorageArea = 'local'): void {
  try {
    storageOf(area).removeItem(key);
  } catch {
    // Without storage there is nothing to forget.
  }
}

/** Whether a value is a plain object (not null, not an array): the shape of a stored record. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a value is an array, of anything yet to be checked. */
export function isArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
