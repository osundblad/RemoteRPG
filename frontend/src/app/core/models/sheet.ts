/** How a sheet shows a stat with a modifier, 16 lowered to 12: "12 (-4)", "16 12" with 16 struck, or "16 ▼ 12". */
export type StatModifierStyle = 'DELTA' | 'STRUCK' | 'CHEVRON';

/** The sheet sections a derived value can be shown in, in the sheet's order. */
export const DERIVED_SECTIONS = ['stats', 'skills', 'hp', 'gear', 'weapons'] as const;
export type DerivedSection = (typeof DERIVED_SECTIONS)[number];

/**
 * A value every PC/NPC sheet shows at the end of its {@code section}, worked out by the server from the sheet's stats
 * with the {@code formula}, an expression that reads them by abbreviation: {@code $STY + $STO > 25 ? '+T6' : ''}. It
 * may roll on the tables of the campaign's tables project, as forms do: {@code $[skadebonus value=$STY+$STO]}.
 */
export interface DerivedValue {
  name: string;
  section: DerivedSection;
  formula: string;
}

/** A derived value worked out for a sheet: the {@code value}, or null with the {@code error} when it failed. */
export interface SheetValue {
  name: string;
  section: DerivedSection;
  value: string | null;
  error?: string | null;
}

/** A stat from the campaign's list, e.g. Strength STR; the abbreviation is its key in sheet files. */
export interface CampaignStat {
  id: string | null;
  name: string;
  abbreviation: string;
}

/**
 * An entry of the campaign's list of skills, which every sheet file lists: a skill, or with {@code group} the name of
 * the group the skills after it are in (a comment in the files).
 */
export interface CampaignSkill {
  id: string | null;
  name: string;
  group: boolean;
}

/**
 * A character's sheet, for the GM and the player controlling the PC: stat values by stat id, skills in order with the
 * experience collected in them (missing: 0), and max and current HP, in total (null when it has none) and by hit
 * location id. {@code tokenIds} are the character's tokens. {@code heldExperience} is the experience the GM has given
 * in a skill and not granted yet; only the GM gets it, and only when there is some.
 */
export interface CharacterSheet {
  characterId: string;
  tokenIds: string[];
  /** {@code modifier} is a temporary change on top of the value, e.g. -4 (missing: none). */
  stats: { statId: string; value: number; modifier?: number }[];
  skills: { name: string; value: number; experience?: number; heldExperience?: number | null }[];
  total: { max: number; current: number } | null;
  /** {@code ap} is the base armor points there (missing: 0); gear adds to it. */
  locations: { locationId: string; max: number; current: number; ap?: number }[];
  /** The base armor points of Total HP, used when the campaign has armor but no hit locations (missing: 0). */
  totalAp?: number;
  /** The character's own copies of gear and weapons, in order (missing: none). */
  gear?: Gear[];
  /**
   * The hit location table the character uses, whose locations {@code locations} are: the campaign's first unless the
   * sheet names another (missing or null: the first).
   */
  tableId?: string | null;
  /** The Markdown description the character's tokens share (missing or empty: none). */
  description?: string | null;
  /** The campaign's derived values worked out for this sheet, in the campaign's order (missing: none). */
  values?: SheetValue[];
}

/**
 * A piece of gear (armor, an item, an effect): in the campaign's library ({@code active} null), or on a sheet, where
 * its changes only apply while it is {@code active}. Armor points, which may be negative, at the hit location with
 * the {@code location} number (null: every location, or Total HP without locations), each location once; stats by
 * id and skills by name up or down. A new piece has no id until it is saved. A {@code weapon} also has
 * {@code damage}, e.g. "1T8", on a sheet a {@code durability} that wears down from {@code durabilityMax} (null:
 * none; in the library copies start at the max), and the name of the sheet's {@code skill} it is used with.
 */
export interface Gear {
  id: string | null;
  name: string;
  active: boolean | null;
  armor: GearArmor[];
  stats: { statId: string; change: number }[];
  skills: { name: string; change: number }[];
  weapon?: boolean;
  damage?: string | null;
  durability?: number | null;
  durabilityMax?: number | null;
  skill?: string | null;
}

/** Armor points a piece of gear gives at a hit location by number; null: at every location (or Total HP). */
export interface GearArmor {
  location: number | null;
  ap: number;
}

/**
 * Gear as a file writes it: whether it is {@code on} (sheets only; missing: on), armor points {@code ap} at every
 * location and {@code locationAp} by hit location number, stat changes by abbreviation and skill changes by name.
 * A weapon also has {@code damage}, the {@code skill} it is used with and a max {@code durability};
 * {@code durabilityCurrent} is how much is left (missing: what the sheet's weapon of the same name had, else all of
 * it).
 */
export interface GearInput {
  name: string;
  on?: boolean | null;
  ap?: number | null;
  locationAp?: Record<number, number> | null;
  stats?: Record<string, number> | null;
  skills?: Record<string, number> | null;
  damage?: string | null;
  skill?: string | null;
  durability?: number | null;
  durabilityCurrent?: number | null;
}

/**
 * A sheet as written in a sheet file: stat values by abbreviation, skills by name, and max HP in total and by hit
 * location number (e.g. "3"; the name in files from before locations had numbers). {@code experience} is the
 * experience collected in skills by name (missing: none). The server matches the names, ignoring case.
 * {@code heldExperience} is the experience the GM holds back, by name; the server only takes it from the GM, and
 * when it is missing keeps what the skills held. {@code hp.ap} is the base armor points of Total HP and
 * {@code hp.locationAp} those at the hit locations, by the same keys as the HP (missing: 0). {@code gear} replaces
 * the sheet's gear; when it is missing the sheet keeps its gear. {@code weapons} does the same for its weapons.
 */
export interface SheetInput {
  stats: Record<string, number>;
  skills: Record<string, number>;
  hp: {
    total: number | null;
    locations: Record<string, number>;
    ap?: number | null;
    locationAp?: Record<string, number> | null;
    /** The name of the hit location table the locations are of (missing or unknown: the campaign's first). */
    table?: string | null;
  };
  experience?: Record<string, number>;
  heldExperience?: Record<string, number>;
  gear?: GearInput[] | null;
  weapons?: GearInput[] | null;
  /** Replaces the description of all the character's tokens (missing: they keep it). */
  description?: string | null;
}

/**
 * A state from the campaign's list (stunned, prone, ...). {@code icon} names a built-in state icon; with
 * {@code hasDuration} it can be set for a number of turns. Without {@code mayAct} a PC/NPC in it is marked as having
 * acted, on maps with turns and states. A new state has no id until it is saved.
 */
export interface CampaignState {
  id: string | null;
  name: string;
  icon: string;
  hasDuration: boolean;
  mayAct: boolean;
}

/**
 * A hit location of one of the campaign's tables (head, chest, ...): the rolls {@code rollFrom..rollTo} (both
 * included) of the table's die hit it. A new location has no id until it is saved.
 */
export interface HitLocation {
  id: string | null;
  /**
   * What settings, sheet and campaign files refer to it by: unique in its table and kept when the location is
   * renamed or moved. Null for a new location that gets the next free number when saved.
   */
  number: number | null;
  name: string;
  rollFrom: number;
  rollTo: number;
  /** Where it sits in the table's figure of a body, or null when it is not placed. */
  box: HitLocationBox | null;
}

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the number of sides of the die its
 * locations are rolled with, the locations, and where Total HP sits in its figure. Each sheet uses one; the first is
 * the default. A new table has no id until it is saved.
 */
export interface HitLocationTable {
  id: string | null;
  /** Unique in the campaign, ignoring case: sheet files refer to the table by it. */
  name: string;
  die: number;
  locations: HitLocation[];
  /** Where Total HP sits in the figure, apart from the locations; null when it is not placed. */
  totalBox: HitLocationBox | null;
}

/**
 * A box in the figure's grid of {@link HIT_FIGURE_COLUMNS} by {@link HIT_FIGURE_ROWS} cells: top left corner and size,
 * in cells, snapped to half cells.
 */
export interface HitLocationBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const HIT_FIGURE_COLUMNS = 14;
export const HIT_FIGURE_ROWS = 10;

/**
 * The campaign's hit point settings: whether they are tracked, whether there is Total HP, and the hit location
 * tables, the first being the one of sheets without a table of their own. Total HP without locations is D&D style.
 */
export interface HitPoints {
  enabled: boolean;
  totalHpUsed: boolean;
  /** When not, the locations are kept for later. */
  hitLocationsUsed: boolean;
  tables: HitLocationTable[];
  /** Damage to a hit location also comes off Total HP, and healing it puts it back. */
  locationsReduceTotal: boolean;
  /**
   * PCs/NPCs have armor points, per hit location when those are used, otherwise for Total HP; only with hit points
   * (missing: not).
   */
  armorEnabled?: boolean;
}

/**
 * How wide a part of a sheet layout is in a row: {@code auto} as wide as what it shows, {@code share} a share of the
 * row's room ({@code value} its weight, 1 when missing), {@code fixed} {@code value} pixels. Missing: a share of 1.
 */
export interface SheetLayoutSize {
  mode: 'auto' | 'share' | 'fixed';
  value?: number | null;
}

/**
 * A part of the sheet in a layout: {@code description}, {@code stats}, {@code skills} (the skills of the groups not
 * placed on their own), {@code skills:<group name>}, {@code hp}, {@code gear} or {@code weapons}. {@code columns} is
 * how many of its items go on a line (missing: as many as fit, or one per line in lists). The stats block's
 * {@code order} is the stats' abbreviations in the order it shows them; those not in it come after, in the campaign's
 * order (missing: the campaign's order).
 */
export interface SheetLayoutBlock {
  kind: 'block';
  part: string;
  columns?: number | null;
  size?: SheetLayoutSize | null;
  order?: string[] | null;
}

/** Parts of a sheet layout side by side ({@code row}, wrapping when there is no room) or one below the other. */
export interface SheetLayoutGroup {
  kind: 'row' | 'column';
  children: SheetLayoutNode[];
  size?: SheetLayoutSize | null;
}

export type SheetLayoutNode = SheetLayoutBlock | SheetLayoutGroup;

/** How a campaign's sheets are laid out, as in a simple UI designer: a column of rows and blocks. */
export type SheetLayout = SheetLayoutGroup;
