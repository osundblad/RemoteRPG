import { BoardEvent, BoardSnapshot, Participant, Stroke, Token } from './models';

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
    case 'MAP_CHANGED':
      return { ...state, mapImageId: event.mapImageId };
    case 'SETTINGS_CHANGED':
      return { ...state, settings: event.settings ?? state.settings };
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
