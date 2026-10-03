import { describe, expect, it } from 'vitest';
import { applyEvent, BoardState, withTokenPosition } from './board-state';
import { BoardEvent, Token } from './models';

const token: Token = {
  id: 't1',
  type: 'PC',
  label: 'Alice',
  x: 1,
  y: 2,
  color: '#ff0000',
  ownerParticipantId: 'p1',
  imageId: null,
  visionRadius: 6,
};

const empty: BoardState = {
  sessionId: 's',
  sessionName: 'Test',
  joinCode: null,
  mapImageId: null,
  settings: {
    playersMoveAnyPc: false,
    playersAddTokens: false,
    playersDraw: false,
    fogEnabled: false,
    autoRecalculateFog: false,
  },
  tokens: [],
  strokes: [],
  walls: [],
  fog: null,
  participants: [],
};

function event(partial: Partial<BoardEvent>): BoardEvent {
  return {
    type: 'TOKEN_ADDED',
    token: null,
    tokenId: null,
    settled: true,
    stroke: null,
    strokeId: null,
    mapImageId: null,
    participant: null,
    settings: null,
    wall: null,
    wallId: null,
    fogUpdate: null,
    ...partial,
  };
}

describe('applyEvent', () => {
  it('adds a token only once, even when replayed', () => {
    const added = event({ type: 'TOKEN_ADDED', token });
    const state = applyEvent(applyEvent(empty, added), added);
    expect(state.tokens).toEqual([token]);
  });

  it('moves a token', () => {
    const state = applyEvent(
      applyEvent(empty, event({ type: 'TOKEN_ADDED', token })),
      event({ type: 'TOKEN_MOVED', token: { ...token, x: 50, y: 60 } }),
    );
    expect(state.tokens[0]).toMatchObject({ x: 50, y: 60 });
  });

  it('applies token updates such as a new owner', () => {
    const state = applyEvent(
      applyEvent(
        empty,
        event({ type: 'TOKEN_ADDED', token: { ...token, ownerParticipantId: null } }),
      ),
      event({ type: 'TOKEN_UPDATED', token }),
    );
    expect(state.tokens[0].ownerParticipantId).toBe('p1');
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
          fogEnabled: true,
          autoRecalculateFog: false,
        },
      }),
    );
    expect(state.settings).toEqual({
      playersMoveAnyPc: true,
      playersAddTokens: true,
      playersDraw: false,
      fogEnabled: true,
      autoRecalculateFog: false,
    });
  });

  it('removes a token', () => {
    const state = applyEvent(
      applyEvent(empty, event({ type: 'TOKEN_ADDED', token })),
      event({ type: 'TOKEN_REMOVED', tokenId: 't1' }),
    );
    expect(state.tokens).toEqual([]);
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
    expect(state.strokes).toHaveLength(1);
    state = applyEvent(state, event({ type: 'STROKE_ERASED', strokeId: 's1' }));
    expect(state.strokes).toHaveLength(0);
    state = applyEvent(
      applyEvent(state, event({ type: 'STROKE_ADDED', stroke })),
      event({ type: 'STROKES_CLEARED' }),
    );
    expect(state.strokes).toHaveLength(0);
  });

  it('changes the map and tracks joining participants', () => {
    let state = applyEvent(empty, event({ type: 'MAP_CHANGED', mapImageId: 'img' }));
    expect(state.mapImageId).toBe('img');
    state = applyEvent(
      state,
      event({
        type: 'PARTICIPANT_JOINED',
        participant: { id: 'p', displayName: 'Bob', role: 'PLAYER' },
      }),
    );
    expect(state.participants).toHaveLength(1);
  });

  it('does not mutate the previous state', () => {
    const before = applyEvent(empty, event({ type: 'TOKEN_ADDED', token }));
    const after = withTokenPosition(before, 't1', 9, 9);
    expect(before.tokens[0]).toMatchObject({ x: 1, y: 2 });
    expect(after.tokens[0]).toMatchObject({ x: 9, y: 9 });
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
    };
    let state = applyEvent(empty, event({ type: 'WALL_ADDED', wall: door }));
    expect(state.walls).toEqual([door]);
    state = applyEvent(state, event({ type: 'WALL_UPDATED', wall: { ...door, doorOpen: true } }));
    expect(state.walls[0].doorOpen).toBe(true);
    state = applyEvent(state, event({ type: 'WALL_REMOVED', wallId: 'w1' }));
    expect(state.walls).toEqual([]);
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
    const fog = { cellSize: 14, cols: 1, rows: 1, visible: 'AQ==', explored: 'AQ==' };
    const door = {
      id: 'd1',
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'DOOR' as const,
      doorOpen: false,
      revealed: false,
    };
    const old = { ...door, id: 'old' };
    const before: BoardState = {
      ...empty,
      tokens: [token, goblin],
      strokes: [drawing],
      walls: [old],
    };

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
          revealedDoors: [door],
          hiddenDoorIds: ['old'],
        },
      }),
    );

    expect(after.fog).toEqual(fog);
    expect(after.tokens.map((t) => t.id)).toEqual(['t1', 'dragon']);
    expect(after.strokes).toEqual([]);
    expect(after.walls).toEqual([door]);
  });

  it('switching fog off clears the bitmaps', () => {
    const fog = { cellSize: 14, cols: 1, rows: 1, visible: 'AQ==', explored: 'AQ==' };
    const state = applyEvent(
      { ...empty, fog },
      event({
        type: 'FOG_UPDATED',
        fogUpdate: {
          fog: null,
          revealedTokens: [],
          hiddenTokenIds: [],
          revealedStrokes: [],
          hiddenStrokeIds: [],
          revealedDoors: [],
          hiddenDoorIds: [],
        },
      }),
    );
    expect(state.fog).toBeNull();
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
      { ...empty, strokes: [gmLine, playerLine] },
      event({ type: 'PLAYER_STROKES_CLEARED' }),
    );

    expect(state.strokes).toEqual([gmLine]);
  });
});
