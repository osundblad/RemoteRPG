import { describe, expect, it } from 'vitest';
import { applyEvent, BoardState, needsSync, withNotePosition, withTokenPosition } from './board-state';
import { BoardEvent, MapState, Note, Token } from './models';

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
  gridOpacity: 0.5,
  imageScale: 1,
  imageOffsetX: 0,
  imageOffsetY: 0,
  fogEnabled: false,
  autoRecalculateFog: false,
  revealed: true,
  tokens: [],
  strokes: [],
  walls: [],
  notes: [],
  fog: null,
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
  settings: { playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false, doorThickness: 16 },
  maps: [emptyMap],
  participants: [],
};

/** The (first) map of a state. */
function town(state: BoardState): MapState {
  return state.maps[0];
}

/** A state whose only map has the given content. */
function withContent(content: Partial<MapState>): BoardState {
  return { ...empty, maps: [{ ...emptyMap, ...content }] };
}

function event(partial: Partial<BoardEvent>): BoardEvent {
  return {
    type: 'TOKEN_ADDED',
    mapId: 'm1',
    token: null,
    tokenId: null,
    settled: true,
    stroke: null,
    strokeId: null,
    participant: null,
    settings: null,
    wall: null,
    wallId: null,
    fogUpdate: null,
    map: null,
    gmView: null,
    note: null,
    noteId: null,
    ...partial,
  };
}

describe('applyEvent', () => {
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
        },
      }),
    );
    expect(state.settings).toEqual({
      playersMoveAnyPc: true,
      playersAddTokens: true,
      playersDraw: false,
      doorThickness: 24,
    });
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
    };
    let state = applyEvent(empty, event({ type: 'STROKE_ADDED', stroke }));
    expect(town(state).strokes).toHaveLength(1);
    state = applyEvent(state, event({ type: 'STROKE_ERASED', strokeId: 's1' }));
    expect(town(state).strokes).toHaveLength(0);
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

  it('tracks participant presence through away, disconnected and back, and removes them', () => {
    const bob = { id: 'p', displayName: 'Bob', role: 'PLAYER', presence: 'DISCONNECTED' } as const;
    const joined = applyEvent(empty, event({ type: 'PARTICIPANT_JOINED', mapId: null, participant: bob }));
    expect(joined.participants[0].presence).toBe('CONNECTED');

    const away = applyEvent(joined, event({ type: 'PARTICIPANT_AWAY', mapId: null, participant: bob }));
    expect(away.participants[0].presence).toBe('AWAY');

    const gone = applyEvent(away, event({ type: 'PARTICIPANT_DISCONNECTED', mapId: null, participant: bob }));
    expect(gone.participants[0].presence).toBe('DISCONNECTED');

    const back = applyEvent(gone, event({ type: 'PARTICIPANT_CONNECTED', mapId: null, participant: bob }));
    expect(back.participants[0].presence).toBe('CONNECTED');

    const removed = applyEvent(back, event({ type: 'PARTICIPANT_REMOVED', mapId: null, participant: bob }));
    expect(removed.participants).toHaveLength(0);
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

  it('optimistically moves a note by id', () => {
    const state = withNotePosition(withContent({ notes: [note] }), 'm1', 'n1', 5, 6);
    expect(town(state).notes[0]).toMatchObject({ x: 5, y: 6 });
  });

  it('applies a fog update: new bitmaps, revealed things appear, hidden things vanish', () => {
    const goblin: Token = { ...token, id: 'g', type: 'NPC', ownerParticipantId: null };
    const drawing = {
      id: 's1',
      color: '#000000',
      width: 3,
      points: [0, 0, 1, 1],
      playerDrawn: false,
    };
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 1, rows: 1, visible: 'AQ==', explored: 'AQ==', sight: '' };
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
    const before = withContent({ tokens: [token, goblin], strokes: [drawing], walls: [old] });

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
        },
      }),
    );

    expect(town(after).fog).toEqual(fog);
    expect(town(after).tokens.map((t) => t.id)).toEqual(['t1', 'dragon']);
    expect(town(after).strokes).toEqual([]);
    expect(town(after).walls).toEqual([door]);
  });

  it('switching fog off clears the bitmaps', () => {
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 1, rows: 1, visible: 'AQ==', explored: 'AQ==', sight: '' };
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
      gridOpacity: 0.5,
      imageScale: 1,
      imageOffsetX: 0,
      imageOffsetY: 0,
      fogEnabled: false,
      autoRecalculateFog: false,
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
