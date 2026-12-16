import { MAP_FOLDS_KEY, unfoldedKey } from '../app/board/panels/sheet-section';

/** The parts of the Map section, by the names they are remembered by, folded or not. */
export const MAP_PARTS = [
  'background',
  'fog',
  'light',
  'grid',
  'size',
  'scale',
  'hatching',
  'turns',
  'placement',
  'file',
] as const;

/** Remembers every part of the Map section unfolded, as a GM who opened them all, for tests of what is in them. */
export function unfoldMapParts(): void {
  localStorage.setItem(unfoldedKey(MAP_FOLDS_KEY), JSON.stringify(MAP_PARTS));
}

/** Forgets which parts of the Map section were folded and unfolded. */
export function forgetMapFolds(): void {
  localStorage.removeItem(MAP_FOLDS_KEY);
  localStorage.removeItem(unfoldedKey(MAP_FOLDS_KEY));
}
