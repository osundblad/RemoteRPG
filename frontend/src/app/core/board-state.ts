import {
  BoardEvent,
  BoardEventType,
  BoardSnapshot,
  MapInfo,
  MapState,
  Note,
  Participant,
  Presence,
  Stroke,
  Token,
  Wall,
} from './models';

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

const MAP_EVENTS = new Set(['MAP_ADDED', 'MAP_UPDATED', 'MAP_REMOVED']);
const CAMPAIGN_EVENTS = new Set([
  'SETTINGS_CHANGED',
  'PARTICIPANT_JOINED',
  'PARTICIPANT_CONNECTED',
  'PARTICIPANT_AWAY',
  'PARTICIPANT_DISCONNECTED',
  'PARTICIPANT_REMOVED',
]);

/** Applies a server event to the board state. Pure and idempotent, so replays and duplicates are harmless. */
export function applyEvent(state: BoardState, event: BoardEvent): BoardState {
  if (CAMPAIGN_EVENTS.has(event.type)) {
    return applyCampaignEvent(state, event);
  }
  if (MAP_EVENTS.has(event.type)) {
    return applyMapEvent(state, event);
  }
  // Everything else happens on one map. Unknown maps are ignored: the server only sends events for maps the
  // receiver knows, and the store resyncs when a map shows up.
  const mapId = event.mapId;
  const map = mapId ? state.maps.find((m) => m.id === mapId) : undefined;
  if (!map) {
    return state;
  }
  const updated = applyMapContentEvent(map, event);
  return updated === map
    ? state
    : { ...state, maps: state.maps.map((m) => (m.id === map.id ? updated : m)) };
}

/**
 * True when an event announces a map the state does not have yet, e.g. the GM just revealed it. Its content then
 * has to be loaded with a snapshot, because the server sends no events for hidden maps.
 */
export function needsSync(state: BoardState, event: BoardEvent): boolean {
  if ((event.type === 'MAP_ADDED' || event.type === 'MAP_UPDATED') && event.map) {
    const id = event.map.id;
    return !state.maps.some((m) => m.id === id);
  }
  return false;
}

function applyCampaignEvent(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'SETTINGS_CHANGED':
      return { ...state, settings: event.settings ?? state.settings };
    case 'PARTICIPANT_JOINED':
      return event.participant
        ? {
            ...state,
            participants: upsert<Participant>(state.participants, {
              ...event.participant,
              presence: 'CONNECTED',
            }),
          }
        : state;
    case 'PARTICIPANT_CONNECTED':
    case 'PARTICIPANT_AWAY':
    case 'PARTICIPANT_DISCONNECTED':
      return event.participant
        ? {
            ...state,
            participants: setPresence(
              state.participants,
              event.participant.id,
              presenceFromEvent(event.type),
            ),
          }
        : state;
    case 'PARTICIPANT_REMOVED':
      return event.participant
        ? {
            ...state,
            participants: state.participants.filter((p) => p.id !== event.participant!.id),
          }
        : state;
    default:
      return state;
  }
}

/** The presence a PARTICIPANT_* presence event announces. */
function presenceFromEvent(type: BoardEventType): Presence {
  if (type === 'PARTICIPANT_CONNECTED') {
    return 'CONNECTED';
  }
  return type === 'PARTICIPANT_AWAY' ? 'AWAY' : 'DISCONNECTED';
}

/** Sets a participant's presence, leaving the rest of the list untouched. */
function setPresence(
  participants: readonly Participant[],
  id: string,
  presence: Presence,
): Participant[] {
  return participants.map((p) => (p.id === id ? { ...p, presence } : p));
}

function applyMapEvent(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'MAP_ADDED':
    case 'MAP_UPDATED': {
      const info = event.map;
      if (!info) {
        return state;
      }
      const existing = state.maps.find((m) => m.id === info.id);
      return {
        ...state,
        maps: existing
          ? state.maps.map((m) => (m.id === info.id ? mergeInfo(m, info) : m))
          : [...state.maps, { ...info, tokens: [], strokes: [], walls: [], notes: [], fog: null }],
      };
    }
    case 'MAP_REMOVED':
      return { ...state, maps: state.maps.filter((m) => m.id !== event.mapId) };
    default:
      return state;
  }
}

function mergeInfo(map: MapState, info: MapInfo): MapState {
  return { ...map, ...info };
}

function applyMapContentEvent(map: MapState, event: BoardEvent): MapState {
  switch (event.type) {
    case 'TOKEN_ADDED':
    case 'TOKEN_MOVED':
    case 'TOKEN_UPDATED':
      return event.token ? { ...map, tokens: upsert<Token>(map.tokens, event.token) } : map;
    case 'TOKEN_REMOVED':
      return { ...map, tokens: map.tokens.filter((t) => t.id !== event.tokenId) };
    case 'STROKE_ADDED':
      return event.stroke ? { ...map, strokes: upsert<Stroke>(map.strokes, event.stroke) } : map;
    case 'STROKE_ERASED':
      return { ...map, strokes: map.strokes.filter((s) => s.id !== event.strokeId) };
    case 'STROKES_CLEARED':
      return { ...map, strokes: [] };
    case 'PLAYER_STROKES_CLEARED':
      return { ...map, strokes: map.strokes.filter((s) => !s.playerDrawn) };
    case 'WALL_ADDED':
    case 'WALL_UPDATED':
      return event.wall ? { ...map, walls: upsert<Wall>(map.walls, event.wall) } : map;
    case 'WALL_REMOVED':
      return { ...map, walls: map.walls.filter((w) => w.id !== event.wallId) };
    case 'NOTE_ADDED':
    case 'NOTE_MOVED':
    case 'NOTE_UPDATED':
      return event.note ? { ...map, notes: upsert<Note>(map.notes, event.note) } : map;
    case 'NOTE_REMOVED':
      return { ...map, notes: map.notes.filter((n) => n.id !== event.noteId) };
    case 'FOG_UPDATED': {
      const update = event.fogUpdate;
      if (!update) {
        return map;
      }
      const hiddenTokens = new Set(update.hiddenTokenIds);
      const hiddenStrokes = new Set(update.hiddenStrokeIds);
      let tokens = map.tokens.filter((t) => !hiddenTokens.has(t.id));
      for (const token of update.revealedTokens) {
        tokens = upsert<Token>(tokens, token);
      }
      let strokes = map.strokes.filter((s) => !hiddenStrokes.has(s.id));
      for (const stroke of update.revealedStrokes) {
        strokes = upsert<Stroke>(strokes, stroke);
      }
      const hiddenDoors = new Set(update.hiddenDoorIds);
      let walls = map.walls.filter((w) => !hiddenDoors.has(w.id));
      for (const door of update.revealedDoors) {
        walls = upsert<Wall>(walls, door);
      }
      return { ...map, fog: update.fog, tokens, strokes, walls };
    }
    default:
      return map;
  }
}

/** Optimistic local update of a token position (used while dragging). */
export function withTokenPosition(
  state: BoardState,
  mapId: string,
  tokenId: string,
  x: number,
  y: number,
): BoardState {
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId
        ? { ...m, tokens: m.tokens.map((t) => (t.id === tokenId ? { ...t, x, y } : t)) }
        : m,
    ),
  };
}

/** Optimistic local update of a note position (used while the GM drags a booklet). */
export function withNotePosition(
  state: BoardState,
  mapId: string,
  noteId: string,
  x: number,
  y: number,
): BoardState {
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId
        ? { ...m, notes: m.notes.map((n) => (n.id === noteId ? { ...n, x, y } : n)) }
        : m,
    ),
  };
}
