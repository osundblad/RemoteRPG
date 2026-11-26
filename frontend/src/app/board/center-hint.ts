import { keyLabel } from '../core/settings.service';

/**
 * The tooltip of a row in the PC/NPC or object list: a click selects, and a double-click or the centre key (the
 * "Centre on the selected" shortcut, unless unset) centres the map on it too.
 */
export function centerTitle(name: string, key: string): string {
  const press = key ? ` or press ${keyLabel(key)}` : '';
  return `Select ${name}; double-click${press} to centre the map on it`;
}

/** The centre key as {@code aria-keyshortcuts} names it, or null (no attribute) when it is unset. */
export function centerKeys(key: string): string | null {
  return key ? keyLabel(key) : null;
}
