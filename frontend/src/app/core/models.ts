export type Role = 'GM' | 'PLAYER';
export type TokenType = 'PC' | 'NPC';

export interface SessionInfo {
  sessionId: string;
  sessionName: string;
  /** Only present for the game master. */
  joinCode: string | null;
  participantId: string;
  displayName: string;
  role: Role;
}

export interface Participant {
  id: string;
  displayName: string;
  role: Role;
}

export interface Token {
  id: string;
  type: TokenType;
  label: string;
  x: number;
  y: number;
  color: string;
  ownerParticipantId: string | null;
  imageId: string | null;
}

export interface Stroke {
  id: string;
  color: string;
  width: number;
  /** Flat list: x0, y0, x1, y1, ... in map pixel coordinates. */
  points: number[];
}

/** GM controlled rules of a game. */
export interface SessionSettings {
  /** Every player may move every PC token, not just their own. */
  playersMoveAnyPc: boolean;
  /** Players may add PC tokens, which are automatically assigned to them. */
  playersAddTokens: boolean;
}

export interface BoardSnapshot {
  sessionId: string;
  sessionName: string;
  joinCode: string | null;
  mapImageId: string | null;
  settings: SessionSettings;
  tokens: Token[];
  strokes: Stroke[];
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
  | 'MAP_CHANGED'
  | 'SETTINGS_CHANGED'
  | 'PARTICIPANT_JOINED';

export interface BoardEvent {
  type: BoardEventType;
  token: Token | null;
  tokenId: string | null;
  /** False for in-flight drag updates that the server has not persisted. */
  settled: boolean;
  stroke: Stroke | null;
  strokeId: string | null;
  mapImageId: string | null;
  participant: Participant | null;
  /** Set for SETTINGS_CHANGED. */
  settings: SessionSettings | null;
}

export interface ServerError {
  status: number;
  message: string;
}

export interface AddTokenCommand {
  type: TokenType;
  label: string;
  x: number;
  y: number;
  color: string;
  ownerParticipantId: string | null;
  imageId: string | null;
}

/** What the add-token form produces; the page turns it into an {@link AddTokenCommand}. */
export interface NewToken {
  type: TokenType;
  label: string;
  color: string;
  ownerParticipantId: string | null;
  /** Optional picture to upload first (game master only). */
  image: File | null;
}
