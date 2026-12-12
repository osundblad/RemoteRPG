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
  /**
   * The form it rolls for each NPC instead of giving them {@link sheet}, from a table project linked to the campaign;
   * null: its sheet. An NPC rolled from it takes the creature's name and look.
   */
  form: CreatureForm | null;
}

/** A form of a table project linked to the campaign: the project and the form's name, with its extension. */
export interface CreatureForm {
  projectId: string;
  name: string;
}

/**
 * A table project linked to the campaign, as the campaign's GMs may read it whoever owns it: its name (null: it is
 * gone), its tables' names, and its forms' text.
 */
export interface CampaignTableProject {
  id: string;
  name: string | null;
  tables: string[];
  forms: { name: string; content: string }[];
}

/**
 * Changes to the library: the creatures added (no id) or changed, and the ids of those removed; the others stay as
 * they are, so a creature saved meanwhile elsewhere is kept.
 */
export interface CreatureChanges {
  saved: Creature[];
  removed: string[];
}
