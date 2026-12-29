import { floor } from '../../testing/pixi-board';
import { describe, expect, it } from 'vitest';
import {
  applyEvent,
  MAX_COMBAT_LOG,
  BoardState,
  campaignOf,
  mapIsBlank,
  mapIsEmpty,
  needsSync,
  sameCampaign,
  withNotePosition,
  withMap,
  withMapOrder,
  withFloors,
  withObjectOrder,
  withObjectPlacement,
  withTokenElevation,
  withTokenPosition,
} from './board-state';
import type { TravelChange } from './models';
import { PLAIN_LAND, travelMap, travelSite, travelParty } from '../../testing/travel-map';
import { HILLS } from '../travel/land-kinds';
import { hexesOf, Land } from '../travel/land';
import {
  BoardEvent,
  CharacterSheet,
  Clock,
  FogUpdate,
  MapObject,
  MapState,
  Note,
  Roll,
  Stroke,
  Token,
  Wall,
} from './models';

const token: Token = {
  id: 't1',
  type: 'PC',
  label: 'Alice',
  description: null,
  x: 1,
  y: 2,
  color: '#ff0000',
  ownerParticipantId: 'p1',
  imageId: null,
  visionRadius: 6,
  revealed: true,
  characterId: 't1',
  rotation: 0,
  acted: false,
  states: [],
  wounds: [],
};

const emptyMap: MapState = {
  id: 'm1',
  name: 'Town',
  mapImageId: null,
  originX: 0,
  originY: 0,
  worldWidth: 2100,
  worldHeight: 1400,
  showGrid: true,
  gridColor: '#ffffff',
  backgroundColor: '#2b2d36',
  gridOpacity: 0.5,
  imageScale: 1,
  imageOffsetX: 0,
  imageOffsetY: 0,
  fogEnabled: false,
  autoRecalculateFog: false,
  defaultVisionRadius: 6,
  turnsEnabled: false,
  turn: 1,
  statesEnabled: false,
  stateTurnsGmOnly: true,
  sortOrder: 0,
  revealed: true,
  tokens: [],
  strokes: [],
  walls: [],
  notes: [],
  objects: [],
  fog: null,
};

const table: MapObject = {
  id: 'o1',
  name: 'Table',
  description: '',
  imageId: 'img',
  x: 100,
  y: 100,
  width: 2,
  height: 1.33,
  rotation: 0,
  playersCanMove: false,
  locked: false,
  revealed: false,
  blocksVision: false,
  visionLimit: null,
  opacity: 1,
  color: '#808080',
  round: false,
  stackOrder: 1,
  overheadImageId: null,
};

const note: Note = {
  id: 'n1',
  title: 'Secret',
  playerText: 'hello',
  gmText: 'gm only',
  x: 10,
  y: 20,
  revealed: false,
};

const empty: BoardState = {
  sessionId: 's',
  sessionName: 'Test',
  joinCode: null,
  settings: {
    playersMoveAnyPc: false,
    playersAddTokens: false,
    playersDraw: false,
    doorThickness: 16,
    tokenSnap: 'FREE',
  },
  maps: [emptyMap],
  participants: [],
  states: [],
  hitPoints: {
    enabled: false,
    totalHpUsed: true,
    hitLocationsUsed: true,
    tables: [],
    locationsReduceTotal: false,
  },
  stats: [],
  skills: [],
};

/** The (first) map of a state. */
function town(state: BoardState): MapState {
  return state.maps[0];
}

/** A state whose only map has the given content. */
function withContent(content: Partial<MapState>): BoardState {
  return { ...empty, maps: [{ ...emptyMap, ...content }] };
}

/** An event on the map m1, settled, with the type and fields given (a token added unless said). */
function event(partial: Partial<BoardEvent>): BoardEvent {
  return { type: 'TOKEN_ADDED', mapId: 'm1', settled: true, ...partial } as BoardEvent;
}

describe('applyEvent', () => {
  it('adds or changes a clock in place, and takes a removed one away', () => {
    const guards: Clock = {
      id: 'g',
      name: 'Guards alerted',
      segments: 6,
      filled: 2,
      kind: 'DANGER',
      shown: true,
      pinned: false,
      playersFill: false,
    };
    const ritual: Clock = { ...guards, id: 'r', name: 'Ritual', kind: 'PROGRESS' };
    const updated = (clock: Clock) => event({ type: 'CLOCK_UPDATED', clock, mapId: null });

    let state = applyEvent(applyEvent(empty, updated(guards)), updated(ritual));
    state = applyEvent(state, updated({ ...guards, filled: 3 }));
    expect(state.clocks?.map((c) => [c.id, c.filled])).toEqual([
      ['g', 3],
      ['r', 2],
    ]);

    state = applyEvent(state, event({ type: 'CLOCK_REMOVED', clockId: 'g', mapId: null }));
    expect(state.clocks?.map((c) => c.id)).toEqual(['r']);
  });

  it('adds a token only once, even when replayed', () => {
    const added = event({ type: 'TOKEN_ADDED', token });
    const state = applyEvent(applyEvent(empty, added), added);
    expect(town(state).tokens).toEqual([token]);
  });

  it('moves a token', () => {
    const state = applyEvent(
      applyEvent(empty, event({ type: 'TOKEN_ADDED', token })),
      event({ type: 'TOKEN_MOVED', token: { ...token, x: 50, y: 60 } }),
    );
    expect(town(state).tokens[0]).toMatchObject({ x: 50, y: 60 });
  });

  it('applies token updates such as a new owner', () => {
    const state = applyEvent(
      applyEvent(
        empty,
        event({ type: 'TOKEN_ADDED', token: { ...token, ownerParticipantId: null } }),
      ),
      event({ type: 'TOKEN_UPDATED', token }),
    );
    expect(town(state).tokens[0].ownerParticipantId).toBe('p1');
  });

  it("takes the campaign's new name", () => {
    const state = applyEvent(
      { ...empty, sessionName: 'Old' },
      event({ type: 'SESSION_RENAMED', sessionName: 'New' }),
    );
    expect(state.sessionName).toBe('New');
  });

  it('tracks the game rules', () => {
    const state = applyEvent(
      empty,
      event({
        type: 'SETTINGS_CHANGED',
        settings: {
          playersMoveAnyPc: true,
          playersAddTokens: true,
          playersDraw: false,
          doorThickness: 24,
          tokenSnap: 'GRID',
        },
      }),
    );
    expect(state.settings).toEqual({
      playersMoveAnyPc: true,
      playersAddTokens: true,
      playersDraw: false,
      doorThickness: 24,
      tokenSnap: 'GRID',
    });
  });

  it('tracks the campaign states', () => {
    const states = [{ id: 's1', name: 'Prone', icon: 'prone', hasDuration: true, mayAct: true }];
    const state = applyEvent(empty, event({ type: 'STATES_CHANGED', states }));
    expect(state.states).toEqual(states);
  });

  it('tracks the campaign hit points', () => {
    const hitPoints = {
      enabled: true,
      totalHpUsed: false,
      hitLocationsUsed: true,
      tables: [
        {
          id: 't1',
          name: 'Humanoid',
          rolls: [{ name: 'Melee', die: 12 }],
          locations: [
            { id: 'h1', number: 1, name: 'Head', rolls: [{ from: 11, to: 12 }], box: null },
          ],
          totalBox: null,
        },
      ],
      locationsReduceTotal: false,
    };
    const state = applyEvent(empty, event({ type: 'HIT_POINTS_CHANGED', hitPoints }));
    expect(state.hitPoints).toEqual(hitPoints);
  });

  it('tracks the derived values and the tables projects they roll on, in order', () => {
    const derivedValues = [
      { name: 'Skadebonus', section: 'weapons' as const, formula: '$[skadebonus value=$STY+$STO]' },
    ];
    const linked = applyEvent(
      empty,
      event({ type: 'STATS_CHANGED', stats: [], derivedValues, tablesProjectIds: ['p2', 'p1'] }),
    );
    expect(linked.derivedValues).toEqual(derivedValues);
    expect(linked.tablesProjectIds).toEqual(['p2', 'p1']);

    const unlinked = applyEvent(
      linked,
      event({ type: 'STATS_CHANGED', stats: [], derivedValues: [], tablesProjectIds: [] }),
    );
    expect(unlinked.derivedValues).toEqual([]);
    expect(unlinked.tablesProjectIds).toEqual([]);
    expect(
      applyEvent(linked, event({ type: 'STATS_CHANGED', stats: [] })).tablesProjectIds,
    ).toEqual(['p2', 'p1']);
  });

  it('tracks the campaign library of gear', () => {
    const gear = [
      {
        id: 'g1',
        name: 'Leather',
        active: null,
        armor: [{ location: null, ap: 2 }],
        stats: [],
        skills: [],
      },
    ];
    const state = applyEvent(empty, event({ type: 'GEAR_CHANGED', gear }));
    expect(state.gear).toEqual(gear);
  });

  it("sets the campaign's sheet layout, and back to the default", () => {
    const sheetLayout = {
      id: 'sheet',
      kind: 'box' as const,
      orientation: 'column' as const,
      children: [{ id: 's', kind: 'part' as const, part: 'stats', columns: 2 }],
    };
    const state = applyEvent(empty, event({ type: 'SHEET_LAYOUT_CHANGED', sheetLayout }));
    expect(state.sheetLayout).toEqual(sheetLayout);
    expect(
      applyEvent(state, event({ type: 'SHEET_LAYOUT_CHANGED', sheetLayout: null })).sheetLayout,
    ).toBeNull();
  });

  it("sets the panel's own layout with the full sheet's, and back to following it", () => {
    const layout = {
      id: 'sheet',
      kind: 'box' as const,
      orientation: 'column' as const,
      children: [],
    };
    const sheetPanelLayout = { ...layout, id: 'panel' };
    const state = applyEvent(
      empty,
      event({ type: 'SHEET_LAYOUT_CHANGED', sheetLayout: layout, sheetPanelLayout }),
    );
    expect(state.sheetPanelLayout).toEqual(sheetPanelLayout);
    expect(
      applyEvent(state, event({ type: 'SHEET_LAYOUT_CHANGED', sheetLayout: layout }))
        .sheetPanelLayout,
    ).toBeNull();
  });

  it('removes a token', () => {
    const state = applyEvent(
      applyEvent(empty, event({ type: 'TOKEN_ADDED', token })),
      event({ type: 'TOKEN_REMOVED', tokenId: 't1' }),
    );
    expect(town(state).tokens).toEqual([]);
  });

  it('adds, erases and clears strokes', () => {
    const stroke = {
      id: 's1',
      color: '#000000',
      width: 3,
      points: [0, 0, 1, 1],
      playerDrawn: false,
      authorParticipantId: null,
    };
    let state = applyEvent(empty, event({ type: 'STROKE_ADDED', stroke }));
    expect(town(state).strokes).toHaveLength(1);
    state = applyEvent(state, event({ type: 'STROKE_ERASED', strokeId: 's1' }));
    expect(town(state).strokes).toHaveLength(0);
    // Erased in part, what is left takes its place in the stack.
    for (const id of ['a', 'b', 'c']) {
      state = applyEvent(state, event({ type: 'STROKE_ADDED', stroke: { ...stroke, id } }));
    }
    const ids = () => town(state).strokes.map((s) => s.id);
    const left = (...pieces: string[]) => pieces.map((id) => ({ ...stroke, id }));
    state = applyEvent(
      state,
      event({ type: 'STROKE_SPLIT', strokeId: 'b', strokes: left('b1', 'b2') }),
    );
    expect(ids()).toEqual(['a', 'b1', 'b2', 'c']);
    state = applyEvent(state, event({ type: 'STROKE_SPLIT', strokeId: 'b1', strokes: [] }));
    expect(ids()).toEqual(['a', 'b2', 'c']);
    // A player may get to know a piece of a drawing the fog hid until then.
    state = applyEvent(state, event({ type: 'STROKE_SPLIT', strokeId: 'x', strokes: left('x1') }));
    expect(ids()).toEqual(['a', 'b2', 'c', 'x1']);
    // A drawing changed (moved, turned, recolored) takes its own place.
    state = applyEvent(
      state,
      event({ type: 'STROKE_UPDATED', stroke: { ...stroke, id: 'b2', color: '#ff0000' } }),
    );
    expect(ids()).toEqual(['a', 'b2', 'c', 'x1']);
    expect(town(state).strokes[1].color).toBe('#ff0000');
    state = applyEvent(state, event({ type: 'STROKES_CLEARED' }));
    state = applyEvent(
      applyEvent(state, event({ type: 'STROKE_ADDED', stroke })),
      event({ type: 'STROKES_CLEARED' }),
    );
    expect(town(state).strokes).toHaveLength(0);
  });

  it('tracks joining participants', () => {
    const state = applyEvent(
      empty,
      event({
        type: 'PARTICIPANT_JOINED',
        mapId: null,
        participant: { id: 'p', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' },
      }),
    );
    expect(state.participants).toHaveLength(1);
    expect(state.participants[0].presence).toBe('CONNECTED');
  });

  it('tracks participant presence through disconnected and back, and removes them', () => {
    const bob = { id: 'p', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' } as const;
    const joined = applyEvent(
      empty,
      event({ type: 'PARTICIPANT_JOINED', mapId: null, participant: bob }),
    );
    expect(joined.participants[0].presence).toBe('CONNECTED');

    const gone = applyEvent(
      joined,
      event({ type: 'PARTICIPANT_DISCONNECTED', mapId: null, participant: bob }),
    );
    expect(gone.participants[0].presence).toBe('DISCONNECTED');

    const back = applyEvent(
      gone,
      event({ type: 'PARTICIPANT_CONNECTED', mapId: null, participant: bob }),
    );
    expect(back.participants[0].presence).toBe('CONNECTED');

    const removed = applyEvent(
      back,
      event({ type: 'PARTICIPANT_REMOVED', mapId: null, participant: bob }),
    );
    expect(removed.participants).toHaveLength(0);
  });

  it('takes who is away and the hands up as the server tells them', () => {
    expect(empty.signals).toBeUndefined();
    const signals = { away: ['p'], hands: ['q', 'p'] };
    const changed = applyEvent(empty, event({ type: 'SIGNALS_CHANGED', mapId: null, signals }));
    expect(changed.signals).toEqual(signals);
    expect(changed.participants).toBe(empty.participants);
  });

  it('keeps the offer of the campaign until the server says there is none', () => {
    const offer = { participantId: 'p', needsApproval: false };
    const offered = applyEvent(empty, event({ type: 'OWNER_OFFER', mapId: null, offer }));
    expect(offered.offer).toEqual(offer);
    expect(applyEvent(offered, event({ type: 'OWNER_OFFER', mapId: null })).offer).toBeNull();
  });

  it('updates a participant whose role changed, keeping how present they are, and adds one a GM added', () => {
    const bob = { id: 'p', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' } as const;
    const joined = applyEvent(
      empty,
      event({ type: 'PARTICIPANT_JOINED', mapId: null, participant: bob }),
    );

    const promoted = applyEvent(
      joined,
      event({
        type: 'PARTICIPANT_UPDATED',
        mapId: null,
        participant: { ...bob, role: 'GM', presence: 'DISCONNECTED', account: true },
      }),
    );
    expect(promoted.participants).toEqual([
      { ...bob, role: 'GM', presence: 'CONNECTED', account: true },
    ]);

    const added = applyEvent(
      promoted,
      event({
        type: 'PARTICIPANT_UPDATED',
        mapId: null,
        participant: { id: 'c', displayName: 'Cara', role: 'PLAYER', presence: 'DISCONNECTED' },
      }),
    );
    expect(added.participants.map((p) => [p.id, p.presence])).toEqual([
      ['p', 'CONNECTED'],
      ['c', 'DISCONNECTED'],
    ]);
  });

  it('puts a token this high above the ground, leaving the others as they are', () => {
    const before = applyEvent(empty, event({ type: 'TOKEN_ADDED', token }));
    const after = withTokenElevation(before, 'm1', 't1', 4);
    expect(town(after).tokens[0]).toMatchObject({ elevation: 4, x: 1, y: 2 });
    expect(town(before).tokens[0].elevation).toBeUndefined();
    expect(withTokenElevation(before, 'm1', 'other', 4)).toEqual(before);
  });

  it('does not mutate the previous state', () => {
    const before = applyEvent(empty, event({ type: 'TOKEN_ADDED', token }));
    const after = withTokenPosition(before, 'm1', 't1', 9, 9);
    expect(town(before).tokens[0]).toMatchObject({ x: 1, y: 2 });
    expect(town(after).tokens[0]).toMatchObject({ x: 9, y: 9 });
  });

  it('adds, opens and removes walls', () => {
    const door = {
      id: 'w1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'DOOR' as const,
      doorOpen: false,
      revealed: false,
      color: '#6b4f2a',
    };
    let state = applyEvent(empty, event({ type: 'WALL_ADDED', wall: door }));
    expect(town(state).walls).toEqual([door]);
    state = applyEvent(state, event({ type: 'WALL_UPDATED', wall: { ...door, doorOpen: true } }));
    expect(town(state).walls[0].doorOpen).toBe(true);
    state = applyEvent(state, event({ type: 'WALL_REMOVED', wallId: 'w1' }));
    expect(town(state).walls).toEqual([]);
  });

  it('adds, moves, updates (incl. reveal) and removes a note', () => {
    let state = applyEvent(empty, event({ type: 'NOTE_ADDED', note }));
    expect(town(state).notes).toEqual([note]);
    // Replaying the add does not duplicate it.
    state = applyEvent(state, event({ type: 'NOTE_ADDED', note }));
    expect(town(state).notes).toEqual([note]);

    state = applyEvent(state, event({ type: 'NOTE_MOVED', note: { ...note, x: 99, y: 88 } }));
    expect(town(state).notes[0]).toMatchObject({ x: 99, y: 88 });

    state = applyEvent(
      state,
      event({ type: 'NOTE_UPDATED', note: { ...note, x: 99, y: 88, revealed: true } }),
    );
    expect(town(state).notes[0].revealed).toBe(true);

    state = applyEvent(state, event({ type: 'NOTE_REMOVED', noteId: 'n1' }));
    expect(town(state).notes).toEqual([]);
  });

  it('adds, moves and turns, updates and removes an object', () => {
    let state = applyEvent(empty, event({ type: 'OBJECT_ADDED', object: table }));
    state = applyEvent(state, event({ type: 'OBJECT_ADDED', object: table }));
    expect(town(state).objects).toEqual([table]);

    state = applyEvent(
      state,
      event({ type: 'OBJECT_MOVED', object: { ...table, x: 5, y: 6, rotation: 90 } }),
    );
    expect(town(state).objects[0]).toMatchObject({ x: 5, y: 6, rotation: 90 });

    state = applyEvent(
      state,
      event({ type: 'OBJECT_UPDATED', object: { ...table, revealed: true } }),
    );
    expect(town(state).objects[0].revealed).toBe(true);

    state = applyEvent(state, event({ type: 'OBJECT_REMOVED', objectId: 'o1' }));
    expect(town(state).objects).toEqual([]);
  });

  it('keeps objects in drawing order, also when they are restacked', () => {
    const chest = { ...table, id: 'o2', stackOrder: 2 };
    const cart = { ...table, id: 'o3', stackOrder: 3 };
    let state = applyEvent(
      withContent({ objects: [table, cart] }),
      event({ type: 'OBJECT_ADDED', object: chest }),
    );
    expect(town(state).objects.map((o) => o.id)).toEqual(['o1', 'o2', 'o3']);

    state = withObjectOrder(state, 'm1', ['o1', 'o3', 'o2']);
    expect(town(state).objects.map((o) => o.id)).toEqual(['o2', 'o3', 'o1']);

    // The server's echo of the same restack changes nothing.
    state = applyEvent(
      state,
      event({ type: 'OBJECT_UPDATED', object: { ...table, stackOrder: 3 } }),
    );
    expect(town(state).objects.map((o) => o.id)).toEqual(['o2', 'o3', 'o1']);
  });

  it('optimistically places an object by id', () => {
    const state = withObjectPlacement(withContent({ objects: [table] }), 'm1', 'o1', 7, 8, 45);
    expect(town(state).objects[0]).toMatchObject({ x: 7, y: 8, rotation: 45 });
  });

  it('optimistically moves a note by id', () => {
    const state = withNotePosition(withContent({ notes: [note] }), 'm1', 'n1', 5, 6);
    expect(town(state).notes[0]).toMatchObject({ x: 5, y: 6 });
  });

  it('takes where the lights of a map shine', () => {
    const glow = {
      x: 1,
      y: 2,
      radius: 3,
      color: '#ffffff',
      intensity: 1,
      left: 0,
      top: 0,
      cellSize: 14,
      cols: 1,
      rows: 1,
      runs: 'AAI=',
    };
    const lit = applyEvent(empty, event({ type: 'GLOWS_UPDATED', glows: [glow] }));
    expect(lit.maps[0].glows).toEqual([glow]);
    const out = applyEvent(lit, event({ type: 'GLOWS_UPDATED', glows: [] }));
    expect(out.maps[0].glows).toEqual([]);
  });

  it('takes the fight on a map, and forgets it once it is over', () => {
    const combat = { stage: 'GATHERING' as const, cardsLeft: null, current: null, entries: [] };
    const fighting = applyEvent(empty, event({ type: 'COMBAT_UPDATED', combat }));
    expect(fighting.maps[0].combat).toEqual(combat);
    const over = applyEvent(fighting, event({ type: 'COMBAT_UPDATED', combat: null }));
    expect(over.maps[0].combat).toBeNull();
  });

  it("adds lines to the fight's log, keeps the last of them, and forgets it with the fight", () => {
    const line = (n: number) => ({ at: '2026-01-01T10:00:00Z', round: 1, text: `Line ${n}` });
    let state = applyEvent(empty, event({ type: 'COMBAT_LOGGED', combatLog: [line(1), line(2)] }));
    expect(state.maps[0].combatLog?.map((l) => l.text)).toEqual(['Line 1', 'Line 2']);
    state = applyEvent(
      state,
      event({
        type: 'COMBAT_LOGGED',
        combatLog: Array.from({ length: MAX_COMBAT_LOG }, (_, i) => line(i + 3)),
      }),
    );
    expect(state.maps[0].combatLog).toHaveLength(MAX_COMBAT_LOG);
    expect(state.maps[0].combatLog?.[0].text).toBe('Line 3');
    state = applyEvent(state, event({ type: 'COMBAT_UPDATED', combat: null }));
    expect(state.maps[0].combatLog).toEqual([]);
    // states that ran out are told by the store; the map is as it was
    const same = applyEvent(state, event({ type: 'STATES_ENDED', statesEnded: [] }));
    expect(same.maps[0]).toBe(state.maps[0]);
  });

  it('applies a fog update: new bitmaps, revealed things appear, hidden things vanish', () => {
    const goblin: Token = { ...token, id: 'g', type: 'NPC', ownerParticipantId: null };
    const drawing = {
      id: 's1',
      color: '#000000',
      width: 3,
      points: [0, 0, 1, 1],
      playerDrawn: false,
      authorParticipantId: null,
    };
    const fog = {
      originX: 0,
      originY: 0,
      cellSize: 14,
      cols: 1,
      rows: 1,
      visible: 'AQ==',
      explored: 'AQ==',
    };
    const door = {
      id: 'd1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'DOOR' as const,
      doorOpen: false,
      revealed: false,
      color: null,
    };
    const old = { ...door, id: 'old' };
    const before = withContent({
      tokens: [token, goblin],
      strokes: [drawing],
      walls: [old],
      objects: [table],
    });

    const after = applyEvent(
      before,
      event({
        type: 'FOG_UPDATED',
        fogUpdate: {
          fog,
          revealedTokens: [{ ...token, id: 'dragon', type: 'NPC' }],
          hiddenTokenIds: ['g'],
          revealedStrokes: [],
          hiddenStrokeIds: ['s1'],
          revealedWalls: [door],
          hiddenWallIds: ['old'],
          revealedObjects: [{ ...table, id: 'chest', name: null }],
          hiddenObjectIds: ['o1'],
        },
      }),
    );

    expect(town(after).fog).toEqual(fog);
    expect(town(after).objects.map((o) => o.id)).toEqual(['chest']);
    expect(town(after).tokens.map((t) => t.id)).toEqual(['t1', 'dragon']);
    expect(town(after).strokes).toEqual([]);
    expect(town(after).walls).toEqual([door]);
  });

  describe('floors', () => {
    const planks = floor({ id: 'f1', stackOrder: 2 });
    const grass = floor({ id: 'f2', stackOrder: 1 });
    const noFog = {
      fog: null,
      revealedTokens: [],
      hiddenTokenIds: [],
      revealedStrokes: [],
      hiddenStrokeIds: [],
      revealedWalls: [],
      hiddenWallIds: [],
      revealedObjects: [],
      hiddenObjectIds: [],
    };
    const ids = (state: BoardState) => town(state).floors?.map((f) => f.id);

    it('are added, changed and removed, kept in their stack', () => {
      let state = applyEvent(empty, event({ type: 'FLOOR_ADDED', floor: planks }));
      state = applyEvent(state, event({ type: 'FLOOR_ADDED', floor: grass }));
      expect(ids(state)).toEqual(['f2', 'f1']);
      state = applyEvent(
        state,
        event({ type: 'FLOOR_UPDATED', floor: { ...grass, stackOrder: 3 } }),
      );
      expect(ids(state)).toEqual(['f1', 'f2']);
      state = applyEvent(state, event({ type: 'FLOOR_REMOVED', floorId: 'f1' }));
      expect(ids(state)).toEqual(['f2']);
    });

    it('come and go with the fog, the same list when none does', () => {
      const state = withContent({ floors: [grass] });
      const same = applyEvent(
        state,
        event({
          type: 'FOG_UPDATED',
          fogUpdate: { ...noFog, revealedFloors: [], hiddenFloorIds: [] },
        }),
      );
      expect(town(same).floors).toBe(town(state).floors);
      // An older server knows no floors.
      expect(town(applyEvent(state, event({ type: 'FOG_UPDATED', fogUpdate: noFog }))).floors).toBe(
        town(state).floors,
      );

      const changed = applyEvent(
        state,
        event({
          type: 'FOG_UPDATED',
          fogUpdate: { ...noFog, revealedFloors: [planks], hiddenFloorIds: ['f2'] },
        }),
      );
      expect(ids(changed)).toEqual(['f1']);
    });

    it('are changed here before the server says so, sorted, on that map only', () => {
      const state = withContent({ floors: [grass, planks] });
      const changed = withFloors(state, 'm1', (floors) =>
        floors.map((f) => ({ ...f, stackOrder: -f.stackOrder })),
      );
      expect(ids(changed)).toEqual(['f1', 'f2']);
      expect(town(withFloors(state, 'm9', () => []))).toBe(town(state));
    });
  });

  describe('a fog update that hides and reveals nothing of a list', () => {
    const goblin: Token = { ...token, id: 'g', type: 'NPC', ownerParticipantId: null };
    const drawing: Stroke = {
      id: 's1',
      color: '#000000',
      width: 3,
      points: [0, 0, 1, 1],
      playerDrawn: false,
      authorParticipantId: null,
    };
    const door: Wall = {
      id: 'd1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'DOOR',
      doorOpen: false,
      revealed: false,
      color: null,
    };
    const nothing: FogUpdate = {
      fog: null,
      revealedTokens: [],
      hiddenTokenIds: [],
      revealedStrokes: [],
      hiddenStrokeIds: [],
      revealedWalls: [],
      hiddenWallIds: [],
      revealedObjects: [],
      hiddenObjectIds: [],
    };
    const rug = { ...table, id: 'rug', stackOrder: table.stackOrder + 1 };
    const before = withContent({
      tokens: [token, goblin],
      strokes: [drawing],
      walls: [door],
      objects: [table, rug],
    });
    const fogged = (fogUpdate: Partial<FogUpdate>) =>
      town(
        applyEvent(before, event({ type: 'FOG_UPDATED', fogUpdate: { ...nothing, ...fogUpdate } })),
      );

    it('leaves every list the one it was, so that nothing is drawn again for it', () => {
      const after = fogged({});

      expect(after.tokens).toBe(town(before).tokens);
      expect(after.strokes).toBe(town(before).strokes);
      expect(after.walls).toBe(town(before).walls);
      expect(after.objects).toBe(town(before).objects);
      expect(after).not.toBe(town(before)); // the fog itself is new
    });

    it('leaves the other lists the ones they were when one changes', () => {
      const lessTokens = fogged({ hiddenTokenIds: ['g'] });
      expect(lessTokens.tokens.map((t) => t.id)).toEqual(['t1']);
      expect(lessTokens.walls).toBe(town(before).walls);
      expect(lessTokens.strokes).toBe(town(before).strokes);
      expect(lessTokens.objects).toBe(town(before).objects);

      const moreWalls = fogged({ revealedWalls: [{ ...door, id: 'w2' }] });
      expect(moreWalls.walls.map((w) => w.id)).toEqual([door.id, 'w2']);
      expect(moreWalls.tokens).toBe(town(before).tokens);

      const lessStrokes = fogged({ hiddenStrokeIds: ['s1'] });
      expect(lessStrokes.strokes).toEqual([]);
      expect(lessStrokes.walls).toBe(town(before).walls);
    });

    it('changes no list in place', () => {
      const lists = town(before);
      const copies = {
        tokens: [...lists.tokens],
        strokes: [...lists.strokes],
        walls: [...lists.walls],
        objects: [...lists.objects],
      };

      fogged({
        hiddenTokenIds: ['g'],
        hiddenStrokeIds: ['s1'],
        hiddenWallIds: [door.id],
        hiddenObjectIds: ['o1'],
        revealedObjects: [{ ...table, id: 'chest', stackOrder: -1 }],
      });

      expect(lists.tokens).toEqual(copies.tokens);
      expect(lists.strokes).toEqual(copies.strokes);
      expect(lists.walls).toEqual(copies.walls);
      expect(lists.objects).toEqual(copies.objects);
    });

    it('still puts objects in the order of their stack: those revealed, and a list that was not', () => {
      const under = fogged({ revealedObjects: [{ ...table, id: 'chest', stackOrder: -1 }] });
      expect(under.objects.map((o) => o.id)).toEqual(['chest', 'o1', 'rug']);

      const unordered = withContent({ objects: [rug, table] });
      const after = town(applyEvent(unordered, event({ type: 'FOG_UPDATED', fogUpdate: nothing })));
      expect(after.objects.map((o) => o.id)).toEqual(['o1', 'rug']);
      expect(town(unordered).objects.map((o) => o.id)).toEqual(['rug', 'o1']);
    });

    it('takes away a hidden one that is told of twice, and one revealed again takes its place', () => {
      const after = fogged({
        hiddenTokenIds: ['g', 'g', 'unknown'],
        revealedTokens: [{ ...token, label: 'New' }],
      });

      expect(after.tokens.map((t) => t.id)).toEqual(['t1']);
      expect(after.tokens[0].label).toBe('New');
    });
  });

  it('switching fog off clears the bitmaps', () => {
    const fog = {
      originX: 0,
      originY: 0,
      cellSize: 14,
      cols: 1,
      rows: 1,
      visible: 'AQ==',
      explored: 'AQ==',
    };
    const state = applyEvent(
      withContent({ fog }),
      event({
        type: 'FOG_UPDATED',
        fogUpdate: {
          fog: null,
          revealedTokens: [],
          hiddenTokenIds: [],
          revealedStrokes: [],
          hiddenStrokeIds: [],
          revealedWalls: [],
          hiddenWallIds: [],
          revealedObjects: [],
          hiddenObjectIds: [],
        },
      }),
    );
    expect(town(state).fog).toBeNull();
  });

  it('clears only the player drawings', () => {
    const gmLine = {
      id: 'g',
      color: '#000000',
      width: 3,
      points: [0, 0, 1, 1],
      playerDrawn: false,
      authorParticipantId: null,
    };
    const playerLine = { ...gmLine, id: 'p', playerDrawn: true };

    const state = applyEvent(
      withContent({ strokes: [gmLine, playerLine] }),
      event({ type: 'PLAYER_STROKES_CLEARED' }),
    );

    expect(town(state).strokes).toEqual([gmLine]);
  });

  describe('several maps', () => {
    const dungeonInfo = {
      id: 'm2',
      name: 'Dungeon',
      mapImageId: null,
      originX: 0,
      originY: 0,
      worldWidth: 2100,
      worldHeight: 1400,
      showGrid: true,
      gridColor: '#ffffff',
      backgroundColor: '#2b2d36',
      gridOpacity: 0.5,
      imageScale: 1,
      imageOffsetX: 0,
      imageOffsetY: 0,
      fogEnabled: false,
      autoRecalculateFog: false,
      defaultVisionRadius: 6,
      turnsEnabled: false,
      turn: 1,
      statesEnabled: false,
      stateTurnsGmOnly: true,
      sortOrder: 1,
      revealed: false,
    };

    function withDungeon(): BoardState {
      return applyEvent(empty, event({ type: 'MAP_ADDED', mapId: 'm2', map: dungeonInfo }));
    }

    it('adds a map without content, once', () => {
      const added = event({ type: 'MAP_ADDED', mapId: 'm2', map: dungeonInfo });
      const state = applyEvent(applyEvent(empty, added), added);
      expect(state.maps.map((m) => m.id)).toEqual(['m1', 'm2']);
      expect(state.maps[1]).toMatchObject({ name: 'Dungeon', tokens: [], revealed: false });
    });

    it('keeps the content of a map when its name or visibility changes', () => {
      let state = applyEvent(withDungeon(), event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      state = applyEvent(
        state,
        event({
          type: 'MAP_UPDATED',
          mapId: 'm2',
          map: { ...dungeonInfo, name: 'Crypt', revealed: true },
        }),
      );
      expect(state.maps[1]).toMatchObject({ name: 'Crypt', revealed: true });
      expect(state.maps[1].tokens).toEqual([token]);
    });

    it('takes whether a map is hatched, and in what color, with the map, and keeps it with its content', () => {
      let state = applyEvent(
        withDungeon(),
        event({
          type: 'MAP_UPDATED',
          mapId: 'm2',
          map: { ...dungeonInfo, hatching: true, hatchingColor: '#3a2f25' },
        }),
      );
      expect(state.maps[1]).toMatchObject({ hatching: true, hatchingColor: '#3a2f25' });
      expect(state.maps[0].hatching).toBeUndefined();
      state = applyEvent(state, event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      expect(state.maps[1]).toMatchObject({ hatching: true, hatchingColor: '#3a2f25' });
    });

    it('keeps the maps in tab order when a map moves or arrives', () => {
      let state = applyEvent(withDungeon(), event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      state = applyEvent(
        state,
        event({ type: 'MAP_UPDATED', mapId: 'm2', map: { ...dungeonInfo, sortOrder: -1 } }),
      );
      expect(state.maps.map((m) => m.id)).toEqual(['m2', 'm1']);
      expect(state.maps[0].tokens).toEqual([token]);

      const cave = { ...dungeonInfo, id: 'm3', name: 'Cave', sortOrder: 0 };
      state = applyEvent(state, event({ type: 'MAP_ADDED', mapId: 'm3', map: cave }));
      expect(state.maps.map((m) => m.id)).toEqual(['m2', 'm1', 'm3']);
    });

    it('reorders the tabs locally right away', () => {
      const state = withMapOrder(withDungeon(), ['m2', 'm1']);
      expect(state.maps.map((m) => [m.id, m.sortOrder])).toEqual([
        ['m2', 0],
        ['m1', 1],
      ]);
    });

    it('applies map events only to their own map', () => {
      const state = applyEvent(withDungeon(), event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      expect(state.maps[0].tokens).toEqual([]);
      expect(state.maps[1].tokens).toEqual([token]);

      const cleared = applyEvent(state, event({ type: 'STROKES_CLEARED', mapId: 'm1' }));
      expect(cleared.maps[1].tokens).toEqual([token]);
    });

    it('ignores events of maps it does not know', () => {
      expect(applyEvent(empty, event({ type: 'TOKEN_ADDED', mapId: 'nope', token }))).toBe(empty);
    });

    it('leaves the board as it is for pings, views, rolls and sheets, which the store takes elsewhere', () => {
      const others: BoardEvent[] = [
        event({ type: 'PING', ping: { participantId: 'p', x: 1, y: 2, pull: false } }),
        event({ type: 'GM_VIEW_REQUEST', mapId: null }),
        event({ type: 'SCHEDULE_CHANGED', mapId: null }),
        event({ type: 'GM_VIEW', gmView: { mapId: 'm1', centerX: 0, centerY: 0, scale: 1 } }),
        event({ type: 'ROLLED', mapId: null, roll: {} as Roll }),
        event({ type: 'SHEET_CHANGED', mapId: null, sheet: {} as CharacterSheet }),
        event({ type: 'MAP_IMPORTED', map: emptyMap }),
      ];
      for (const other of others) {
        expect(applyEvent(empty, other)).toBe(empty);
      }
    });

    it('removes a map', () => {
      const state = applyEvent(withDungeon(), event({ type: 'MAP_REMOVED', mapId: 'm2' }));
      expect(state.maps.map((m) => m.id)).toEqual(['m1']);
    });

    it('moves a token on the right map only', () => {
      const state = applyEvent(withDungeon(), event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      const moved = withTokenPosition(state, 'm2', 't1', 7, 8);
      expect(moved.maps[1].tokens[0]).toMatchObject({ x: 7, y: 8 });
      expect(withTokenPosition(state, 'm1', 't1', 7, 8).maps[1].tokens[0]).toMatchObject({
        x: 1,
        y: 2,
      });
    });

    it('turns a token when given an angle and keeps the way it faces otherwise', () => {
      const state = applyEvent(withDungeon(), event({ type: 'TOKEN_ADDED', mapId: 'm2', token }));
      const turned = withTokenPosition(state, 'm2', 't1', 1, 2, 90);
      expect(turned.maps[1].tokens[0]).toMatchObject({ x: 1, y: 2, rotation: 90 });
      expect(withTokenPosition(turned, 'm2', 't1', 5, 6).maps[1].tokens[0]).toMatchObject({
        x: 5,
        y: 6,
        rotation: 90,
      });
    });

    it('asks for a snapshot when a map shows up that it has no content for', () => {
      const revealed = event({
        type: 'MAP_UPDATED',
        mapId: 'm2',
        map: { ...dungeonInfo, revealed: true },
      });
      expect(needsSync(empty, revealed)).toBe(true);
      expect(needsSync(withDungeon(), revealed)).toBe(false);
      expect(needsSync(empty, event({ type: 'TOKEN_ADDED', token }))).toBe(false);
    });
  });
});

describe('withMap', () => {
  it('changes the map given, keeping the others and the board before as they are', () => {
    const state: BoardState = { ...empty, maps: [emptyMap, { ...emptyMap, id: 'm2' }] };

    const changed = withMap(state, 'm2', (m) => ({ ...m, name: 'Cave' }));

    expect(changed.maps.map((m) => m.name)).toEqual(['Town', 'Cave']);
    expect(changed.maps[0]).toBe(state.maps[0]);
    expect(state.maps[1].name).toBe('Town');
    expect(withMap(state, 'gone', (m) => ({ ...m, name: 'Cave' })).maps).toEqual(state.maps);
  });
});

describe('campaignOf', () => {
  it('is the board without its maps', () => {
    const campaign = campaignOf(empty)!;
    expect('maps' in campaign).toBe(false);
    expect(campaign.sessionName).toBe('Test');
    expect(campaign.settings).toBe(empty.settings);
    expect(campaignOf(null)).toBeNull();
  });
});

describe('sameCampaign', () => {
  const withAlice = applyEvent(empty, event({ type: 'TOKEN_ADDED', token }));

  it('holds while only the maps change, such as a token moving', () => {
    const moved = applyEvent(withAlice, event({ type: 'TOKEN_MOVED', token: { ...token, x: 50 } }));
    expect(sameCampaign(campaignOf(withAlice), campaignOf(moved))).toBe(true);
    const dropped = withTokenPosition(moved, 'm1', 't1', 70, 70);
    expect(sameCampaign(campaignOf(moved), campaignOf(dropped))).toBe(true);
  });

  it('fails once something of the campaign changes', () => {
    const states = [{ id: 's1', name: 'Prone', icon: 'prone', hasDuration: true, mayAct: true }];
    const changed = applyEvent(withAlice, event({ type: 'STATES_CHANGED', states }));
    expect(sameCampaign(campaignOf(withAlice), campaignOf(changed))).toBe(false);
    const renamed = applyEvent(withAlice, event({ type: 'SESSION_RENAMED', sessionName: 'New' }));
    expect(sameCampaign(campaignOf(withAlice), campaignOf(renamed))).toBe(false);
  });

  it('fails when a part shows up that the other has not', () => {
    expect(sameCampaign(campaignOf(empty), campaignOf({ ...empty, gear: [] }))).toBe(false);
  });

  it('tells a campaign from none', () => {
    expect(sameCampaign(null, null)).toBe(true);
    expect(sameCampaign(campaignOf(empty), null)).toBe(false);
    expect(sameCampaign(null, campaignOf(empty))).toBe(false);
  });
});

describe('mapIsEmpty', () => {
  const empty = {
    mapImageId: null,
    walls: [],
    strokes: [],
    objects: [],
    notes: [],
    tokens: [],
  } as unknown as MapState;

  it('holds for a map with nothing drawn on it, PCs and NPCs or not', () => {
    expect(mapIsEmpty(empty)).toBe(true);
    expect(mapIsEmpty({ ...empty, tokens: [{}] } as unknown as MapState)).toBe(true);
  });

  it.each([
    ['a picture', { mapImageId: 'img' }],
    ['walls', { walls: [{}] }],
    ['drawings', { strokes: [{}] }],
    ['objects', { objects: [{}] }],
    ['notes', { notes: [{}] }],
  ])('does not hold for a map with %s', (_, change) => {
    expect(mapIsEmpty({ ...empty, ...change } as unknown as MapState)).toBe(false);
  });
});

describe('mapIsBlank', () => {
  const blank = {
    mapImageId: null,
    walls: [],
    strokes: [],
    objects: [],
    notes: [],
    tokens: [],
  } as unknown as MapState;

  it('holds for a map with nothing on it at all', () => {
    expect(mapIsBlank(blank)).toBe(true);
  });

  it.each([
    ['PCs or NPCs', { tokens: [{}] }],
    ['a picture', { mapImageId: 'img' }],
    ['walls', { walls: [{}] }],
    ['floors', { floors: [{}] }],
  ])('does not hold for a map with %s', (_, change) => {
    expect(mapIsBlank({ ...blank, ...change } as unknown as MapState)).toBe(false);
  });
});

describe('travel maps', () => {
  const board = { maps: [{ ...emptyMap, travel: travelMap() }] } as unknown as BoardState;
  const travelHexes = hexesOf(new Map([[2, { ...PLAIN_LAND, terrain: HILLS }]]), ['terrain']);
  const changed = (travelChange: TravelChange) =>
    ({ type: 'TRAVEL_CHANGED', mapId: 'm1', travelChange }) as unknown as BoardEvent;
  const painted = changed({ hexes: travelHexes });

  it('takes the hexes painted', () => {
    const next = applyEvent(board, painted);
    expect(Land.of(next.maps[0].travel!).at(2).terrain).toBe(HILLS);
  });

  it('takes the parties that are new, changed or gone', () => {
    const scouts = travelParty({ id: 'scouts', name: 'Scouts' });
    const added = applyEvent(board, changed({ parties: [scouts] }));
    expect(added.maps[0].travel!.parties.map(({ id }) => id)).toEqual(['m1', 'scouts']);
    const partiesGone = ['scouts'];
    const after = applyEvent(added, changed({ parties: [travelParty({ hex: 7 })], partiesGone }));
    expect(after.maps[0].travel!.parties).toEqual([travelParty({ hex: 7 })]);
  });

  it('takes where the party is, what is explored, and the sites', () => {
    const parties = [travelParty({ hex: 4, name: 'The Few' })];
    const site = travelSite();
    const next = applyEvent(board, changed({ parties, explored: [4], sites: [site] }));
    expect(next.maps[0].travel).toMatchObject({ parties, sites: [site] });
    expect(Land.of(next.maps[0].travel!).isExplored(4)).toBe(true);
    const gone = applyEvent(next, changed({ sitesGone: [site.id] }));
    expect(gone.maps[0].travel).toMatchObject({ parties, sites: [] });
  });

  it('leaves another map as it is', () => {
    const other = { maps: [emptyMap] } as unknown as BoardState;
    expect(applyEvent(other, painted).maps[0].travel).toBeUndefined();
  });

  it('comes with its land when added', () => {
    const travel = travelMap();
    const added = { type: 'MAP_ADDED', mapId: 'm2', map: { ...emptyMap, id: 'm2' }, travel };
    const next = applyEvent(board, added as unknown as BoardEvent);
    expect(next.maps.find((m) => m.id === 'm2')?.travel).toEqual(travel);
  });

  it('is never blank, so that no imported map takes its place', () => {
    expect(mapIsBlank(emptyMap)).toBe(true);
    expect(mapIsBlank(board.maps[0])).toBe(false);
  });
});
