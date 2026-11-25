import {
  BoardEvent,
  BoardEventType,
  BoardSnapshot,
  Floor,
  MapInfo,
  MapObject,
  MapState,
  Note,
  Participant,
  Presence,
  Stroke,
  Token,
  Wall,
} from './models';

export type BoardState = BoardSnapshot;

/** The board without its maps: the campaign's settings, people, states and rules. */
export type Campaign = Omit<BoardState, 'maps'>;

/** The board's campaign (see {@link Campaign}); null without a board. */
export function campaignOf(state: BoardState | null): Campaign | null {
  if (!state) {
    return null;
  }
  const { maps: _maps, ...campaign } = state;
  return campaign;
}

/**
 * Whether two campaigns are the same: each of their parts the same object. A board changed only on a map (a token
 * moved, as often as every 40 ms while someone drags one) keeps its other parts, so its campaign is the same, and
 * what shows only the campaign need not be drawn again.
 */
export function sameCampaign(a: Campaign | null, b: Campaign | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  const keys = Object.keys(a) as (keyof Campaign)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function upsert<T extends { id: string }>(list: readonly T[], item: T): T[] {
  const index = list.findIndex((existing) => existing.id === item.id);
  if (index === -1) {
    return [...list, item];
  }
  const copy = list.slice();
  copy[index] = item;
  return copy;
}

/** The drawings with {@code left}, what is left of the one with this id, in its place (at the end, if it is not there). */
function split(strokes: readonly Stroke[], id: string | null, left: readonly Stroke[]): Stroke[] {
  const index = strokes.findIndex((s) => s.id === id);
  return index === -1
    ? left.reduce<Stroke[]>((all, piece) => upsert(all, piece), [...strokes])
    : [...strokes.slice(0, index), ...left, ...strokes.slice(index + 1)];
}

/** Objects or floors in drawing order, the bottom one first; equal stack orders keep their current order. */
function stacked<T extends { stackOrder: number }>(things: T[]): T[] {
  return things.sort((a, b) => a.stackOrder - b.stackOrder);
}

const MAP_EVENTS = new Set(['MAP_ADDED', 'MAP_UPDATED', 'MAP_REMOVED']);
/** The events that say there is a map. */
const ANNOUNCES_MAP = new Set(['MAP_ADDED', 'MAP_UPDATED', 'MAP_IMPORTED']);
const CAMPAIGN_EVENTS = new Set([
  'SETTINGS_CHANGED',
  'SESSION_RENAMED',
  'STATES_CHANGED',
  'HIT_POINTS_CHANGED',
  'STATS_CHANGED',
  'SKILLS_CHANGED',
  'GEAR_CHANGED',
  'SHEET_LAYOUT_CHANGED',
  'PARTICIPANT_JOINED',
  'PARTICIPANT_CONNECTED',
  'PARTICIPANT_AWAY',
  'PARTICIPANT_DISCONNECTED',
  'PARTICIPANT_REMOVED',
  'PARTICIPANT_UPDATED',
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
 * True when an event announces a map the state does not have yet, e.g. the GM just revealed or imported it. Its content then
 * has to be loaded with a snapshot, because the server sends no events for hidden maps.
 */
export function needsSync(state: BoardState, event: BoardEvent): boolean {
  if (ANNOUNCES_MAP.has(event.type) && event.map) {
    const id = event.map.id;
    return !state.maps.some((m) => m.id === id);
  }
  return false;
}

function applyCampaignEvent(state: BoardState, event: BoardEvent): BoardState {
  switch (event.type) {
    case 'SETTINGS_CHANGED':
      return { ...state, settings: event.settings ?? state.settings };
    case 'SESSION_RENAMED':
      return { ...state, sessionName: event.sessionName ?? state.sessionName };
    case 'STATES_CHANGED':
      return { ...state, states: event.states ?? state.states };
    case 'HIT_POINTS_CHANGED':
      return { ...state, hitPoints: event.hitPoints ?? state.hitPoints };
    case 'STATS_CHANGED':
      return {
        ...state,
        stats: event.stats ?? state.stats,
        statModifierStyle: event.statModifierStyle ?? state.statModifierStyle,
        derivedValues: event.derivedValues ?? state.derivedValues,
        tablesProjectIds: event.tablesProjectIds ?? state.tablesProjectIds,
        fields: event.fields ?? state.fields,
      };
    case 'SKILLS_CHANGED':
      return {
        ...state,
        skills: event.skills ?? state.skills,
        trackExperience: event.trackExperience ?? state.trackExperience,
      };
    case 'GEAR_CHANGED':
      return { ...state, gear: event.gear ?? state.gear };
    case 'SHEET_LAYOUT_CHANGED':
      return {
        ...state,
        sheetLayout: event.sheetLayout ?? null,
        sheetPanelLayout: event.sheetPanelLayout ?? null,
      };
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
    case 'PARTICIPANT_UPDATED': {
      // A changed role or owner, or someone a GM added: as they are, keeping how present they are.
      const updated = event.participant;
      if (!updated) {
        return state;
      }
      const known = state.participants.find((p) => p.id === updated.id);
      return {
        ...state,
        participants: upsert<Participant>(state.participants, {
          ...updated,
          presence: known?.presence ?? updated.presence,
        }),
      };
    }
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
        maps: inTabOrder(
          existing
            ? state.maps.map((m) => (m.id === info.id ? mergeInfo(m, info) : m))
            : [
                ...state.maps,
                { ...info, tokens: [], strokes: [], walls: [], notes: [], objects: [], fog: null },
              ],
        ),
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

function inTabOrder(maps: MapState[]): MapState[] {
  return maps.sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Optimistic local reordering of the map tabs; {@code leftFirst} lists every map. */
export function withMapOrder(state: BoardState, leftFirst: readonly string[]): BoardState {
  const place = new Map(leftFirst.map((id, i) => [id, i]));
  return {
    ...state,
    maps: inTabOrder(state.maps.map((m) => ({ ...m, sortOrder: place.get(m.id) ?? m.sortOrder }))),
  };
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
    case 'STROKE_SPLIT':
      return { ...map, strokes: split(map.strokes, event.strokeId, event.strokes ?? []) };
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
    case 'OBJECT_ADDED':
    case 'OBJECT_MOVED':
    case 'OBJECT_UPDATED':
      return event.object
        ? { ...map, objects: stacked(upsert<MapObject>(map.objects, event.object)) }
        : map;
    case 'OBJECT_REMOVED':
      return { ...map, objects: map.objects.filter((o) => o.id !== event.objectId) };
    case 'FLOOR_ADDED':
    case 'FLOOR_UPDATED':
      return event.floor
        ? { ...map, floors: stacked(upsert<Floor>(map.floors ?? [], event.floor)) }
        : map;
    case 'FLOOR_REMOVED':
      return { ...map, floors: (map.floors ?? []).filter((f) => f.id !== event.floorId) };
    case 'GLOWS_UPDATED':
      return { ...map, glows: event.glows ?? [] };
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
      const hiddenWalls = new Set(update.hiddenWallIds);
      let walls = map.walls.filter((w) => !hiddenWalls.has(w.id));
      for (const wall of update.revealedWalls) {
        walls = upsert<Wall>(walls, wall);
      }
      const hiddenObjects = new Set(update.hiddenObjectIds ?? []);
      let objects = map.objects.filter((o) => !hiddenObjects.has(o.id));
      for (const object of update.revealedObjects ?? []) {
        objects = upsert<MapObject>(objects, object);
      }
      const hiddenFloors = new Set(update.hiddenFloorIds ?? []);
      let floors = map.floors ?? [];
      // The same list when nothing changed, so the floors need not be drawn again with every step in the fog.
      if (hiddenFloors.size || update.revealedFloors?.length) {
        floors = floors.filter((f) => !hiddenFloors.has(f.id));
        for (const floor of update.revealedFloors ?? []) {
          floors = upsert<Floor>(floors, floor);
        }
        floors = stacked(floors);
      }
      return {
        ...map,
        fog: update.fog,
        tokens,
        strokes,
        walls,
        objects: stacked(objects),
        floors,
      };
    }
    default:
      return map;
  }
}

/**
 * Optimistic local update of a token position and, when given, the way it faces: where a drag or turn ended, or a
 * move or turn undone.
 */
export function withTokenPosition(
  state: BoardState,
  mapId: string,
  tokenId: string,
  x: number,
  y: number,
  rotation?: number,
): BoardState {
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            tokens: m.tokens.map((t) =>
              t.id === tokenId ? { ...t, x, y, rotation: rotation ?? t.rotation } : t,
            ),
          }
        : m,
    ),
  };
}

/** Optimistic local update of an object's position and rotation: where a drag or turn ended, or one undone. */
export function withObjectPlacement(
  state: BoardState,
  mapId: string,
  objectId: string,
  x: number,
  y: number,
  rotation: number,
): BoardState {
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            objects: m.objects.map((o) => (o.id === objectId ? { ...o, x, y, rotation } : o)),
          }
        : m,
    ),
  };
}

/** Optimistic local restacking of a map's objects; {@code topFirst} lists them as the GM's list does. */
export function withObjectOrder(
  state: BoardState,
  mapId: string,
  topFirst: readonly string[],
): BoardState {
  const place = new Map(topFirst.map((id, i) => [id, topFirst.length - i]));
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId
        ? {
            ...m,
            objects: stacked(
              m.objects.map((o) => ({ ...o, stackOrder: place.get(o.id) ?? o.stackOrder })),
            ),
          }
        : m,
    ),
  };
}

/** Optimistic local change of a map's floors. */
export function withFloors(
  state: BoardState,
  mapId: string,
  change: (floors: Floor[]) => Floor[],
): BoardState {
  return {
    ...state,
    maps: state.maps.map((m) =>
      m.id === mapId ? { ...m, floors: stacked([...change(m.floors ?? [])]) } : m,
    ),
  };
}

/** Optimistic local update of a note position: where the GM dropped a booklet. */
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
