import type { ResourceAmount } from './resources';

/** How a sheet shows a stat with a modifier, 16 lowered to 12: "12 (-4)", "16 12" with 16 struck, or "16 ▼ 12". */
export type StatModifierStyle = 'DELTA' | 'STRUCK' | 'CHEVRON';

/**
 * The sheet sections a derived value can be shown in, in the sheet's order; {@code none}: in none of them (text can use
 * it by {@code {name}}, and a layout can place it on its own).
 */
export const DERIVED_SECTIONS = ['stats', 'skills', 'hp', 'gear', 'weapons', 'none'] as const;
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

/**
 * An attribute of the campaign's sheets, such as a race (files and pages call it an attribute, the code a field): each
 * sheet can have a value for it, which formulas read by the key ({@code $ras}), as text or as a number by its
 * {@code type}. With {@code choices} a value is one of them; without, any short text or any number.
 */
export interface SheetField {
  key: string;
  /** What sheets call it (missing: the key). */
  label?: string | null;
  /** The values it can have, in the order offered (missing or empty: any). */
  choices?: string[];
  /** What its values are (missing: text); a number is kept and shown as written (+2). */
  type?: 'TEXT' | 'NUMBER' | null;
}

/** The most attributes a campaign has, and the longest key, label and value the server takes. */
export const MAX_SHEET_FIELDS = 30;
export const MAX_FIELD_KEY = 20;
export const MAX_FIELD_LABEL = 40;
export const MAX_FIELD_CHOICES = 30;
export const MAX_FIELD_VALUE = 40;

/** What sheets call an attribute: its label, or its key without one. */
export function fieldLabel(field: SheetField): string {
  return field.label?.trim() || field.key;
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
  /** The values of the campaign's attributes by key, only those the sheet has (missing: none). */
  fields?: Record<string, string>;
  /** How much the character has of each of the campaign's resources it has, in the campaign's order (missing: none). */
  resources?: ResourceAmount[];
}

/**
 * A piece of gear (armor, an item, an effect): in the campaign's library ({@code active} null), or on a sheet, where
 * its changes only apply while it is {@code active}. Armor points, which may be negative, at the hit location with
 * the {@code location} number (null: every location, or Total HP without locations), each location once; stats by
 * id and skills by name up or down. A new piece has no id until it is saved. A {@code weapon} also has
 * {@code damage}, e.g. "1T8", on a sheet a {@code durability} that wears down from {@code durabilityMax} (null:
 * none; in the library copies start at the max), the name of the sheet's {@code skill} it is used with, and its
 * {@code weaponType} (null: none).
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
  weaponType?: WeaponType | null;
}

/** How a weapon is used: in close combat, thrown, or shooting from afar. */
export type WeaponType = 'melee' | 'thrown' | 'ranged';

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
 * it); {@code type} is its {@link WeaponType}.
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
  type?: WeaponType | null;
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
  /** The attributes' values by key; they replace the sheet's (missing: it keeps its own). */
  fields?: Record<string, string> | null;
  /** How much the character has of resources by name (missing: it keeps what it has). */
  resources?: Record<string, number> | null;
  /** The character's own maximums of resources by name; null takes the resource away (missing: it keeps its own). */
  resourceMax?: Record<string, number | null> | null;
}

/**
 * When a state set for a number of turns counts one down: at each new turn (or a fight's new round), or in a fight at
 * the start or the end of its PC/NPC's turn.
 */
export type StateCountsAt = 'NEW_ROUND' | 'TURN_START' | 'TURN_END';

/**
 * A state from the campaign's list (stunned, prone, ...). {@code icon} names a built-in state icon; with
 * {@code hasDuration} it can be set for a number of turns, counted down as {@code countsAt} says. Without
 * {@code mayAct} a PC/NPC in it is marked as having acted, on maps with turns and states. A new state has no id until
 * it is saved.
 */
export interface CampaignState {
  id: string | null;
  name: string;
  icon: string;
  hasDuration: boolean;
  mayAct: boolean;
  /** When its turns count down (missing in older data: at the new round). */
  countsAt?: StateCountsAt;
}

/**
 * One way a table's hit locations are rolled for (melee, ranged, ...): its name, unique in the table ignoring case,
 * and the number of sides of its die.
 */
export interface HitRoll {
  name: string;
  die: number;
}

/** The rolls {@code from..to} (both included) of a {@link HitRoll}'s die that hit a location. */
export interface RollRange {
  from: number;
  to: number;
}

/**
 * A hit location of one of the campaign's tables (head, chest, ...): for each of the table's {@link HitRoll hit
 * rolls}, the range of its die that hits it. A new location has no id until it is saved.
 */
export interface HitLocation {
  id: string | null;
  /**
   * What settings, sheet and campaign files refer to it by: unique in its table and kept when the location is
   * renamed or moved. Null for a new location that gets the next free number when saved.
   */
  number: number | null;
  name: string;
  /** Its range of each of the table's hit rolls, in the table's order; null where that roll never hits it. */
  rolls: (RollRange | null)[];
  /** Where it sits in the table's figure of a body, or null when it is not placed. */
  box: HitLocationBox | null;
}

/**
 * One of the campaign's hit location tables (humanoid, four-legged animal, ...): the ways its locations are rolled for
 * (melee, ranged, ..., each with its die), the locations, and where Total HP and the roll button sit in its figure.
 * Each sheet uses one; the first is the default. A new table has no id until it is saved.
 */
export interface HitLocationTable {
  id: string | null;
  /** Unique in the campaign, ignoring case: sheet files refer to the table by it. */
  name: string;
  /** At least one; the first is the one shown where there is no choosing. Names show only when there are several. */
  rolls: HitRoll[];
  locations: HitLocation[];
  /** Where Total HP sits in the figure, apart from the locations; null when it is not placed. */
  totalBox: HitLocationBox | null;
  /**
   * Where the button that rolls a hit location (on the die of the roll picked) sits in the figure; null (or missing,
   * from older servers and files) when the figure has none.
   */
  rollBox?: HitLocationBox | null;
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
  /**
   * A hit location rolled with the figure's roll button is rolled in the Dice log, for all to see; when not, only in
   * the figure (missing: in the log).
   */
  hitRollsInLog?: boolean;
}

/**
 * What adding hit location tables to a campaign did (copied from table projects, or brought by creatures that name
 * them): the names of those added, of those left out as the campaign had as many as it may, and its settings as
 * stored. A table whose name the campaign has already is neither added nor told: the campaign's own is used.
 */
export interface AddedHitLocationTables {
  added: string[];
  full: string[];
  hitPoints: HitPoints;
}

/**
 * How wide or tall a component of a sheet layout is: as wide as it is given ({@code fill}, the default width), as its
 * content ({@code content}, the default height) or {@code fixed} pixels ({@code value}). A fixed height scrolls inside.
 */
export interface SheetLayoutSize {
  mode: 'fill' | 'content' | 'fixed';
  value?: number | null;
}

/**
 * What every component of a sheet layout has, as in Android's LinearLayout: its {@code id} (unique in the layout), its
 * {@code width} and {@code height}, its {@code weight} (its share of a row's free room when it fills) and its
 * {@code minWidth} (how narrow it gets in a row before the row wraps).
 */
export interface SheetLayoutBase {
  id: string;
  width?: SheetLayoutSize | null;
  weight?: number | null;
  minWidth?: number | null;
  height?: SheetLayoutSize | null;
}

/**
 * Components in a {@code row} (side by side, wrapping when there is no room unless {@code wrap} is false) or a
 * {@code column} (one below the other), with a {@code title}, a {@code frame}, the {@code gap} between them and how
 * they {@code align} across the box's direction. Its {@code name} is what the designer's outline calls it; the sheet
 * does not show it.
 */
export interface SheetLayoutBox extends SheetLayoutBase {
  kind: 'box';
  orientation: 'row' | 'column';
  children: SheetLayoutNode[];
  name?: string | null;
  title?: string | null;
  frame?: 'none' | 'line' | 'filled' | null;
  gap?: 'none' | 'small' | 'normal' | 'large' | null;
  align?: 'start' | 'center' | 'end' | 'stretch' | null;
  wrap?: boolean | null;
}

/**
 * Where the value of a derived value or attribute placed on its own is: at the {@code right} edge, at the {@code left}
 * (right after the name) or {@code below} the name, centered.
 */
export type ValueAlign = 'left' | 'right' | 'below';

/**
 * How the stats (or a stat placed on its own) look: {@code rows}, a name and its value a line, or {@code compact},
 * inline without boxes; missing, each in a box.
 */
export type StatsLook = 'rows' | 'compact';

/**
 * How the hit points (or an HP row placed on its own) look: {@code bars}, a bar filled as far as the current HP,
 * {@code compact}, inline without the AP and hit roll columns, or {@code boxes}, a box each; missing, a table.
 */
export type HpLook = 'bars' | 'compact' | 'boxes';

/**
 * How the Attributes section looks: {@code list}, a name and its value a line, or {@code boxes}, the name above its
 * value, a box each; missing, side by side.
 */
export type FieldsLook = 'list' | 'boxes';

/**
 * How the gear looks: {@code names}, without what each does (shown on hover), or {@code chips}, side by side, a click
 * turning one on or off; missing, a list with what each does.
 */
export type GearLook = 'names' | 'chips';

/** A part's look, one of those of its kind. */
export type PartLook = StatsLook | HpLook | FieldsLook | GearLook;

/**
 * A part of the sheet: {@code description}, {@code stats}, {@code skills} (the skills of the groups not placed on their
 * own), {@code skills:<group>}, {@code hp}, {@code gear}, {@code weapons}, or one item on its own: {@code stat:<ABBR>},
 * {@code value:<derived value>}, {@code hp:total} or {@code hp:<hit location>}, which its section then leaves out.
 * {@code columns} is how many items go on a line, the stats' {@code order} their abbreviations in the order shown
 * (the rest after them), and {@code hideTitle} leaves the heading out. A derived value or an attribute
 * ({@code field:<key>}) placed on its own can have a {@code label}, what the sheet calls it instead of its own name, and
 * a {@code valueAlign}, where its value is (missing: {@code right}). The stats (or a stat), the hit points (or an HP
 * row), the Attributes section ({@code fields}) and the gear have a {@code look} (missing: the usual one; see
 * {@link PartLook}), and a part with values a sheet can have changed (stats, a stat, skills, a skill group, the
 * weapons) a {@code modifierStyle}, how such a value is shown (missing: as the campaign shows them).
 */
export interface SheetLayoutPart extends SheetLayoutBase {
  kind: 'part';
  part: string;
  columns?: number | null;
  order?: string[] | null;
  hideTitle?: boolean | null;
  label?: string | null;
  valueAlign?: ValueAlign | null;
  look?: PartLook | null;
  modifierStyle?: StatModifierStyle | null;
}

/** Words of the GM's on the sheet: a heading, a label or a note. */
export interface SheetLayoutText extends SheetLayoutBase {
  kind: 'text';
  text: string;
  style?: 'heading' | 'label' | 'note' | null;
}

/** Room between components; a line across the box's direction. */
export interface SheetLayoutSpacer extends SheetLayoutBase {
  kind: 'spacer' | 'divider';
}

export type SheetLayoutNode =
  SheetLayoutBox | SheetLayoutPart | SheetLayoutText | SheetLayoutSpacer;

/** How a campaign's sheets are laid out, as in a simple UI designer: a box of components. */
export type SheetLayout = SheetLayoutBox;

/** Another campaign of the GM's with layouts of its own, to copy into this one; the panel's null when it follows. */
export interface SheetLayoutSource {
  sessionId: string;
  name: string;
  layout: SheetLayout | null;
  panelLayout: SheetLayout | null;
}

/** A campaign's two layouts: the full sheet's (null: the default) and the Sheet panel's (null: as the full sheet). */
export interface SheetLayouts {
  layout: SheetLayout | null;
  panelLayout: SheetLayout | null;
}
