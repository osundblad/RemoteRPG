import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, PLAYER } from '../../../testing/board-session';
import { TableCommands } from './table-commands';

describe('TableCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('rolls dice, hidden or not, and once for each PC of the map shown', async () => {
    const { sent } = await boardSession();
    const table = TestBed.inject(TableCommands);

    table.roll('2d6+1', false);
    table.roll('1d20', true, true);

    expect(sent).toEqual([
      {
        destination: 'roll',
        body: { notation: '2d6+1', hidden: false, forPcs: false, mapId: null, preview: false },
      },
      {
        destination: 'roll',
        body: { notation: '1d20', hidden: true, forPcs: true, mapId: 'm1', preview: false },
      },
    ]);
  });

  it('rolls one die under the id and label given, for its result to be found in the log', async () => {
    const { sent } = await boardSession();
    TestBed.inject(TableCommands).rollLabelled('d20', true, 'r1', 'Hit location of Orc');

    expect(sent).toEqual([
      {
        destination: 'roll',
        body: {
          notation: 'd20',
          hidden: true,
          forPcs: false,
          mapId: null,
          preview: false,
          id: 'r1',
          label: 'Hit location of Orc',
        },
      },
    ]);
  });

  it('rolls a test from a sheet, as hard as chosen and with the modifier given', async () => {
    const { sent } = await boardSession();
    const table = TestBed.inject(TableCommands);

    table.sheetRoll('t1', 'SKILL', 'Lyssna');
    table.sheetRoll('t1', 'STAT', 's1', 'Svår', -2);

    expect(sent).toEqual([
      {
        destination: 'sheet-roll',
        body: { tokenId: 't1', kind: 'SKILL', name: 'Lyssna', difficulty: null, mod: 0 },
      },
      {
        destination: 'sheet-roll',
        body: { tokenId: 't1', kind: 'STAT', name: 's1', difficulty: 'Svår', mod: -2 },
      },
    ]);
  });

  it('shows only game masters the dice the GM tries in the player view', async () => {
    const { store, last } = await boardSession();
    store.setViewAsPlayers(true);

    TestBed.inject(TableCommands).roll('1d6', false);

    expect(last()?.body).toMatchObject({ preview: true });
  });

  it('pings a point, pulling everybody’s view there only for the GM', async () => {
    const gm = await boardSession();
    TestBed.inject(TableCommands).ping(70, 140, true);
    expect(gm.last()).toEqual({ destination: 'map/m1/ping', body: { x: 70, y: 140, pull: true } });

    TestBed.resetTestingModule();
    const player = await boardSession({ me: PLAYER });
    TestBed.inject(TableCommands).ping(70, 140, true);
    expect(player.last()?.body).toEqual({ x: 70, y: 140, pull: false });
  });

  it('measures on the map given, and takes the measure away with no points', async () => {
    const { sent } = await boardSession();
    const table = TestBed.inject(TableCommands);

    table.measure('m2', { fromX: 35, fromY: 35, toX: 245, toY: 105 }, false, false);
    table.measure('m1', null, true, true);

    expect(sent).toEqual([
      {
        destination: 'map/m2/measure',
        body: { fromX: 35, fromY: 35, toX: 245, toY: 105, ended: false, shown: false },
      },
      {
        destination: 'map/m1/measure',
        body: { fromX: null, fromY: null, toX: null, toY: null, ended: true, shown: true },
      },
    ]);
  });

  it('places a template on the map given, takes it away with none, and asks to take away another’s', async () => {
    const { sent } = await boardSession();
    const table = TestBed.inject(TableCommands);
    const placed = {
      shape: 'CONE' as const,
      originX: 70,
      originY: 105,
      originSize: 1,
      originTokenId: 'orc',
      towardX: 350,
      towardY: 105,
      size: 4,
    };

    table.template('m2', placed, false, false);
    table.template('m1', null, true, true);
    table.clearTemplate('m1', 'p-bo', true);

    expect(sent).toEqual([
      { destination: 'map/m2/template', body: { ...placed, ended: false, shown: false } },
      {
        destination: 'map/m1/template',
        body: {
          shape: null,
          originX: null,
          originY: null,
          originSize: null,
          originTokenId: null,
          towardX: null,
          towardY: null,
          size: null,
          ended: true,
          shown: true,
        },
      },
      { destination: 'map/m1/template/clear', body: { participantId: 'p-bo', shown: true } },
    ]);
  });

  it('asks for the GM’s view, answers with it, and puts back what was deleted', async () => {
    const { sent } = await boardSession();
    const table = TestBed.inject(TableCommands);
    const view = { mapId: 'm1', centerX: 100, centerY: 200, scale: 1.5 };

    table.requestGmView();
    table.publishGmView(view);
    table.restoreDeleted('u1');

    expect(sent).toEqual([
      { destination: 'gm-view/request', body: undefined },
      { destination: 'gm-view/publish', body: view },
      { destination: 'undo/restore', body: { undoId: 'u1' } },
    ]);
  });

  it('raises and lowers hands, says the player is away, and plays the safety card', async () => {
    const { sent } = await boardSession({ me: PLAYER });
    const table = TestBed.inject(TableCommands);

    table.raiseHand(true);
    table.lowerHand('p-dan');
    table.lowerHand(null);
    table.setAway(true);
    table.playSafetyCard('REWIND');

    expect(sent).toEqual([
      { destination: 'hand', body: { up: true } },
      { destination: 'hand/lower', body: { participantId: 'p-dan' } },
      { destination: 'hand/lower', body: { participantId: null } },
      { destination: 'away', body: { away: true } },
      { destination: 'safety', body: { kind: 'REWIND' } },
    ]);
  });
});
