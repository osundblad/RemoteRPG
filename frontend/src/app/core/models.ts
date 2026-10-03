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

export interface BoardSnapshot {
  sessionId: string;
  sessionName: string;
  joinCode: string | null;
  mapImageId: string | null;
  /** GM option: every player may move every PC token. */
  playersMoveAnyPc: boolean;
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
  playersMoveAnyPc: boolean;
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
