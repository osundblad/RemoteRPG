import { BoardEvent, BoardSnapshot, Participant, Stroke, Token, Wall } from './models';

export type BoardState = BoardSnapshot;

function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const index = list.findIndex((existing) => existing.id === item.id);
  if (index === -1) {
    return [...list, item];
  }
  const copy = list.slice();
  copy[index] = item;
  return copy;
}

/** Applies a server event to the board state. Pure and idempotent, so replays and duplicates are harmless. */
export function applyEvent(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'TOKEN_ADDED':
    case 'TOKEN_MOVED':
    case 'TOKEN_UPDATED':
      return event.token ? { ...state, tokens: upsert<Token>(state.tokens, event.token) } : state;
    case 'TOKEN_REMOVED':
      return { ...state, tokens: state.tokens.filter((t) => t.id !== event.tokenId) };
    case 'STROKE_ADDED':
      return event.stroke
        ? { ...state, strokes: upsert<Stroke>(state.strokes, event.stroke) }
        : state;
    case 'STROKE_ERASED':
      return { ...state, strokes: state.strokes.filter((s) => s.id !== event.strokeId) };
    case 'STROKES_CLEARED':
      return { ...state, strokes: [] };
    case 'PLAYER_STROKES_CLEARED':
      return { ...state, strokes: state.strokes.filter((s) => !s.playerDrawn) };
    case 'MAP_CHANGED':
      return { ...state, mapImageId: event.mapImageId };
    case 'SETTINGS_CHANGED':
      return { ...state, settings: event.settings ?? state.settings };
    case 'WALL_ADDED':
    case 'WALL_UPDATED':
      return event.wall ? { ...state, walls: upsert<Wall>(state.walls, event.wall) } : state;
    case 'WALL_REMOVED':
      return { ...state, walls: state.walls.filter((w) => w.id !== event.wallId) };
    case 'FOG_UPDATED': {
      const update = event.fogUpdate;
      if (!update) {
        return state;
      }
      const hiddenTokens = new Set(update.hiddenTokenIds);
      const hiddenStrokes = new Set(update.hiddenStrokeIds);
      let tokens = state.tokens.filter((t) => !hiddenTokens.has(t.id));
      for (const token of update.revealedTokens) {
        tokens = upsert<Token>(tokens, token);
      }
      let strokes = state.strokes.filter((s) => !hiddenStrokes.has(s.id));
      for (const stroke of update.revealedStrokes) {
        strokes = upsert<Stroke>(strokes, stroke);
      }
      const hiddenDoors = new Set(update.hiddenDoorIds);
      let walls = state.walls.filter((w) => !hiddenDoors.has(w.id));
      for (const door of update.revealedDoors) {
        walls = upsert<Wall>(walls, door);
      }
      return { ...state, fog: update.fog, tokens, strokes, walls };
    }
    case 'PARTICIPANT_JOINED':
      return event.participant
        ? { ...state, participants: upsert<Participant>(state.participants, event.participant) }
        : state;
  }
}

/** Optimistic local update of a token position (used while dragging). */
export function withTokenPosition(
  state: BoardState,
  tokenId: string,
  x: number,
  y: number,
): BoardState {
  return {
    ...state,
    tokens: state.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)),
  };
}
