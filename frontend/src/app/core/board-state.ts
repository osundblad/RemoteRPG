import {
  BoardEvent,
  BoardEventOf,
  CampaignEvent,
  MapContentEvent,
  BoardSnapshot,
  Clock,
  Floor,
  Handout,
  MapInfo,
  MapObject,
  MapState,
  Note,
  Participant,
  Presence,
  Stroke,
  Token,
  Wall,
  TravelChange,
} from './models';
import { Land } from '../travel/land';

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

/**
 * Whether a map has nothing drawn on it yet: no picture, walls, drawings, objects or notes, so the getting-started
 * card's first step is still to do. PCs and NPCs do not count: placing the party first does not make the map.
 */
export function mapIsEmpty(map: MapState): boolean {
  return (
    !map.mapImageId &&
    map.walls.length === 0 &&
    map.strokes.length === 0 &&
    map.objects.length === 0 &&
    !map.floors?.length &&
    map.notes.length === 0
  );
}

/**
 * Whether a map holds nothing at all: empty as {@link mapIsEmpty} says, and no PCs or NPCs either. A map file chosen
 * for such a map takes its place (the map is removed once the import has worked), as nothing on it is lost. A travel map
 * is never blank: its land is on it.
 */
export function mapIsBlank(map: MapState): boolean {
  return !map.travel && mapIsEmpty(map) && map.tokens.length === 0;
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
function split(strokes: readonly Stroke[], id: string, left: readonly Stroke[]): Stroke[] {
  const index = strokes.findIndex((s) => s.id === id);
  return index === -1
    ? left.reduce<Stroke[]>((all, piece) => upsert(all, piece), [...strokes])
    : [...strokes.slice(0, index), ...left, ...strokes.slice(index + 1)];
}

/** Objects or floors in drawing order, the bottom one first; equal stack orders keep their current order. */
function stacked<T extends { stackOrder: number }>(things: T[]): T[] {
  return things.sort((a, b) => a.stackOrder - b.stackOrder);
}

/** Whether the things are in the order of their stack already. */
function inStack(things: readonly { stackOrder: number }[]): boolean {
  return things.every((thing, i) => i === 0 || things[i - 1].stackOrder <= thing.stackOrder);
}

/**
 * A map's list after the fog changed: without those it hid, and with those it revealed (in the place of the one with
 * the same id, or last). The same list when the fog hid and revealed none of it, which is so for most steps a PC
 * takes: what draws from the list (the walls and their hatching, each a picture of all of them) then sees that it
 * has nothing to draw again.
 */
function afterFog<T extends { id: string }>(
  list: T[],
  hiddenIds: readonly string[] | undefined,
  revealed: readonly T[] | undefined,
): T[] {
  if (!hiddenIds?.length && !revealed?.length) {
    return list;
  }
  const hidden = new Set(hiddenIds);
  let left = list.filter((item) => !hidden.has(item.id));
  for (const item of revealed ?? []) {
    left = upsert<T>(left, item);
  }
  return left;
}

/** The events that change the list of maps. */
type MapListEvent = BoardEventOf<'MAP_ADDED' | 'MAP_UPDATED' | 'MAP_REMOVED'>;

/**
 * The types of each kind of event, as the keys of a record: the compiler holds them to exactly the types of the kind,
 * so one added to the kind and not here (or here and not there) fails the build.
 */
const MAP_LIST_TYPES: Record<MapListEvent['type'], true> = {
  MAP_ADDED: true,
  MAP_UPDATED: true,
  MAP_REMOVED: true,
};
const CAMPAIGN_TYPES: Record<CampaignEvent['type'], true> = {
  SETTINGS_CHANGED: true,
  SESSION_RENAMED: true,
  STATES_CHANGED: true,
  HIT_POINTS_CHANGED: true,
  STATS_CHANGED: true,
  SKILLS_CHANGED: true,
  GEAR_CHANGED: true,
  RESOURCES_CHANGED: true,
  SHEET_LAYOUT_CHANGED: true,
  HANDOUT_UPDATED: true,
  HANDOUT_OPENED: true,
  HANDOUT_REMOVED: true,
  CLOCK_UPDATED: true,
  CLOCK_REMOVED: true,
  PARTICIPANT_JOINED: true,
  PARTICIPANT_CONNECTED: true,
  PARTICIPANT_DISCONNECTED: true,
  PARTICIPANT_REMOVED: true,
  PARTICIPANT_LEFT: true,
  PARTICIPANT_UPDATED: true,
  SIGNALS_CHANGED: true,
  OWNER_OFFER: true,
};
/** The most lines of a fight's log a map keeps, as the server does. */
export const MAX_COMBAT_LOG = 200;

const MAP_CONTENT_TYPES: Record<MapContentEvent['type'], true> = {
  TOKEN_ADDED: true,
  TOKEN_MOVED: true,
  TOKEN_UPDATED: true,
  TOKEN_REMOVED: true,
  STROKE_ADDED: true,
  STROKE_UPDATED: true,
  STROKE_ERASED: true,
  STROKE_SPLIT: true,
  STROKES_CLEARED: true,
  PLAYER_STROKES_CLEARED: true,
  WALL_ADDED: true,
  WALL_UPDATED: true,
  WALL_REMOVED: true,
  NOTE_ADDED: true,
  NOTE_MOVED: true,
  NOTE_UPDATED: true,
  NOTE_REMOVED: true,
  OBJECT_ADDED: true,
  OBJECT_MOVED: true,
  OBJECT_UPDATED: true,
  OBJECT_REMOVED: true,
  FLOOR_ADDED: true,
  FLOOR_UPDATED: true,
  FLOOR_REMOVED: true,
  FOG_UPDATED: true,
  GLOWS_UPDATED: true,
  COMBAT_UPDATED: true,
  COMBAT_LOGGED: true,
  STATES_ENDED: true,
  TRAVEL_CHANGED: true,
};

function isCampaignEvent(event: BoardEvent): event is CampaignEvent {
  return Object.hasOwn(CAMPAIGN_TYPES, event.type);
}

function isMapListEvent(event: BoardEvent): event is MapListEvent {
  return Object.hasOwn(MAP_LIST_TYPES, event.type);
}

function isMapContentEvent(event: BoardEvent): event is MapContentEvent {
  return Object.hasOwn(MAP_CONTENT_TYPES, event.type);
}

/** Applies a server event to the board state. Pure and idempotent, so replays and duplicates are harmless. */
export function applyEvent(state: BoardState, event: BoardEvent): BoardState {
  if (isCampaignEvent(event)) {
    return applyCampaignEvent(state, event);
  }
  if (isMapListEvent(event)) {
    return applyMapEvent(state, event);
  }
  if (!isMapContentEvent(event)) {
    return state; // a ping, a roll, a sheet: the store takes those elsewhere
  }
  // Unknown maps are ignored: the server only sends events for maps the receiver knows, and the store resyncs when a
  // map shows up.
  const map = state.maps.find((m) => m.id === event.mapId);
  if (!map) {
    return state;
  }
  const updated = applyMapContentEvent(map, event);
  return updated === map ? state : withMap(state, map.id, () => updated);
}

/**
 * True when an event announces a map the state does not have yet, e.g. the GM just revealed or imported it. Its content then
 * has to be loaded with a snapshot, because the server sends no events for hidden maps.
 */
export function needsSync(state: BoardState, event: BoardEvent): boolean {
  switch (event.type) {
    case 'MAP_ADDED':
    case 'MAP_UPDATED':
    case 'MAP_IMPORTED':
      return !state.maps.some((m) => m.id === event.map.id);
    default:
      return false;
  }
}

function applyCampaignEvent(state: BoardState, event: CampaignEvent): BoardState {
  switch (event.type) {
    case 'SETTINGS_CHANGED':
      return { ...state, settings: event.settings };
    case 'SESSION_RENAMED':
      return { ...state, sessionName: event.sessionName };
    case 'STATES_CHANGED':
      return { ...state, states: event.states };
    case 'HIT_POINTS_CHANGED':
      return { ...state, hitPoints: event.hitPoints };
    case 'STATS_CHANGED':
      return {
        ...state,
        stats: event.stats,
        statModifierStyle: event.statModifierStyle ?? state.statModifierStyle,
        derivedValues: event.derivedValues ?? state.derivedValues,
        tablesProjectIds: event.tablesProjectIds ?? state.tablesProjectIds,
        fields: event.fields ?? state.fields,
      };
    case 'SKILLS_CHANGED':
      return {
        ...state,
        skills: event.skills,
        trackExperience: event.trackExperience ?? state.trackExperience,
      };
    case 'GEAR_CHANGED':
      return { ...state, gear: event.gear };
    case 'RESOURCES_CHANGED':
      return { ...state, resources: event.resources, rests: event.rests };
    case 'SHEET_LAYOUT_CHANGED':
      return {
        ...state,
        sheetLayout: event.sheetLayout ?? null,
        sheetPanelLayout: event.sheetPanelLayout ?? null,
      };
    case 'HANDOUT_UPDATED':
    case 'HANDOUT_OPENED':
      return { ...state, handouts: upsert<Handout>(state.handouts ?? [], event.handout) };
    case 'HANDOUT_REMOVED':
      return {
        ...state,
        handouts: (state.handouts ?? []).filter((h) => h.id !== event.handoutId),
      };
    case 'CLOCK_UPDATED':
      return { ...state, clocks: upsert<Clock>(state.clocks ?? [], event.clock) };
    case 'CLOCK_REMOVED':
      return { ...state, clocks: (state.clocks ?? []).filter((c) => c.id !== event.clockId) };
    case 'PARTICIPANT_JOINED':
      return {
        ...state,
        participants: upsert<Participant>(state.participants, {
          ...event.participant,
          presence: 'CONNECTED',
        }),
      };
    case 'PARTICIPANT_CONNECTED':
    case 'PARTICIPANT_DISCONNECTED':
      return {
        ...state,
        participants: setPresence(
          state.participants,
          event.participant.id,
          event.type === 'PARTICIPANT_CONNECTED' ? 'CONNECTED' : 'DISCONNECTED',
        ),
      };
    case 'PARTICIPANT_UPDATED': {
      // A changed role or owner, or someone a GM added: as they are, keeping how present they are.
      const updated = event.participant;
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
      return {
        ...state,
        participants: state.participants.filter((p) => p.id !== event.participant.id),
      };
    case 'PARTICIPANT_LEFT':
      return state; // the event before took them away; the store tells the GMs
    case 'SIGNALS_CHANGED':
      return { ...state, signals: event.signals };
    case 'OWNER_OFFER':
      return { ...state, offer: event.offer ?? null };
  }
}

/** Sets a participant's presence, leaving the rest of the list untouched. */
function setPresence(
  participants: readonly Participant[],
  id: string,
  presence: Presence,
): Participant[] {
  return participants.map((p) => (p.id === id ? { ...p, presence } : p));
}

function applyMapEvent(state: BoardState, event: MapListEvent): BoardState {
  switch (event.type) {
    case 'MAP_ADDED':
    case 'MAP_UPDATED': {
      const info = event.map;
      const existing = state.maps.find((m) => m.id === info.id);
      return {
        ...state,
        maps: inTabOrder(
          existing
            ? state.maps.map((m) => (m.id === info.id ? mergeInfo(m, info) : m))
            : [
                ...state.maps,
                {
                  ...info,
                  tokens: [],
                  strokes: [],
                  walls: [],
                  notes: [],
                  objects: [],
                  fog: null,
                  travel: event.travel ?? null,
                },
              ],
        ),
      };
    }
    case 'MAP_REMOVED':
      return { ...state, maps: state.maps.filter((m) => m.id !== event.mapId) };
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

function applyMapContentEvent(map: MapState, event: MapContentEvent): MapState {
  switch (event.type) {
    case 'TOKEN_ADDED':
    case 'TOKEN_MOVED':
    case 'TOKEN_UPDATED':
      return { ...map, tokens: upsert<Token>(map.tokens, event.token) };
    case 'TOKEN_REMOVED':
      return { ...map, tokens: map.tokens.filter((t) => t.id !== event.tokenId) };
    case 'STROKE_ADDED':
    case 'STROKE_UPDATED':
      return { ...map, strokes: upsert<Stroke>(map.strokes, event.stroke) };
    case 'STROKE_ERASED':
      return { ...map, strokes: map.strokes.filter((s) => s.id !== event.strokeId) };
    case 'STROKE_SPLIT':
      return { ...map, strokes: split(map.strokes, event.strokeId, event.strokes) };
    case 'STROKES_CLEARED':
      return { ...map, strokes: [] };
    case 'PLAYER_STROKES_CLEARED':
      return { ...map, strokes: map.strokes.filter((s) => !s.playerDrawn) };
    case 'WALL_ADDED':
    case 'WALL_UPDATED':
      return { ...map, walls: upsert<Wall>(map.walls, event.wall) };
    case 'WALL_REMOVED':
      return { ...map, walls: map.walls.filter((w) => w.id !== event.wallId) };
    case 'NOTE_ADDED':
    case 'NOTE_MOVED':
    case 'NOTE_UPDATED':
      return { ...map, notes: upsert<Note>(map.notes, event.note) };
    case 'NOTE_REMOVED':
      return { ...map, notes: map.notes.filter((n) => n.id !== event.noteId) };
    case 'OBJECT_ADDED':
    case 'OBJECT_MOVED':
    case 'OBJECT_UPDATED':
      return { ...map, objects: stacked(upsert<MapObject>(map.objects, event.object)) };
    case 'OBJECT_REMOVED':
      return { ...map, objects: map.objects.filter((o) => o.id !== event.objectId) };
    case 'FLOOR_ADDED':
    case 'FLOOR_UPDATED':
      return { ...map, floors: stacked(upsert<Floor>(map.floors ?? [], event.floor)) };
    case 'FLOOR_REMOVED':
      return { ...map, floors: (map.floors ?? []).filter((f) => f.id !== event.floorId) };
    case 'GLOWS_UPDATED':
      return { ...map, glows: event.glows };
    case 'COMBAT_UPDATED':
      // a fight over takes its log with it
      return event.combat
        ? { ...map, combat: event.combat }
        : { ...map, combat: null, combatLog: [] };
    case 'COMBAT_LOGGED':
      return {
        ...map,
        combatLog: [...(map.combatLog ?? []), ...event.combatLog].slice(-MAX_COMBAT_LOG),
      };
    case 'TRAVEL_CHANGED':
      return map.travel ? { ...map, travel: Land.changed(map.travel, event.travelChange) } : map;
    case 'STATES_ENDED':
      // told as a notice (BoardStore); the tokens' states come with their own updates
      return map;
    case 'FOG_UPDATED': {
      const update = event.fogUpdate;
      const objects = afterFog(map.objects, update.hiddenObjectIds, update.revealedObjects);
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
        tokens: afterFog(map.tokens, update.hiddenTokenIds, update.revealedTokens),
        strokes: afterFog(map.strokes, update.hiddenStrokeIds, update.revealedStrokes),
        walls: afterFog(map.walls, update.hiddenWallIds, update.revealedWalls),
        objects: objects === map.objects && inStack(objects) ? objects : stacked([...objects]),
        floors,
      };
    }
  }
}

/** The board with the map {@code mapId} changed by {@code change}, and the other maps as they are. */
export function withMap(
  state: BoardState,
  mapId: string,
  change: (map: MapState) => MapState,
): BoardState {
  return { ...state, maps: state.maps.map((m) => (m.id === mapId ? change(m) : m)) };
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
  return withMap(state, mapId, (m) => ({
    ...m,
    tokens: m.tokens.map((t) =>
      t.id === tokenId ? { ...t, x, y, rotation: rotation ?? t.rotation } : t,
    ),
  }));
}

/** Optimistic local update of how high a token is above the ground, in squares: changed here, before the server says so. */
export function withTokenElevation(
  state: BoardState,
  mapId: string,
  tokenId: string,
  elevation: number,
): BoardState {
  return withMap(state, mapId, (m) => ({
    ...m,
    tokens: m.tokens.map((t) => (t.id === tokenId ? { ...t, elevation } : t)),
  }));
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
  return withMap(state, mapId, (m) => ({
    ...m,
    objects: m.objects.map((o) => (o.id === objectId ? { ...o, x, y, rotation } : o)),
  }));
}

/** Optimistic local restacking of a map's objects; {@code topFirst} lists them as the GM's list does. */
export function withObjectOrder(
  state: BoardState,
  mapId: string,
  topFirst: readonly string[],
): BoardState {
  const place = new Map(topFirst.map((id, i) => [id, topFirst.length - i]));
  return withMap(state, mapId, (m) => ({
    ...m,
    objects: stacked(m.objects.map((o) => ({ ...o, stackOrder: place.get(o.id) ?? o.stackOrder }))),
  }));
}

/** Optimistic local change of what is on a travel map. */
export function withTravel(state: BoardState, mapId: string, change: TravelChange): BoardState {
  return withMap(state, mapId, (m) =>
    m.travel ? { ...m, travel: Land.changed(m.travel, change) } : m,
  );
}

/** Optimistic local change of a map's floors. */
export function withFloors(
  state: BoardState,
  mapId: string,
  change: (floors: Floor[]) => Floor[],
): BoardState {
  return withMap(state, mapId, (m) => ({ ...m, floors: stacked([...change(m.floors ?? [])]) }));
}

/** Optimistic local update of a note position: where the GM dropped a booklet. */
export function withNotePosition(
  state: BoardState,
  mapId: string,
  noteId: string,
  x: number,
  y: number,
): BoardState {
  return withMap(state, mapId, (m) => ({
    ...m,
    notes: m.notes.map((n) => (n.id === noteId ? { ...n, x, y } : n)),
  }));
}
