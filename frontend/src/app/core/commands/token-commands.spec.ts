import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { AddTokenCommand, UpdateTokenCommand } from '../models';
import { TokenCommands } from './token-commands';

describe('TokenCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('adds and changes tokens on the map shown, or on the one given', async () => {
    const { sent } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);
    const add = { label: 'Rat' } as AddTokenCommand;
    const update = { tokenId: 'orc', label: 'Big orc' } as UpdateTokenCommand;

    tokens.addToken(add);
    tokens.addToken(add, 'm2');
    tokens.updateToken(update);
    tokens.updateToken(update, 'm2');

    expect(sent).toEqual([
      { destination: 'map/m1/token/add', body: add },
      { destination: 'map/m2/token/add', body: add },
      { destination: 'map/m1/token/update', body: update },
      { destination: 'map/m2/token/update', body: update },
    ]);
  });

  it('copies tokens to the map shown, gives them to players, and sets what they see and who sees them', async () => {
    const { sent } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);

    tokens.copyTokens(['pip', 'ada'], 70, 70);
    tokens.copyTokens(['pip'], 0, 0, [{ x: 140, y: 140 }]);
    tokens.assignOwner('orc', 'p-cara');
    tokens.assignOwner('orc', null);
    tokens.setVision('orc', 4);
    tokens.setVision('orc', 4, 2);
    tokens.setTokenLight('orc', null);
    tokens.setTokenRevealed('orc', false);
    tokens.removeToken('orc', 'u1');

    expect(sent).toEqual([
      {
        destination: 'map/m1/token/copy',
        body: { tokenIds: ['pip', 'ada'], x: 70, y: 70, positions: null },
      },
      {
        destination: 'map/m1/token/copy',
        body: { tokenIds: ['pip'], x: 0, y: 0, positions: [{ x: 140, y: 140 }] },
      },
      {
        destination: 'map/m1/token/assign',
        body: { tokenId: 'orc', ownerParticipantId: 'p-cara' },
      },
      { destination: 'map/m1/token/assign', body: { tokenId: 'orc', ownerParticipantId: null } },
      { destination: 'map/m1/token/vision', body: { tokenId: 'orc', visionRadius: 4 } },
      {
        destination: 'map/m1/token/vision',
        body: { tokenId: 'orc', visionRadius: 4, darkSight: 2 },
      },
      { destination: 'map/m1/token/light', body: { tokenId: 'orc', light: null } },
      { destination: 'map/m1/token/reveal', body: { tokenId: 'orc', revealed: false } },
      { destination: 'map/m1/token/remove', body: { tokenId: 'orc', undoId: 'u1' } },
    ]);
  });

  it('relays each step of a move, putting only where the token ends up into the board', async () => {
    const { sent, shownMap } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);
    const orc = () => shownMap().tokens.find((t) => t.id === 'orc')!;

    tokens.moveToken('orc', 140, 70, 0, false);
    expect(orc()).toMatchObject({ x: 70, y: 70 });
    tokens.moveToken('orc', 210, 140, 90, true);

    expect(orc()).toMatchObject({ x: 210, y: 140, rotation: 90 });
    expect(sent).toEqual([
      {
        destination: 'map/m1/token/move',
        body: { tokenId: 'orc', x: 140, y: 70, rotation: 0, done: false },
      },
      {
        destination: 'map/m1/token/move',
        body: { tokenId: 'orc', x: 210, y: 140, rotation: 90, done: true },
      },
    ]);
  });

  it('says that walls stop a move, or that the token is placed, when so', async () => {
    const { sent } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);

    tokens.moveToken('orc', 210, 140, 0, true, 'm1', [], { wallsStop: true });
    tokens.moveToken('orc', 280, 140, 0, true, 'm1', [], { placed: true });

    const move = { tokenId: 'orc', y: 140, rotation: 0, done: true };
    expect(sent.map((s) => s.body)).toEqual([
      { ...move, x: 210, wallsStop: true },
      { ...move, x: 280, placed: true },
    ]);
  });

  it('sends the waypoints a drag goes by, when it has some', async () => {
    const { sent } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);

    tokens.moveToken('orc', 210, 140, 0, true, 'm1', [{ x: 70, y: 140 }]);
    tokens.moveToken('orc', 280, 140, 0, true, 'm1', []);

    expect(sent).toEqual([
      {
        destination: 'map/m1/token/move',
        body: {
          tokenId: 'orc',
          x: 210,
          y: 140,
          rotation: 0,
          done: true,
          waypoints: [{ x: 70, y: 140 }],
        },
      },
      {
        destination: 'map/m1/token/move',
        body: { tokenId: 'orc', x: 280, y: 140, rotation: 0, done: true },
      },
    ]);
  });

  it('shows a new height here at once, and sends it only when asked to', async () => {
    const { sent, store } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);
    const orc = () =>
      store
        .board()!
        .maps.find((m) => m.id === 'm1')!
        .tokens.find((t) => t.id === 'orc');

    tokens.showTokenElevation('orc', 3, 'm1');
    expect(orc()?.elevation).toBe(3);
    expect(sent).toEqual([]);

    tokens.setTokenElevation('orc', -1, 'm1');
    expect(orc()?.elevation).toBe(-1);
    expect(sent).toEqual([
      { destination: 'map/m1/token/elevation', body: { tokenId: 'orc', elevation: -1 } },
    ]);
  });

  it('settles a drag on the map it was made on, after another map is shown', async () => {
    const { sent, store } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);
    store.selectMap('m2');

    tokens.moveToken('orc', 210, 140, 90, true, 'm1');

    const orc = store
      .board()!
      .maps.find((m) => m.id === 'm1')!
      .tokens.find((t) => t.id === 'orc');
    expect(orc).toMatchObject({ x: 210, y: 140, rotation: 90 });
    expect(sent).toEqual([
      {
        destination: 'map/m1/token/move',
        body: { tokenId: 'orc', x: 210, y: 140, rotation: 90, done: true },
      },
    ]);
  });

  it('keeps where a token was dropped when the echo of an earlier step comes back, until its own echo does', async () => {
    const { event, shownMap } = await boardSession();
    const tokens = TestBed.inject(TokenCommands);
    const orc = () => shownMap().tokens.find((t) => t.id === 'orc')!;
    const echo = (x: number, settled: boolean) =>
      event({ type: 'TOKEN_MOVED', mapId: 'm1', token: { ...orc(), x, y: 70 }, settled });

    tokens.moveToken('orc', 140, 70, 0, false);
    tokens.moveToken('orc', 210, 70, 0, true);
    echo(140, false);
    expect(orc().x).toBe(210);

    echo(210, true); // the drop's own echo ends the move made here
    echo(350, true); // someone else's move then goes into the board
    expect(orc().x).toBe(350);
  });
});
