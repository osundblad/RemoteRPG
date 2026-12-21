import { keyLabel } from '../core/settings.service';

/**
 * The tooltip of a row in the PC/NPC or object list: a click selects, and a double-click or the center key (the
 * "Center on the selected" shortcut, unless unset) centers the map on it too.
 */
export function centerTitle(name: string, key: string): string {
  const press = key ? ` or press ${keyLabel(key)}` : '';
  return `Select ${name}; double-click${press} to center the map on it`;
}

/** The center key as {@code aria-keyshortcuts} names it, or null (no attribute) when it is unset. */
export function centerKeys(key: string): string | null {
  return key ? keyLabel(key) : null;
}
