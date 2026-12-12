import { SheetInput } from './sheet';

/**
 * An NPC of the campaign's creature library, which only the GM sees: its sheet as a sheet file gives it (the
 * description included) and its tokens' look. Tokens made from it get copies of both.
 */
export interface Creature {
  /** Null for one not saved yet. */
  id: string | null;
  /** Unique in the library, ignoring case; never ending in a number, as its tokens are numbered. */
  name: string;
  sheet: SheetInput;
  /** How many squares across its tokens are. */
  size: number;
  color: string;
  /** Its tokens' picture, one of the campaign's; null: none. */
  imageId: string | null;
}

/**
 * Changes to the library: the creatures added (no id) or changed, and the ids of those removed; the others stay as
 * they are, so a creature saved meanwhile elsewhere is kept.
 */
export interface CreatureChanges {
  saved: Creature[];
  removed: string[];
}
