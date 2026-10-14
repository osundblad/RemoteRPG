export type Role = 'GM' | 'PLAYER';
export type TokenType = 'PC' | 'NPC';
export type ImageType = 'TOKEN' | 'BACKGROUND';

/** Metadata about a stored image, without its bytes. */
export interface ImageInfo {
  id: string;
  name: string;
  type: ImageType;
  contentType: string;
  createdAt: string;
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
}

export interface Participant {
  id: string;
  displayName: string;
  role: Role;
  /** How present the participant is, from their heartbeat (within ~15s, ~30s, or longer ago). */
  presence: Presence;
}

/** Whether running a game needs a Google sign-in, and whether this visitor may. */
export interface AuthStatus {
  /** True when hosting requires a Google sign-in (the prod gate is on). */
  loginRequired: boolean;
  /** True when this visitor is allowed to create a game. */
  canHost: boolean;
  /** The signed-in Google email, when known. */
  email: string | null;
}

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
}

export interface Token {
  id: string;
  type: TokenType;
  label: string;
  /** GM-only free text about the token. Null for players (the server never sends it to them). */
  description: string | null;
  x: number;
  y: number;
  color: string;
  ownerParticipantId: string | null;
  imageId: string | null;
  /** How far the token sees, in board squares. Only PC tokens provide vision. */
  visionRadius: number;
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

export interface Stroke {
  id: string;
  color: string;
  width: number;
  /** Flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
  points: number[];
  /** Drawn by a player rather than the GM. */
  playerDrawn: boolean;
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
   * The board's top left corner in pixels, always whole squares. It is negative once the board has grown up or left;
   * everything on the board keeps its coordinates.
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
  /** The picture is drawn at this multiple of its natural size (1 = original), from the top left corner. */
  imageScale: number;
  /** Where the top left corner of the picture is on the board, in pixels. */
  imageOffsetX: number;
  imageOffsetY: number;
  /** Hide unexplored areas, and NPC tokens and drawings the PCs cannot see, from the players. */
  fogEnabled: boolean;
  /** Recalculate field of vision and explored areas whenever PCs or walls change; otherwise only on request. */
  autoRecalculateFog: boolean;
  /** Whether the players know about this map. The GM can hide and show maps. */
  revealed: boolean;
}

/** How many whole squares to add on each side of a board. Boards only grow. */
export interface BoardGrowth {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * WALL: solid, only the GM sees it. DOOR: players see it once explored; blocks vision until opened.
 * SECRET_DOOR: blocks like a wall and is hidden from players until the GM reveals it; it then works like a DOOR.
 */
export type WallKind = 'WALL' | 'DOOR' | 'SECRET_DOOR';

/** A vision blocker. The game master gets all of them, players only the doors in explored areas. */
export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: WallKind;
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
}

/** A map with everything on it. */
export interface MapState extends MapInfo {
  tokens: Token[];
  strokes: Stroke[];
  /** For players only the doors in explored areas. */
  walls: Wall[];
  /** GM gets every note; players only the revealed ones (without the GM section). */
  notes: Note[];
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
  | 'FOG_UPDATED'
  | 'MAP_ADDED'
  | 'MAP_UPDATED'
  | 'MAP_REMOVED'
  | 'SETTINGS_CHANGED'
  | 'PARTICIPANT_JOINED'
  | 'PARTICIPANT_CONNECTED'
  | 'PARTICIPANT_AWAY'
  | 'PARTICIPANT_DISCONNECTED'
  | 'PARTICIPANT_REMOVED'
  | 'GM_VIEW_REQUEST'
  | 'GM_VIEW';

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
  wall: Wall | null;
  wallId: string | null;
  note: Note | null;
  noteId: string | null;
  fogUpdate: FogUpdate | null;
  /** Set for MAP_ADDED and MAP_UPDATED. */
  map: MapInfo | null;
  /** Set for GM_VIEW: where the GM is looking, sent to a player who asked to follow. */
  gmView: GmView | null;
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
}

/**
 * Changes a token's name, description, color and picture. A null imageId removes the picture. The GM may edit any
 * token; a player may edit a token they own (the server keeps the description GM-only).
 */
export interface UpdateTokenCommand {
  tokenId: string;
  label: string;
  description: string;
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
  color: string;
  ownerParticipantId: string | null;
  /** Optional picture to upload first (game master only). */
  image: File | null;
  /** Optional existing token image to reuse instead of uploading (game master only). */
  imageId: string | null;
}
