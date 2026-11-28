import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { TurnCommands } from './turn-commands';

describe('TurnCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('runs the turns of the map shown', async () => {
    const { sent } = await boardSession();
    const turns = TestBed.inject(TurnCommands);

    turns.setTurnsEnabled(true);
    turns.nextTurn();
    turns.setTurn(3);
    turns.setActed('orc', true);

    expect(sent).toEqual([
      { destination: 'map/m1/turns', body: { enabled: true } },
      { destination: 'map/m1/turn/next', body: {} },
      { destination: 'map/m1/turn/set', body: { turn: 3 } },
      { destination: 'map/m1/token/acted', body: { tokenId: 'orc', acted: true } },
    ]);
  });

  it('turns states on, keeps their turns to the GM, and puts a token in a state for some turns (of another) or until cleared', async () => {
    const { sent } = await boardSession();
    const turns = TestBed.inject(TurnCommands);

    turns.setStatesEnabled(true);
    turns.setStateTurnsGmOnly(false);
    turns.setTokenState('orc', 'prone', true, 2);
    turns.setTokenState('orc', 'stunned', false);
    turns.setTokenState('orc', 'stunned', true, 1, 'e-hero');

    expect(sent).toEqual([
      { destination: 'map/m1/states', body: { enabled: true } },
      { destination: 'map/m1/states', body: { turnsGmOnly: false } },
      {
        destination: 'map/m1/token/state',
        body: { tokenId: 'orc', stateId: 'prone', on: true, turns: 2 },
      },
      {
        destination: 'map/m1/token/state',
        body: { tokenId: 'orc', stateId: 'stunned', on: false, turns: null },
      },
      {
        destination: 'map/m1/token/state',
        body: { tokenId: 'orc', stateId: 'stunned', on: true, turns: 1, turnOf: 'e-hero' },
      },
    ]);
  });
});
