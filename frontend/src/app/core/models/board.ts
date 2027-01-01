import { Combat, CombatLogLine } from './combat';
import { SquareScale } from './distances';
import type { GridShape, TokenSnap } from './session';
import type { MapKind, TravelMap } from './travel';
import { ResourceAmount } from './resources';
import { SheetInput, WeaponType } from './sheet';

export type TokenType = 'PC' | 'NPC';
/**
 * What the token form starts with: adding a token of a type, copying tokens from other maps (GM), or adding one from
 * a sheet file.
 */
export type NewTokenMode = TokenType | 'COPY' | 'IMPORT';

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
  /** How far of its vision it sees in the dark, in squares (missing: 0). On dark maps the rest must be lit. */
  darkSight?: number;
  /** The light it carries; null (or missing) for none. */
  light?: Light | null;
  /** How many squares across it is: ½, 1, 2, 3 or 4 (missing: 1; see core/token-size). */
  size?: number;
  /**
   * How high it is above the ground, in whole squares (below it when negative: burrowing, under water); missing: on
   * the ground. A copy on another map starts on the ground.
   */
  elevation?: number;
  /** How much of the resources everybody sees its character has: PCs only (missing: none). */
  resources?: ResourceAmount[];
}

/** The light of an object that shines, or that a token carries; it counts on dark maps. */
export interface Light {
  /** How far it reaches, in squares. */
  range: number;
  /** As #rrggbb. */
  color: string;
  /** How bright it is, from 0.1 to 1. */
  intensity: number;
  /** Whether walls and what else blocks the view stop it. */
  shadows: boolean;
  /** Whether it is lit. */
  lit: boolean;
  /** A token's: how long it burns from new, in seconds of in-game time; null or missing: for ever (the GM's). */
  burnsFor?: number | null;
  /** While lit and burning down: the in-game time it goes out, in seconds from Day 1 at 00:00. */
  outAt?: number | null;
  /** While not lit: how long it has left to burn, in seconds, 0 when it burnt out; null or missing: a new one. */
  left?: number | null;
}

/** A light a token carried that burnt out as the in-game time moved on. */
export interface LightOut {
  tokenId: string;
  mapId: string;
  /** The token's name. */
  label: string;
  /** The player who controls the PC; null for an NPC or a PC of nobody's. */
  ownerParticipantId: string | null;
}

/**
 * Where a light of a dark map shines: from its place as far as its radius (board pixels), on the cells it lights. Those
 * are fog cells in a box of {@code cols} by {@code rows} of them from ({@code left}, {@code top}), and the shorter of
 * two says which: {@code runs} (see `decodeRuns`), or the bits in {@code cells} (`row * cols + col`, see `decodeBits`). One whose place the players do not know comes
 * as if from the middle of the box, with a radius so large that it is as bright on all of its cells.
 */
export interface Glow {
  x: number;
  y: number;
  radius: number;
  color: string;
  intensity: number;
  left: number;
  top: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** For players only cells they have explored; the other one is null. */
  runs?: string | null;
  cells?: string | null;
}

/**
 * A weapon a token's character has on, with its damage (null: none) and durability; the durability numbers are for
 * the GM only (null: none, or not told). Its {@code type} (null: none) everybody is told, as its name.
 */
export interface Weapon {
  name: string;
  damage: string | null;
  durability: number | null;
  durabilityMax: number | null;
  type?: WeaponType | null;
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

/**
 * A campaign state a token is in; {@code turnsLeft} is null when it lasts until cleared. {@code turnOf} is the entry of
 * the map's fight on whose turns it counts down ("until the end of the caster's next turn"), rather than its own PC/NPC's;
 * null else, and for players when the turns left are the GM's.
 */
export interface TokenState {
  stateId: string;
  turnsLeft: number | null;
  turnOf?: string | null;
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
 * shown to them in explored areas. The GM moves and turns it; players only when {@link playersCanMove}. Nobody moves
 * or turns it on the map while it is {@link locked}.
 */
export interface MapObject {
  id: string;
  /** Its name in the object list. */
  name: string | null;
  /** Markdown about the object, shown to everybody who sees it; edited by the GM. */
  description: string | null;
  /** Null for a plain shape without an image. */
  imageId: string | null;
  /** The center, in map pixels. */
  x: number;
  y: number;
  /** Size in board squares before rotation; fractions allowed. */
  width: number;
  height: number;
  /** Clockwise, in degrees from 0 to 360. */
  rotation: number;
  playersCanMove: boolean;
  /**
   * Locked in place: nobody moves or turns it on the map, the GM included, until the GM unlocks it. The editor still
   * changes it. Unlocked, whoever could move it before can again.
   */
  locked: boolean;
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
  /**
   * A second picture drawn over the tokens, such as a tree's crown or a house's roof, and see-through while a token
   * is under it; null for none. An object with only this picture shows nothing beneath the tokens.
   */
  overheadImageId: string | null;
  /** The light it gives; null (or missing) for none. It shines whether the object is revealed or not. */
  light?: Light | null;
  /** Where it leads as stairs; null (or missing) for an ordinary object. */
  stairs?: Stairs | null;
}

/** Which way stairs are taken. */
export type StairsGoing = 'UP' | 'DOWN';

/** One way of stairs: they lead to the other object of the map with the same tag, whichever way that one goes. */
export interface StairsWay {
  /** What joins the two; only the GM is told it. */
  tag?: string | null;
  /**
   * Where on the object the way is walked, from its middle as parts of its width and height (-0.5 to 0.5), for a flight
   * that is not over its middle, as an L-turn's. Left out for the middle, and for players.
   */
  x?: number | null;
  y?: number | null;
}

/**
 * The ways an object leads as stairs, a middle floor's both up and down. Players only get the ways that work, without
 * their tags; the GM those without a match too.
 */
export interface Stairs {
  up?: StairsWay | null;
  down?: StairsWay | null;
}

/** That a PC or NPC took stairs: which way, and who took it. */
export interface StairsTaken {
  way: StairsGoing;
  byParticipantId: string;
  /** For the GM: the stairs it arrived on, when they are hidden from the players, who then cannot go back. */
  backHiddenId?: string | null;
}

/**
 * A floor: a closed polygon filled with a texture, which repeats at its own size whatever the polygon's. It lies on the
 * map's picture, under everything else, and blocks nothing.
 */
export interface Floor {
  id: string;
  name: string;
  /** Flat list of the corners: x0, y0, x1, y1, ... in map pixel coordinates; the last is joined to the first. */
  points: number[];
  /** The texture. */
  imageId: string;
  /** How many squares across one repeat of the texture covers. */
  tileSquares: number;
  /** How far the texture is turned, clockwise in degrees. */
  rotation: number;
  /** Where a repeat of the texture starts, in map pixels from the map's (0, 0). */
  offsetX: number;
  offsetY: number;
  /** How many squares in from its edge the floor fades; 0 for a sharp edge. */
  softEdge: number;
  /** How opaque it is drawn, from 0.1 (faint) to 1 (solid). */
  opacity: number;
  /** Floors with a higher stack order are drawn on top; a map's floors are kept sorted by it, bottom first. */
  stackOrder: number;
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

/** A map of the campaign, without its content. */
/** A rectangle of a map in board pixels, whole squares: where new PCs, NPCs or objects are put. */
export interface PlacementArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A change to a map's limits above and below the ground, in squares: either or both; one left out stays as it is. */
export interface ElevationLimits {
  highestAbove?: number;
  deepestBelow?: number;
}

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
  /**
   * Where new PCs, NPCs and objects are put; null (or missing, from an older server) for the default area, worked out
   * from the board's size (see placementAreas).
   */
  pcArea?: PlacementArea | null;
  npcArea?: PlacementArea | null;
  objectArea?: PlacementArea | null;
  /** The map is dark: the PCs see only what is lit, or within their dark sight (missing: it is not). */
  dark?: boolean;
  /** What a dark map looks like where nothing lights it, as #rrggbb. */
  ambientLight?: string;
  /** How bright the ambient light must be, in percent, for the PCs to see some way without lights. */
  ambientSight?: number;
  /** The picture has its light painted in, so none is drawn over it. */
  bakedLighting?: boolean;
  /**
   * The rock outside the walls is drawn with Dyson hatching, which each browser draws from the walls and floors it
   * has (missing: it is not).
   */
  hatching?: boolean;
  /** The color the hatching is drawn in, as #rrggbb; null or missing for the colors of the walls it lies along. */
  hatchingColor?: string | null;
  /**
   * How long a square of this map is, for a map of another scale than the campaign's (a land, a ship's deck); null or
   * missing: the campaign's (SessionSettings.distances).
   */
  scale?: SquareScale | null;
  /**
   * Where tokens may be put down on this map; the server puts them there whatever a client sends. Null or missing:
   * the campaign's (SessionSettings.tokenSnap), from before each map had its own.
   */
  tokenSnap?: TokenSnap | null;
  /**
   * Walls, closed doors and windows stop the tokens the players drag across them (missing: no, as on the maps from
   * before the option); the server stops them, at every wall, also those a player has not seen. Never the GM's.
   */
  wallsStopTokens?: boolean;
  /**
   * Where walls stop the players' tokens, a token dragged past a wall goes round the walls the player knows of by the
   * shortest way (missing: yes); a closed door still stops it. The player's own client finds the way.
   */
  wallsRouteTokens?: boolean;
  /**
   * While the fog follows the PCs by itself, what a PC sees on its way to where it is moved is explored too (missing:
   * yes); a way through a wall explores only where it lands.
   */
  exploreAlongWay?: boolean;
  /**
   * How far above the ground the PCs/NPCs on this map may go, in squares of where their feet are (missing: 0, not
   * at all); the server keeps the players within it, not the GM.
   */
  highestAbove?: number;
  /** How far below the ground they may go, in squares (missing: 0, not at all). */
  deepestBelow?: number;
  /** Whether the map's grid is squares or hexes (missing: squares). */
  gridShape?: GridShape;
  /** What the map is for (missing: a place, as every map from before travel maps). */
  kind?: MapKind;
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

/**
 * How thick a wall is drawn, centered on its line: thin is 5 pixels (as every wall was before walls had a thickness),
 * medium and thick as wide as the campaign sets them. Only the look: it blocks sight along its line.
 */
export type WallThickness = 'THIN' | 'MEDIUM' | 'THICK';

/**
 * How a wall's free ends are drawn: butt ends flat right at its end, round with a half circle as wide as the wall (as
 * every wall did before walls had ends of their own), square flat but half its width past its end. Where walls meet
 * they are drawn as one, with no ends there. Only the look: it blocks sight along its line.
 */
export type WallCap = 'BUTT' | 'ROUND' | 'SQUARE';

/** One of several walls sent at once. */
export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The points between its ends, x0, y0, x1, y1, ..., of a plain wall that bends. */
  bends?: readonly number[];
  /** The id the client made for the new wall, so it can remove it again to undo building it. */
  id?: string;
  /** The wall it is a copy of, when it was pasted. */
  copyOf?: string;
}

/** A vision blocker. The game master gets all of them, players only the doors and windows in explored areas. */
export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The points between its ends, x0, y0, x1, y1, ..., of a plain wall that bends; missing for a straight one. */
  bends?: readonly number[] | null;
  /**
   * The numbers of its lines (0 from its first end to its first bend) that are no wall: of one the players know only
   * parts of, they lead from one stretch seen to the next. Missing for none.
   */
  gaps?: readonly number[] | null;
  kind: WallKind;
  /** Whether a door or window is open. */
  doorOpen: boolean;
  /** Secret doors only: revealed by the GM, so it now works (and is shown to players) as a door, but stays dashed. */
  revealed: boolean;
  /** The color the GM drew it in (`#rrggbb`); null for walls drawn before colors existed, which keep the old look. */
  color: string | null;
  /** How thick a plain wall (or a hidden secret door, which looks like one) is drawn; missing: thin. */
  thickness?: WallThickness;
  /** How a plain wall's (or a hidden secret door's) free ends are drawn; missing: round. */
  cap?: WallCap;
}

/**
 * Fog bitmaps: bit `row * cols + col` (little-endian, Base64) says whether a cell is visible/explored. Cell (0, 0)
 * starts at the board's top left corner `(originX, originY)`. The edge of the view is drawn from these and the walls
 * known: the server tells nobody the exact fields of vision, whose corners would tell of walls not seen.
 */
export interface Fog {
  originX: number;
  originY: number;
  cellSize: number;
  cols: number;
  rows: number;
  visible: string;
  explored: string;
  /** Those of the visible cells the PCs see without light; null where that was not worked out: any of them may be. */
  dim?: string | null;
  /** GM only: what the players know of the map's walls, which a PC the GM drags finds its way round. */
  knownWalls?: readonly KnownWall[] | null;
}

/** How much of a wall the players know: the stretch from {@code from} to {@code to}, parts (0 to 1) of its length; there may be several of a wall that bends. */
export interface KnownWall {
  id: string;
  from: number;
  to: number;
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
  /** Missing from an older server, as {@link hiddenFloorIds}. */
  revealedFloors?: Floor[];
  hiddenFloorIds?: string[];
}

/**
 * A token someone else is dragging, as the viewer sees it: where it stood when the drag started, and the waypoints the
 * drag goes by (a player's; none for the GM's), in order.
 */
export interface OthersDrag {
  x: number;
  y: number;
  waypoints?: readonly { x: number; y: number }[];
}

/** A map with everything on it. */
export interface MapState extends MapInfo {
  /** What is on a travel map, which has none of the rest; null or missing for another map. */
  travel?: TravelMap | null;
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
  /** Where the lights of a dark map shine (missing: none). */
  glows?: Glow[];
  /** GM gets every floor; players those they have explored some of (missing: none). */
  floors?: Floor[];
  /** The fight on the map; null or missing when there is none. Players get what they may know of it. */
  combat?: Combat | null;
  /** The fight's log, oldest first, without the GM's lines for players; missing or empty without a fight. */
  combatLog?: CombatLogLine[];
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
  /** How many squares across the token is; left out, 1. */
  size?: number | null;
}

/**
 * Changes a token's name, color, picture and size. A null imageId removes the picture. The GM may edit any token; a
 * player may edit a token they own. The description is its character's, set with the sheet.
 */
export interface UpdateTokenCommand {
  tokenId: string;
  label: string;
  color: string;
  imageId: string | null;
  /**
   * How many squares across it is to be; left out, it stays as it is. A new size keeps the top left of its footprint
   * where it was.
   */
  size?: number;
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
 * GM only: places an object on the map, centered at (x, y), width by height squares. A round object is a disc width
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
  /** Markdown; none when missing or null. */
  description?: string | null;
}

/**
 * GM only: an object's name, picture, size, whether players may move it, whether it is locked in place, whether they
 * can see it, whether it blocks the PCs' view, whether it is round (a disc width squares across; the height is then ignored), its color and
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
  /** See {@link MapObject.locked}. */
  locked: boolean;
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
  /** The picture drawn over the tokens, see {@link MapObject.overheadImageId}; null removes it. */
  overheadImageId: string | null;
  /** The light it gives, see {@link MapObject.light}; null puts it away. Darkness gives none. */
  light: Light | null;
  /** Its tags as stairs; left out, it keeps those it has, and without a way (an empty object) it has none. */
  stairs?: Stairs;
}

/** A token on another map that can be copied onto the current one (GM only). */
export interface ImportableToken {
  id: string;
  label: string;
  type: TokenType;
  /** The map the token comes from, or the party it is only in, shown to the GM. */
  mapName: string;
  /** For a party of a travel map: what there is to know before it is added, such as the party it leaves. */
  note?: string;
  /** Whether it is where it would be added already, and is shown only to say so. */
  here?: boolean;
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
  /** How many squares across each token added is; left out, 1. */
  size?: number;
  /**
   * How many NPCs to add, numbered on from those of the map (left out: 1); a range in the name sets it instead, and
   * PCs are added one at a time.
   */
  count?: number;
  /**
   * NPCs rolled from a form, one each, in order; then as many are added, each with its own sheet. {@code label} names
   * them all when it is not empty, else each gets the name it rolled (numbered as Add to Map numbers them), and
   * {@code description} describes them all when it is not null, else each has the one it rolled.
   */
  rolled?: readonly RolledNpc[];
  /** The party of the travel map shown that it is to be in; left out on other maps. */
  partyId?: string;
}

/** An NPC a form made: its sheet, and the name and description it rolled (null: none). */
export interface RolledNpc {
  name: string | null;
  sheet: SheetInput;
  description: string | null;
}
