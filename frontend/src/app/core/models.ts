export type Role = 'GM' | 'PLAYER';
export type TokenType = 'PC' | 'NPC';
/**
 * What the token form starts with: adding a token of a type, copying tokens from other maps (GM), or adding one from
 * a sheet file.
 */
export type NewTokenMode = TokenType | 'COPY' | 'IMPORT';
export type ImageType = 'TOKEN' | 'BACKGROUND' | 'OBJECT';

/** Metadata about a stored image, without its bytes. */
export interface ImageInfo {
  id: string;
  name: string;
  /** Slash separated, e.g. "Monsters/Undead"; empty when the image is in no folder. */
  folder: string;
  type: ImageType;
  contentType: string;
  createdAt: string;
}

/** A picture in the server-wide image library, without its bytes. */
export interface LibraryImage {
  id: string;
  name: string;
  contentType: string;
  /** In pixels; null when the server could not measure it (WebP). */
  width: number | null;
  height: number | null;
  labels: { id: string; name: string }[];
  createdAt: string;
}

/** A label of the image library, with how many images carry it. */
export interface LibraryLabel {
  id: string;
  name: string;
  count: number;
}

/** A page of library images, and whether there are more after it. */
export interface LibraryPage {
  images: LibraryImage[];
  more: boolean;
}

/** What an image library import stored, and how many files in the archive were not images. */
export interface ImageImportResult {
  images: ImageInfo[];
  skipped: number;
}

/**
 * How present a participant is, from their heartbeat: CONNECTED while pinging, AWAY once the heartbeat has been quiet
 * for a while (e.g. a backgrounded tab), DISCONNECTED once it lapses.
 */
export type Presence = 'CONNECTED' | 'AWAY' | 'DISCONNECTED';

export interface SessionInfo {
  sessionId: string;
  sessionName: string;
  /** Only present for the game master. */
  joinCode: string | null;
  participantId: string;
  displayName: string;
  role: Role;
  /** The caller's own secret for coming back as the same participant. Never share it, except via a rejoin link. */
  rejoinKey: string;
  /** Whether the caller owns the campaign (see AccessControl.md). */
  owner?: boolean;
  /** A GM who entered as a player, and so acts as one. */
  asPlayer?: boolean;
}

/** Builds the URL of an image's bytes; with {@code size}, of a small copy for lists. */
export type ImageUrlBuilder = (imageId: string, size?: number) => string;

export interface Participant {
  id: string;
  displayName: string;
  role: Role;
  /** How present the participant is, from their heartbeat (within ~15s, ~30s, or longer ago). */
  presence: Presence;
  /** Signed in with Google rather than a guest: only they can be made GMs. */
  account?: boolean;
  /** The user who owns the campaign. */
  owner?: boolean;
  /** An admin or superadmin of the server. */
  admin?: boolean;
}

/** Whether running a game needs a Google sign-in, and whether this visitor may. */
export interface AuthStatus {
  /** True when hosting requires a Google sign-in (the prod gate is on). */
  loginRequired: boolean;
  /** True when this visitor is allowed to create a game. */
  canHost: boolean;
  /** The signed-in user's email, or their name when they have none (signed in only with Telegram). */
  email: string | null;
  /** What the signed-in user may do on the server (see AccessControl.md); null when not signed in. */
  role?: ServerRole | null;
  /** The ways to sign in this server offers. */
  providers?: SignInProvider[];
  /** Telegram's id for the server's bot, which opens Telegram's login page; null when Telegram is not offered. */
  telegramBotId?: string | null;
  /** The name the signed-in user is shown by: used, instead of asking, when they create or join a campaign. */
  displayName?: string | null;
}

/** A way to sign in (see AccessControl.md). */
export type SignInProvider = 'GOOGLE' | 'DISCORD' | 'TELEGRAM';

/** A signed-in user waiting for approval, an approved one, an admin, or a superadmin named in configuration. */
export type ServerRole = 'PENDING' | 'USER' | 'ADMIN' | 'SUPERADMIN';

/** A campaign summary available to game masters on the administration page. */
export interface AdminSession {
  id: string;
  name: string;
  joinCode: string;
  gameMaster: string;
  participantCount: number;
  mapCount: number;
  imageCount: number;
  createdAt: string;
  /** The email of the user who owns the campaign (see AccessControl.md), or null when nobody does. */
  ownerEmail: string | null;
  /** Whether the viewer may switch to the campaign and download it: its owner, or a superadmin. */
  canOpen: boolean;
}

/** A user on the users page (see AccessControl.md). */
export interface AdminUser {
  id: string;
  /** The name they are shown by: unique, changed by them or an admin. */
  displayName: string;
  /** Null for someone who signs in only with Telegram. */
  email: string | null;
  name: string | null;
  status: UserStatus;
  admin: boolean;
  /** Named in the configuration: cannot be changed on the page. */
  superadmin: boolean;
  createdAt: string;
  lastSignedInAt: string;
  /** The ways they sign in. */
  methods: SignInProvider[];
}

/** Waiting for an admin, approved, or blocked. */
export type UserStatus = 'PENDING' | 'APPROVED' | 'BLOCKED';

/** The vision radius, in board squares, a PC gets when the GM activates its vision, unless the map sets another. */
export const DEFAULT_VISION_RADIUS = 6;
/** The farthest a PC can see, in board squares. */
export const MAX_VISION_RADIUS = 30;

export interface Token {
  id: string;
  type: TokenType;
  label: string;
  /**
   * Markdown about the character, the same on all its tokens and shown to everybody who sees one; edited in the sheet
   * by the GM and the player controlling the PC.
   */
  description: string | null;
  x: number;
  y: number;
  color: string;
  ownerParticipantId: string | null;
  imageId: string | null;
  /** How far the token sees, in board squares. Only PC tokens provide vision. */
  visionRadius: number;
  /** Whether the players know about the token. PCs always are; new NPCs stay hidden until the GM reveals them. */
  revealed: boolean;
  /** Shared by a token and its copies on other maps, whatever they are called. Null for players. */
  characterId: string | null;
  /** The way the token faces: clockwise, in degrees from 0 to 360. */
  rotation: number;
  /** Whether it has acted in the map's current turn; only shown while the map tracks turns. */
  acted: boolean;
  /** The campaign states it is in, in the order they were set; only shown while the map uses states. */
  states: TokenState[];
  /** The hit locations (or Total HP) of its character that are hurt, while the campaign tracks hit points. */
  wounds: Wound[];
  /** The weapons its character has on (missing: none). */
  weapons?: Weapon[];
}

/**
 * A weapon a token's character has on, with its damage (null: none) and durability; the durability numbers are for
 * the GM only (null: none, or not told).
 */
export interface Weapon {
  name: string;
  damage: string | null;
  durability: number | null;
  durabilityMax: number | null;
}

/** How much of its max HP a location has lost: under 20%, under 60%, under all of it, or all of it. */
export type WoundLevel = 'LIGHT' | 'WOUNDED' | 'HEAVY' | 'DOWN';

/** A hurt hit location (or Total HP); {@code down} at 0 HP or below. The HP numbers are for the GM only. */
export interface Wound {
  name: string;
  down: boolean;
  currentHp: number | null;
  maxHp: number | null;
  level?: WoundLevel;
}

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

/** A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. */
export interface TokenState {
  stateId: string;
  turnsLeft: number | null;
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
 * A GM-authored note placed on a map, shown as a booklet. Hidden from players until the GM reveals it; players then
 * see the title and player section (both markdown). The GM section is never sent to players (null for them).
 */
export interface Note {
  id: string;
  title: string;
  /** Markdown shown to players with the title once revealed. */
  playerText: string;
  /** Markdown for the GM only. Null for players (the server never sends it to them). */
  gmText: string | null;
  x: number;
  y: number;
  /** Whether the players can see this note yet. */
  revealed: boolean;
}

/**
 * A picture placed on a map (a table, a chest), or a plain colored shape without an image (a pillar). Hidden from players until the GM reveals it, and with fog of war only
 * shown to them in explored areas. The GM always moves and turns it; players only when {@link playersCanMove}.
 */
export interface MapObject {
  id: string;
  /** Its name in the object list. */
  name: string | null;
  /** Markdown about the object, shown to everybody who sees it; edited by the GM. */
  description: string | null;
  /** Null for a plain shape without an image. */
  imageId: string | null;
  /** The centre, in map pixels. */
  x: number;
  y: number;
  /** Size in board squares before rotation; fractions allowed. */
  width: number;
  height: number;
  /** Clockwise, in degrees from 0 to 360. */
  rotation: number;
  playersCanMove: boolean;
  revealed: boolean;
  /** The PCs cannot see past it; once they see any of its sides they see all of it. */
  blocksVision: boolean;
  /** A disc {@link width} squares across instead of a rectangle; {@link height} is then equal to the width. */
  round: boolean;
  /** Objects with a higher stack order are drawn on top; a map's objects are kept sorted by it, bottom first. */
  stackOrder: number;
  /** As #rrggbb; the object is drawn in it when it has no image. */
  color: string;
  /**
   * Darkness: a line of sight reaches at most this many squares into it, from inside or outside; at 0 nothing in it
   * is seen. Null for an ordinary object.
   */
  visionLimit: number | null;
  /** How opaque it is drawn, image included, from 0.1 (faint) to 1 (solid). */
  opacity: number;
}

export interface Stroke {
  id: string;
  color: string;
  width: number;
  /** Flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
  points: number[];
  /** Drawn by a player rather than the GM. */
  playerDrawn: boolean;
  /** Who drew it; null for drawings older than this was recorded, and for imported ones. */
  authorParticipantId: string | null;
}

/** GM controlled rules of the whole campaign. Fog of war is configured per map. */
export interface SessionSettings {
  /** Every player may move every PC token, not just their own. */
  playersMoveAnyPc: boolean;
  /** Players may add PC tokens, which are automatically assigned to them. */
  playersAddTokens: boolean;
  /** Players may draw on the board and clear the players' drawings. */
  playersDraw: boolean;
  /** How thick (in world pixels) doors are drawn as rectangles. */
  doorThickness: number;
}

/** A map of the campaign, without its content. */
export interface MapInfo {
  id: string;
  name: string;
  mapImageId: string | null;
  /**
   * The board's top left corner in pixels, always whole squares. It is negative once the board has grown up or left,
   * positive once it has shrunk from there; everything on the board keeps its coordinates.
   */
  originX: number;
  originY: number;
  /** Size of the board in pixels (70 per square). */
  worldWidth: number;
  worldHeight: number;
  /** Whether the square grid is drawn over the map. */
  showGrid: boolean;
  /** Color of the grid lines, as #rrggbb. */
  gridColor: string;
  /** How strongly the grid shows, from 0.05 to 1. */
  gridOpacity: number;
  /** Color of the board as #rrggbb, shown wherever the background picture does not cover it. */
  backgroundColor: string;
  /** The picture is drawn at this multiple of its natural size (1 = original), from the top left corner. */
  imageScale: number;
  /** Where the top left corner of the picture is on the board, in pixels. */
  imageOffsetX: number;
  imageOffsetY: number;
  /** Hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
  fogEnabled: boolean;
  /** Recalculate field of vision and explored areas whenever PCs or walls change; otherwise only on request. */
  autoRecalculateFog: boolean;
  /** The vision radius, in board squares, a PC on this map gets when the GM activates its vision. */
  defaultVisionRadius: number;
  /** GM option: count turns and mark the PCs and NPCs that have acted in the current one. */
  turnsEnabled: boolean;
  /** The current turn, from 1. */
  turn: number;
  /** GM option: show the PCs' and NPCs' states and let them be set. */
  statesEnabled: boolean;
  /**
   * GM option, on by default: how many turns a state has left is shown to the GM only. The server leaves it out of
   * what it sends the players.
   */
  stateTurnsGmOnly: boolean;
  /** Whether the players know about this map. The GM can hide and show maps. */
  revealed: boolean;
  /** The place of the map's tab, lowest leftmost. */
  sortOrder: number;
}

/** How many whole squares to add on each side of a board; a negative number removes squares from that side. */
export interface BoardGrowth {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * WALL: solid, only the GM sees it. DOOR: players see it once explored; blocks vision until opened.
 * SECRET_DOOR: blocks like a wall and is hidden from players until the GM reveals it; it then works like a DOOR.
 * WINDOW: works like a DOOR; open (no shutters or curtains) it lets vision through, closed it blocks it.
 */
export type WallKind = 'WALL' | 'DOOR' | 'SECRET_DOOR' | 'WINDOW';

/** One straight piece of a wall, as sent when adding several at once. */
export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The id the client made for the new wall, so it can remove it again to undo building it. */
  id?: string;
}

/** A vision blocker. The game master gets all of them, players only the doors and windows in explored areas. */
export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: WallKind;
  /** Whether a door or window is open. */
  doorOpen: boolean;
  /** Secret doors only: revealed by the GM, so it now works (and is shown to players) as a door, but stays dashed. */
  revealed: boolean;
  /** The color the GM drew it in (`#rrggbb`); null for walls drawn before colors existed, which keep the old look. */
  color: string | null;
}

/**
 * Fog bitmaps: bit `row * cols + col` (little-endian, Base64) says whether a cell is visible/explored. Cell (0, 0)
 * starts at the board's top left corner `(originX, originY)`.
 */
export interface Fog {
  originX: number;
  originY: number;
  cellSize: number;
  cols: number;
  rows: number;
  visible: string;
  explored: string;
  /** The PCs' exact fields of vision (Base64, see `decodeSights`), so the edge of the view can be drawn sharply. */
  sight: string;
}

export interface FogUpdate {
  /** Null when fog of war was switched off. */
  fog: Fog | null;
  revealedTokens: Token[];
  hiddenTokenIds: string[];
  revealedStrokes: Stroke[];
  hiddenStrokeIds: string[];
  /** Walls and doors that just became known, or that replace a known one with a new look (a found secret door). */
  revealedWalls: Wall[];
  hiddenWallIds: string[];
  revealedObjects: MapObject[];
  hiddenObjectIds: string[];
}

/** A map with everything on it. */
export interface MapState extends MapInfo {
  tokens: Token[];
  strokes: Stroke[];
  /** For players only the doors in explored areas. */
  walls: Wall[];
  /** GM gets every note; players only the revealed ones (without the GM section). */
  notes: Note[];
  /** GM gets every object; players only the revealed ones they may see (without names). */
  objects: MapObject[];
  /** Null when fog of war is off. */
  fog: Fog | null;
}

export interface BoardSnapshot {
  sessionId: string;
  sessionName: string;
  joinCode: string | null;
  settings: SessionSettings;
  /** The GM gets every map; players only the revealed ones. */
  maps: MapState[];
  participants: Participant[];
  /** The campaign's list of PC/NPC states. */
  states: CampaignState[];
  hitPoints: HitPoints;
  /** The campaign's list of stats. */
  stats: CampaignStat[];
  /** The campaign's list of skills, with its groups. */
  skills: CampaignSkill[];
  /** PCs/NPCs collect experience in their skills (missing: not). */
  trackExperience?: boolean;
  /** How sheets show stats with a temporary modifier (missing: CHEVRON). */
  statModifierStyle?: StatModifierStyle;
  /** The campaign's library of gear (missing: none). */
  gear?: Gear[];
  /** What every sheet shows worked out from its stats (missing: none). */
  derivedValues?: DerivedValue[];
  /**
   * The generator projects whose tables the derived values may roll on, in order: of tables with the same name the
   * one of the project highest up counts (missing: none).
   */
  tablesProjectIds?: string[];
  /** The campaign's recent rolls the viewer may see, oldest first (missing: none). */
  rolls?: Roll[];
}

/** A rolled term: dice (sides above 0) with the faces that came up, or a plain number; value includes the sign. */
export interface RolledTerm {
  sign: number;
  count: number;
  sides: number;
  dice: number[];
  value: number;
}

/** A part of a roll, named by a word in the notation (e.g. "sb" in "1T6+1 sb: +T4"); the first is often unnamed. */
export interface RolledPart {
  label: string | null;
  terms: RolledTerm[];
  total: number;
}

/** The dice rolled for one PC in a roll for all PCs: its token and its name on the map. */
export interface PcRoll {
  tokenId: string;
  name: string;
  results: RollResult[];
}

/** One of the separate rolls written together, e.g. the d6+1 of "d20 d20 d6+1": its parts and its own total. */
export interface RollResult {
  parts: RolledPart[];
  total: number;
}

/**
 * A roll of the dice in the campaign's log. A hidden roll is seen only by the GM and the one who rolled it. Each
 * separate roll written together has its own result. A roll for all PCs has the results for each PC in
 * {@link pcs}, sorted by name, and no results of its own.
 */
export interface Roll {
  id: string;
  participantId: string;
  /** The roller's name when they rolled. */
  name: string;
  /** What was rolled, as written, e.g. "2d6+1". */
  notation: string;
  /** One for "2d6+1", three for "d20 d20 d6+1"; none for a roll for all PCs. */
  results: RollResult[];
  hidden: boolean;
  /** When, as an ISO timestamp. */
  at: string;
  /** One result per PC for a roll for all PCs (missing or empty: an ordinary roll). */
  pcs?: PcRoll[];
}

export type BoardEventType =
  | 'TOKEN_ADDED'
  | 'TOKEN_MOVED'
  | 'TOKEN_UPDATED'
  | 'TOKEN_REMOVED'
  | 'STROKE_ADDED'
  | 'STROKE_ERASED'
  | 'STROKES_CLEARED'
  | 'PLAYER_STROKES_CLEARED'
  | 'WALL_ADDED'
  | 'WALL_UPDATED'
  | 'WALL_REMOVED'
  | 'NOTE_ADDED'
  | 'NOTE_MOVED'
  | 'NOTE_UPDATED'
  | 'NOTE_REMOVED'
  | 'OBJECT_ADDED'
  | 'OBJECT_MOVED'
  | 'OBJECT_UPDATED'
  | 'OBJECT_REMOVED'
  | 'FOG_UPDATED'
  | 'MAP_ADDED'
  | 'MAP_UPDATED'
  | 'MAP_REMOVED'
  | 'SETTINGS_CHANGED'
  | 'SESSION_RENAMED'
  | 'STATES_CHANGED'
  | 'HIT_POINTS_CHANGED'
  | 'STATS_CHANGED'
  | 'SKILLS_CHANGED'
  | 'GEAR_CHANGED'
  | 'SHEET_CHANGED'
  | 'PARTICIPANT_JOINED'
  | 'PARTICIPANT_CONNECTED'
  | 'PARTICIPANT_AWAY'
  | 'PARTICIPANT_DISCONNECTED'
  | 'PARTICIPANT_REMOVED'
  | 'PARTICIPANT_UPDATED'
  | 'GM_VIEW_REQUEST'
  | 'GM_VIEW'
  | 'PING'
  | 'ROLLED';

/** Someone pointed at a spot on a map. With {@code pull} (GM only) everybody's view jumps there. */
export interface Ping {
  participantId: string;
  x: number;
  y: number;
  pull: boolean;
}

/** Where the GM is looking: a map and the view onto it, shared with a player who asks to follow. */
export interface GmView {
  mapId: string;
  centerX: number;
  centerY: number;
  scale: number;
}

export interface BoardEvent {
  type: BoardEventType;
  /** The map the event concerns; null for campaign wide events. */
  mapId: string | null;
  token: Token | null;
  tokenId: string | null;
  /** False for in-flight drag updates that the server has not persisted. */
  settled: boolean;
  stroke: Stroke | null;
  strokeId: string | null;
  participant: Participant | null;
  /** Set for SETTINGS_CHANGED. */
  settings: SessionSettings | null;
  /** Set for SESSION_RENAMED: the campaign's new name. */
  sessionName?: string | null;
  wall: Wall | null;
  wallId: string | null;
  note: Note | null;
  noteId: string | null;
  fogUpdate: FogUpdate | null;
  /** Set for MAP_ADDED and MAP_UPDATED. */
  map: MapInfo | null;
  /** Set for GM_VIEW: where the GM is looking, sent to a player who asked to follow. */
  gmView: GmView | null;
  /** Set for PING. */
  ping?: Ping | null;
  /** Set for ROLLED. */
  roll?: Roll | null;
  /** Set for OBJECT_ADDED, OBJECT_MOVED and OBJECT_UPDATED. */
  object?: MapObject | null;
  /** Set for OBJECT_REMOVED. */
  objectId?: string | null;
  /** Set for STATES_CHANGED: the campaign's new list of states. */
  states?: CampaignState[] | null;
  /** Set for HIT_POINTS_CHANGED: the campaign's new hit point settings. */
  hitPoints?: HitPoints | null;
  /** Set for STATS_CHANGED: the campaign's new list of stats. */
  stats?: CampaignStat[] | null;
  /** Set for STATS_CHANGED: how sheets show stats with a temporary modifier. */
  statModifierStyle?: StatModifierStyle | null;
  /** Set for STATS_CHANGED: what every sheet shows worked out from its stats. */
  derivedValues?: DerivedValue[] | null;
  /** Set for STATS_CHANGED: the generator projects whose tables they may roll on, the one highest up first. */
  tablesProjectIds?: string[] | null;
  /** Set for SKILLS_CHANGED: the campaign's new list of skills. */
  skills?: CampaignSkill[] | null;
  /** Set for SKILLS_CHANGED: whether PCs/NPCs collect experience in their skills. */
  trackExperience?: boolean | null;
  /** Set for SHEET_CHANGED, which only the GM and the player controlling the PC get. */
  sheet?: CharacterSheet | null;
  /** Set for GEAR_CHANGED: the campaign's new library of gear. */
  gear?: Gear[] | null;
}

export interface ServerError {
  status: number;
  message: string;
}

export interface AddTokenCommand {
  type: TokenType;
  label: string;
  description: string | null;
  x: number;
  y: number;
  color: string;
  ownerParticipantId: string | null;
  imageId: string | null;
  /** Gives the new character this sheet, at full HP. */
  sheet?: SheetInput | null;
}

/**
 * Changes a token's name, color and picture. A null imageId removes the picture. The GM may edit any token; a player
 * may edit a token they own. The description is its character's, set with the sheet.
 */
export interface UpdateTokenCommand {
  tokenId: string;
  label: string;
  color: string;
  imageId: string | null;
}

/** Places a new note (booklet) on a map. The id is generated by the client so the editor can open at once. */
export interface AddNoteCommand {
  id: string;
  title: string;
  x: number;
  y: number;
}

/** GM only: sets a note's title, its player and GM markdown sections, and whether players can see it. */
export interface UpdateNoteCommand {
  noteId: string;
  title: string;
  playerText: string;
  gmText: string;
  revealed: boolean;
}

/**
 * GM only: places an object on the map, centred at (x, y), width by height squares. A round object is a disc width
 * squares across; the height is then ignored. Without an image it is a plain shape in its color.
 */
export interface AddObjectCommand {
  name: string;
  imageId: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  round: boolean;
  color: string;
}

/**
 * GM only: an object's name, picture, size, whether players may move it, whether they can see it, whether it blocks
 * the PCs' view, whether it is round (a disc width squares across; the height is then ignored), its color and
 * whether it is darkness.
 */
export interface UpdateObjectCommand {
  objectId: string;
  name: string;
  /** Null removes the image, leaving a plain shape in the object's color. */
  imageId: string | null;
  width: number;
  height: number;
  playersCanMove: boolean;
  revealed: boolean;
  blocksVision: boolean;
  round: boolean;
  color: string;
  /** Markdown. */
  description: string;
  /** Makes the object darkness, see {@link MapObject.visionLimit}; null makes it an ordinary object. */
  visionLimit: number | null;
  /** From 0.1 to 1; left out, the object keeps its opacity. */
  opacity?: number;
}

/** A token on another map that can be copied onto the current one (GM only). */
export interface ImportableToken {
  id: string;
  label: string;
  type: TokenType;
  /** The map the token comes from, shown to the GM. */
  mapName: string;
}

/** What the add-token form produces; the page turns it into an {@link AddTokenCommand}. */
export interface NewToken {
  type: TokenType;
  label: string;
  /** Markdown, or null for none. */
  description: string | null;
  color: string;
  ownerParticipantId: string | null;
  /** Optional picture to upload first (game master only). */
  image: File | null;
  /** Optional existing token image to reuse instead of uploading (game master only). */
  imageId: string | null;
  /** The sheet from an imported sheet file; every token added gets its own copy. */
  sheet?: SheetInput | null;
}
