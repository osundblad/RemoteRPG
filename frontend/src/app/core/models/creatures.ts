import { HitLocationTable } from './sheet';

/**
 * An NPC of the campaign's creature library, which only the GM sees: a form rolled anew for each NPC added from it
 * (see core/creature-form; one without dice gives the same NPC every time), and its NPCs' name, look and description.
 */
export interface Creature {
  /** Null for one not saved yet. */
  id: string | null;
  /** Unique in the library, ignoring case; never ending in a number, as its tokens are numbered. */
  name: string;
  /** The form: a sheet file in which values may roll ({@code ${3T6}}, {@code $[table]}). */
  form: string;
  /** The NPCs' description; null: each has the one its form rolls, if any. */
  description: string | null;
  /** How many squares across its tokens are. */
  size: number;
  color: string;
  /** Its tokens' picture, one of the campaign's; null: none. */
  imageId: string | null;
  /** The table project's form it was copied from, only to tell: later changes there do not reach it. */
  source: TableForm | null;
}

/** A form of a table project linked to the campaign: the project and the form's name, with its extension. */
export interface TableForm {
  projectId: string;
  name: string;
}

/** A creature's form rolled: the texts it gave, or why it could not be rolled. */
export interface CreatureRoll {
  rolls: string[] | null;
  problem: string | null;
}

/**
 * A table project linked to the campaign, as the campaign's GMs may read it whoever owns it: its name (null: it is
 * gone), its tables' names, its forms' text, and the bytes its tables take
 * (left out for a project the campaign does not link).
 */
export interface CampaignTableProject {
  id: string;
  name: string | null;
  tables: string[];
  forms: { name: string; content: string }[];
  tableBytes?: number;
}

/**
 * Changes to the library: the creatures added (no id) or changed, and the ids of those removed; the others stay as
 * they are, so a creature saved meanwhile elsewhere is kept.
 */
export interface CreatureChanges {
  saved: Creature[];
  removed: string[];
  /**
   * Hit location tables the saved creatures name, copied from table projects, which the campaign gets in the same save
   * unless it has a table of the name already (see {@link AddedHitLocationTables}); none when left out.
   */
  hitLocationTables?: HitLocationTable[];
}
