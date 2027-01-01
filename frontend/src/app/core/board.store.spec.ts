import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { delay, Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { provideApi } from '../../testing/api';

import {
  BoardSocketService,
  CAMPAIGN_DELETED_REASON,
  LEFT_REASON,
  ConnectionState,
  SocketHandlers,
} from './board-socket.service';
import { BoardStore, OTHERS_DRAG_MS } from './board.store';
import { NoticeService } from '../ui/notices';
import { NOTICE_ERROR_MS, NOTICE_SHOWN_MS } from './notice-time';
import { CampaignCommands } from './commands/campaign-commands';
import { DrawingCommands } from './commands/drawing-commands';
import { MapCommands } from './commands/map-commands';
import { NoteCommands } from './commands/note-commands';
import { ObjectCommands } from './commands/object-commands';
import { TableCommands } from './commands/table-commands';
import { TokenCommands } from './commands/token-commands';
import { WallCommands } from './commands/wall-commands';
import {
  AddedReply,
  BoardEvent,
  BoardSnapshot,
  MapInfo,
  MapObject,
  Note,
  Participant,
  Roll,
  SessionInfo,
  SessionSettings,
  Token,
} from './models';
import { boardSession, campaignSnapshot, PLAYER } from '../../testing/board-session';
import { LimitsService } from './limits';
import { RejoinKeysService } from './rejoin-keys.service';
import { setTabParticipant, tabParticipant } from './tab-login';

const gm: SessionInfo = {
  sessionId: 's1',
  sessionName: 'Campaign',
  joinCode: 'CODE1234',
  participantId: 'gm-1',
  displayName: 'GM',
  role: 'GM',
  rejoinKey: 'key',
};

const map = (id: string): MapInfo => ({ id, name: `Map ${id}`, revealed: true }) as MapInfo;

const snapshot = (...mapIds: string[]) =>
  ({
    sessionId: 's1',
    participants: [],
    rolls: [],
    maps: mapIds.map((id) => ({
      ...map(id),
      tokens: [],
      strokes: [],
      walls: [],
      notes: [],
      objects: [],
      fog: null,
    })),
  }) as unknown as BoardSnapshot;

/** The store over stand-ins for the socket (handlers captured, sends recorded) and the board's REST call. */
function setup(board: () => Observable<BoardSnapshot>, me: SessionInfo = gm) {
  let handlers!: SocketHandlers;
  const state = signal<ConnectionState>('disconnected');
  const socket = {
    state,
    sent: [] as string[],
    bodies: [] as unknown[],
    requestIds: [] as (string | undefined)[],
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    /** Set to drop what is sent, as the real socket does while offline. */
    offline: false,
    send(destination: string, body?: unknown, requestId?: string) {
      if (this.offline) {
        return false;
      }
      this.sent.push(destination);
      this.bodies.push(body);
      this.requestIds.push(requestId);
      return true;
    },
  };
  const api = { board: vi.fn(board), me: vi.fn(() => of(me)) };
  TestBed.configureTestingModule({
    providers: [{ provide: BoardSocketService, useValue: socket }, ...provideApi(api)],
  });
  const store = TestBed.inject(BoardStore);
  store.enter(me);
  const connected = async () => {
    state.set('connected');
    handlers.onConnected();
    await Promise.resolve();
  };
  const event = (e: Partial<BoardEvent>) =>
    handlers.onEvent(e as BoardEvent, me.role === 'GM' ? 'gm' : 'players');
  const playersEvent = (e: Partial<BoardEvent>) => handlers.onEvent(e as BoardEvent, 'players');
  /** The server rejected a command, e.g. a move the viewer may not make. */
  const error = (message: string) => handlers.onError({ status: 400, message });
  /** One of the server's limits refused a command. */
  const pastALimit = (message: string) => handlers.onError({ status: 400, message, limit: true });
  /** The server did not make a roll. */
  const rollRefused = (message: string, rollId: string | null = null) =>
    handlers.onError({ status: 429, message, rollRefused: true, rollId });
  /** The server refused the board itself, e.g. as the viewer's campaign login was logged out. */
  const refused = (message: string) => handlers.onRefused(message);
  /** The server says what a command sent with a request id added. */
  const added = (reply: AddedReply) => handlers.onAdded!(reply);
  return {
    added,
    store,
    api,
    socket,
    connected,
    event,
    playersEvent,
    error,
    pastALimit,
    rollRefused,
    refused,
    campaignCommands: TestBed.inject(CampaignCommands),
    drawingCommands: TestBed.inject(DrawingCommands),
    mapCommands: TestBed.inject(MapCommands),
    noteCommands: TestBed.inject(NoteCommands),
    objectCommands: TestBed.inject(ObjectCommands),
    tableCommands: TestBed.inject(TableCommands),
    tokenCommands: TestBed.inject(TokenCommands),
    wallCommands: TestBed.inject(WallCommands),
  };
}

/** What was told in notices, kind and words. */
function told(): string[] {
  return TestBed.inject(NoticeService)
    .notices()
    .map((n) => `${n.kind}: ${n.text}`);
}

describe('BoardStore', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    setTabParticipant(null);
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('commands for a given map', () => {
    it('adds tokens and objects to, and changes tokens on, the map given rather than the one shown', async () => {
      const { store, socket, connected, objectCommands, tokenCommands } = setup(() =>
        of(snapshot('m1', 'm2')),
      );
      await connected();
      expect(store.activeMap()?.id).toBe('m1');

      tokenCommands.addToken({ label: 'Orc' } as never, 'm2');
      objectCommands.addObject({ name: 'Chair' } as never, 'm2');
      tokenCommands.updateToken({ tokenId: 't', label: 'Orc', color: '#000', imageId: null }, 'm2');
      tokenCommands.addToken({ label: 'Rat' } as never);
      expect(socket.sent).toEqual([
        'ping',
        'map/m2/token/add',
        'map/m2/object/add',
        'map/m2/token/update',
        'map/m1/token/add',
      ]);
    });
  });

  describe('adding with a request id', () => {
    it('sends it with the add, and hands what the server says it added to what waits for it, once', async () => {
      const { store, socket, connected, objectCommands, tokenCommands, added } = setup(() =>
        of(snapshot('m1')),
      );
      await connected();
      const got = vi.fn();

      const requestId = store.whenAdded(got);
      tokenCommands.addToken({ label: 'Orc' } as never, undefined, requestId);
      tokenCommands.copyTokens(['t1'], 0, 0, null, 'r-copy');
      objectCommands.addObject({ name: 'Chair' } as never, 'm1', 'r-object');
      expect(socket.sent.slice(-3)).toEqual([
        'map/m1/token/add',
        'map/m1/token/copy',
        'map/m1/object/add',
      ]);
      expect(socket.requestIds.slice(-3)).toEqual([requestId, 'r-copy', 'r-object']);

      added({ requestId: crypto.randomUUID(), things: [] }); // someone else's
      added({ requestId, things: [{ id: 'orc', x: 105, y: 35 }] });
      added({ requestId, things: [{ id: 'again', x: 0, y: 0 }] });
      expect(got).toHaveBeenCalledExactlyOnceWith([{ id: 'orc', x: 105, y: 35 }]);
    });

    it('lets go of the oldest that wait past 100, as a refused add is never answered', async () => {
      const { store, connected, added } = setup(() => of(snapshot('m1')));
      await connected();
      const oldest = vi.fn();
      const newest = vi.fn();

      const first = store.whenAdded(oldest);
      for (let i = 0; i < 99; i++) {
        store.whenAdded(vi.fn());
      }
      const last = store.whenAdded(newest);
      added({ requestId: first, things: [] });
      added({ requestId: last, things: [] });

      expect(oldest).not.toHaveBeenCalled();
      expect(newest).toHaveBeenCalledOnce();
    });
  });

  it('changes the board shown, and nothing while there is none', async () => {
    const { store, connected } = setup(() => of(snapshot('m1')));
    await connected();
    let changes = 0;
    const change = (board: NonNullable<ReturnType<typeof store.board>>) => {
      changes++;
      return { ...board, joinCode: 'NEW' };
    };

    store.updateBoard(change);
    expect(store.board()?.joinCode).toBe('NEW');

    store.goHome();
    store.updateBoard(change);
    expect(store.board()).toBeNull();
    expect(changes).toBe(1);
  });

  describe('rolling', () => {
    const rolled = (id: string) =>
      ({
        id,
        participantId: 'p-bo',
        name: 'Bo',
        notation: 'd6',
        results: [],
        hidden: false,
        at: `2026-01-01T10:00:0${id.length}Z`,
      }) as never;

    it('notes the rolls that arrive as they are made, each once, but not those the board loads with', async () => {
      const { store, connected, event, playersEvent } = setup(() =>
        of({ ...snapshot('m1'), rolls: [rolled('old')] } as BoardSnapshot),
      );
      await connected();
      expect(store.rolls().map((r) => r.id)).toEqual(['old']);
      expect(store.liveRolls()).toEqual([]);

      event({ type: 'ROLLED', roll: rolled('a') });
      playersEvent({ type: 'ROLLED', roll: rolled('a') }); // a public roll comes to the GM on both topics
      event({ type: 'ROLLED', roll: rolled('bb') });

      expect(store.liveRolls()).toEqual(['a', 'bb']);
    });

    it('tells each line that is no roll once as it arrives, and again with a change gone on it', async () => {
      const { store, connected, event, playersEvent } = setup(() => of(snapshot('m1')));
      await connected();
      const told: string[] = [];
      store.incomingNote.subscribe((roll) => told.push(roll.note ?? ''));
      const note = (text: string, undone = false) =>
        ({ ...(rolled('n') as object), notation: '', note: text, undone }) as never;

      event({ type: 'ROLLED', roll: note('Hero · Bennies 2 → 3') });
      playersEvent({ type: 'ROLLED', roll: note('Hero · Bennies 2 → 3') });
      event({ type: 'ROLLED', roll: note('Hero · Bennies 2 → 4') });
      event({ type: 'ROLLED', roll: note('Hero · Bennies 2 → 4', true) });
      event({ type: 'ROLLED', roll: rolled('a') });

      expect(told).toEqual(['Hero · Bennies 2 → 3', 'Hero · Bennies 2 → 4']);
      expect(store.rolls().find((r) => r.id === 'n')?.undone).toBe(true);
    });

    describe('whether the game is saved', () => {
      const since = '2026-12-25T17:42:00Z';
      const notices = () =>
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => [n.kind, n.text]);

      it('keeps since when it is not, also in the player view, and tells once that it is again', async () => {
        const { store, connected, event } = setup(() => of(snapshot('m1')));
        await connected();
        expect(store.saving()).toEqual({ unsavedSince: null, savedAgainAt: null });
        store.setViewAsPlayers(true);

        event({ type: 'SAVING_CHANGED', mapId: null, unsavedSince: since });
        expect(store.saving().unsavedSince).toBe(since);
        expect(notices()).toEqual([]);

        event({ type: 'SAVING_CHANGED', mapId: null });
        event({ type: 'SAVING_CHANGED', mapId: null });
        expect(store.saving().unsavedSince).toBeNull();
        expect(store.saving().savedAgainAt).not.toBeNull();
        expect(notices()).toEqual([['success', 'The game is saved again.']]);
      });

      it('takes it from the board as it is loaded, telling nobody that it was saved when that says nothing', async () => {
        let unsavedSince: string | null = since;
        const { store, connected } = setup(() => of({ ...snapshot('m1'), unsavedSince }));
        await connected();
        expect(store.saving().unsavedSince).toBe(since);

        unsavedSince = null; // the server started again, maybe without what was not saved
        await connected();
        expect(store.saving()).toEqual({ unsavedSince: null, savedAgainAt: null });
        expect(notices()).toEqual([]);
      });

      it('goes by what it was told while the board was loading, which is newer than what came with it', async () => {
        const loads = new Subject<BoardSnapshot>();
        const { store, connected, event } = setup(() => loads);
        await connected();
        event({ type: 'SAVING_CHANGED', mapId: null, unsavedSince: since });
        loads.next(snapshot('m1'));
        loads.complete();
        await Promise.resolve();
        await Promise.resolve();

        expect(store.board()).not.toBeNull();
        expect(store.saving().unsavedSince).toBe(since);
      });

      it('forgets it with the campaign', async () => {
        const { store, connected, event } = setup(() => of(snapshot('m1')));
        await connected();
        event({ type: 'SAVING_CHANGED', mapId: null, unsavedSince: since });
        store.goHome();
        expect(store.saving().unsavedSince).toBeNull();
      });
    });

    it('counts the changes of the planned sessions, so what shows them loads them again', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();
      expect(store.scheduleChanged()).toBe(0);

      event({ type: 'SCHEDULE_CHANGED', mapId: null });

      expect(store.scheduleChanged()).toBe(1);
    });

    it('loads the dice log again when logs change (a GM deleted one), keeping the rolls made while it loads', async () => {
      const { store, api, connected, event } = setup(() =>
        of({ ...snapshot('m1'), rolls: [rolled('a'), rolled('bb')] } as BoardSnapshot),
      );
      await connected();
      const answer = new Subject<Roll[]>();
      const rolls = vi.fn(() => answer);
      Object.assign(api, { rolls });

      event({ type: 'LOGS_CHANGED', mapId: null });
      event({ type: 'ROLLED', roll: rolled('cccc') }); // made while the log loads
      answer.next([rolled('a')]); // bb was the latest session's, deleted
      answer.complete();
      await vi.advanceTimersByTimeAsync(0);

      expect(store.logsChanged()).toBe(1);
      expect(rolls).toHaveBeenCalledWith('s1', false);
      expect(store.rolls().map((r) => r.id)).toEqual(['a', 'cccc']);
    });

    it('keeps the dice log as it was when it could not be loaded again', async () => {
      const { store, api, connected, event } = setup(() =>
        of({ ...snapshot('m1'), rolls: [rolled('a')] } as BoardSnapshot),
      );
      await connected();
      Object.assign(api, { rolls: vi.fn(() => throwError(() => new Error('down'))) });

      event({ type: 'LOGS_CHANGED', mapId: null });
      await vi.advanceTimersByTimeAsync(0);

      expect(store.rolls().map((r) => r.id)).toEqual(['a']);
    });

    it('keeps only the latest live rolls, and forgets them when the viewer leaves', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();
      for (let i = 0; i < 25; i++) {
        event({ type: 'ROLLED', roll: rolled(`r${i}`) });
      }
      expect(store.liveRolls()).toHaveLength(20);
      expect(store.liveRolls().at(-1)).toBe('r24');

      store.enter(gm);
      expect(store.liveRolls()).toEqual([]);
    });

    it('marks a roll the GM makes in the player view, so only game masters see it', async () => {
      const { store, socket, connected, tableCommands } = setup(() => of(snapshot('m1')));
      await connected();

      tableCommands.roll('d20', false);
      store.setViewAsPlayers(true);
      tableCommands.roll('d6', false);

      const rolls = socket.bodies.filter((_, i) => socket.sent[i] === 'roll');
      expect(rolls).toEqual([
        expect.objectContaining({ notation: 'd20', preview: false }),
        expect.objectContaining({ notation: 'd6', preview: true }),
      ]);
    });
  });

  describe('the map shown in the player view', () => {
    const playersBoard = (revealed: boolean, ...ids: string[]) => ({
      ...snapshot(...ids),
      maps: snapshot(...ids).maps.map((m) => (m.id === 'm2' ? { ...m, revealed } : m)),
    });

    /** The GM on the hidden map m2, gone to the player view. */
    async function onHiddenMap() {
      const made = setup(() => of(playersBoard(false, 'm1', 'm2')));
      await made.connected();
      made.store.selectMap('m2');
      made.store.setViewAsPlayers(true);
      await Promise.resolve();
      made.api.board.mockClear();
      const changed = async (e: Partial<BoardEvent>) => {
        made.event(e);
        await vi.advanceTimersByTimeAsync(200);
      };
      return { ...made, changed };
    }

    it('is the one the GM was on, asked for also when it is hidden, and the same back in the GM view', async () => {
      const { store, api, connected } = setup(() => of(playersBoard(false, 'm1', 'm2')));
      await connected();
      store.selectMap('m2');

      store.setViewAsPlayers(true);
      await Promise.resolve();
      expect(api.board).toHaveBeenLastCalledWith('s1', true, 'm2');
      expect(store.activeMapId()).toBe('m2');

      store.selectMap('m1'); // the other tab: the hidden map stays among them
      store.setViewAsPlayers(false);
      await Promise.resolve();
      expect(api.board).toHaveBeenLastCalledWith('s1', false, null);
    });

    it('is the first one of the GM when none was picked, even if that is hidden', async () => {
      const { store, api, connected } = setup(() => of(playersBoard(false, 'm2', 'm1')));
      await connected();

      store.setViewAsPlayers(true);

      expect(api.board).toHaveBeenLastCalledWith('s1', true, 'm2');
      expect(store.activeMapId()).toBe('m2');
    });

    it('is asked for again after a reload of the page', async () => {
      const { store, api, connected } = await onHiddenMap();
      store.enter(gm);
      await connected();

      expect(api.board).toHaveBeenLastCalledWith('s1', true, 'm2');
    });

    it('is loaded again after changes of a hidden one, which the players get no events for', async () => {
      const { api, changed, event } = await onHiddenMap();

      event({ type: 'WALL_ADDED', mapId: 'm2' });
      event({ type: 'WALL_ADDED', mapId: 'm2' });
      expect(api.board).not.toHaveBeenCalled();
      await changed({ type: 'MAP_UPDATED', mapId: 'm2', map: { ...map('m2'), revealed: false } });

      expect(api.board).toHaveBeenCalledExactlyOnceWith('s1', true, 'm2');
      await changed({ type: 'WALL_ADDED', mapId: 'm1' }); // the players' own event says what they get of it
      await changed({ type: 'PING', mapId: 'm2' });
      await changed({ type: 'TOKEN_MOVED', mapId: 'm2', token: { id: 't' } as Token });
      expect(api.board).toHaveBeenCalledOnce();
      await changed({
        type: 'TOKEN_MOVED',
        mapId: 'm2',
        token: { id: 't' } as Token,
        settled: true,
      });
      expect(api.board).toHaveBeenCalledTimes(2);
    });

    it('is not loaded again under a drag, but after it', async () => {
      const { store, api, changed } = await onHiddenMap();
      store.markLocalDrag('t', false);
      await changed({ type: 'WALL_ADDED', mapId: 'm2' });
      expect(api.board).not.toHaveBeenCalled();

      store.markLocalDrag('t', true);
      await changed({
        type: 'TOKEN_MOVED',
        mapId: 'm2',
        token: { id: 't' } as Token,
        settled: true,
      });
      expect(api.board).toHaveBeenCalledOnce();
    });

    it('is not loaded again once back in the GM view', async () => {
      const { store, api, changed, event } = await onHiddenMap();
      event({ type: 'WALL_ADDED', mapId: 'm2' });
      store.setViewAsPlayers(false);
      await Promise.resolve();
      api.board.mockClear();
      await changed({ type: 'WALL_ADDED', mapId: 'm2' });

      expect(api.board).not.toHaveBeenCalled();
    });

    it('stays when it is hidden from the players meanwhile', async () => {
      let revealed = true;
      const { store, api, connected, playersEvent } = setup(() =>
        of(playersBoard(revealed, 'm1', 'm2')),
      );
      await connected();
      store.selectMap('m2');
      store.setViewAsPlayers(true);
      await Promise.resolve();
      api.board.mockClear();

      revealed = false;
      playersEvent({ type: 'MAP_REMOVED', mapId: 'm2' });
      await vi.advanceTimersByTimeAsync(200);

      expect(api.board).toHaveBeenCalledExactlyOnceWith('s1', true, 'm2');
      expect(store.activeMap()).toMatchObject({ id: 'm2', revealed: false });
    });
  });

  describe('sending while offline', () => {
    it('says a change was not saved when the connection is down', async () => {
      const { store, socket, connected, mapCommands } = setup(() => of(snapshot('m1')));
      await connected();
      mapCommands.addMap('Cellar');
      expect(told()).toEqual([]);

      socket.offline = true;
      mapCommands.addMap('Attic');
      expect(told()).toEqual([expect.stringMatching(/^error: .*not saved/)]);
      expect(store.latestError()?.text).toContain('not saved');
      expect(store.stayingError()).toBeNull(); // an ordinary message, which goes by itself
    });

    it('keeps quiet about the heartbeat', async () => {
      const { socket, connected } = setup(() => of(snapshot('m1')));
      await connected();
      socket.offline = true;
      vi.advanceTimersByTime(60_000);
      expect(told()).toEqual([]);
    });
  });

  describe('states that run out', () => {
    const withOrc = () =>
      of({
        ...snapshot('m1'),
        states: [{ id: 'st', name: 'Stunned', icon: 'stunned', hasDuration: true, mayAct: false }],
        maps: [
          {
            ...snapshot('m1').maps[0],
            tokens: [{ id: 'orc', label: 'Orc 2', type: 'NPC' }],
          },
        ],
      } as unknown as BoardSnapshot);

    it('tells of a state over on the shown map for a while', async () => {
      const { connected, event } = setup(withOrc);
      await connected();
      event({
        type: 'STATES_ENDED',
        mapId: 'm1',
        statesEnded: [{ tokenId: 'orc', stateId: 'st' }],
      });

      expect(told()).toEqual(['info: Stunned is over: Orc 2']);
      vi.advanceTimersByTime(NOTICE_SHOWN_MS);
      expect(told()).toEqual([]);
    });

    it('tells the states over at once in one notice per state, naming all their tokens', async () => {
      const { connected, event } = setup(() =>
        of({
          ...snapshot('m1'),
          states: [
            { id: 'st', name: 'Stunned', icon: 'stunned', hasDuration: true, mayAct: false },
            { id: 'pr', name: 'Prone', icon: 'prone', hasDuration: true, mayAct: true },
          ],
          maps: [
            {
              ...snapshot('m1').maps[0],
              tokens: [
                { id: 'orc', label: 'Orc 2', type: 'NPC' },
                { id: 'orc3', label: 'Orc 3', type: 'NPC' },
              ],
            },
          ],
        } as unknown as BoardSnapshot),
      );
      await connected();
      event({
        type: 'STATES_ENDED',
        mapId: 'm1',
        statesEnded: [
          { tokenId: 'orc', stateId: 'st' },
          { tokenId: 'orc3', stateId: 'st' },
          { tokenId: 'orc', stateId: 'pr' },
        ],
      });

      expect(told()).toEqual(['info: Stunned is over: Orc 2, Orc 3', 'info: Prone is over: Orc 2']);
    });

    it('says nothing of another map', async () => {
      const { connected, event } = setup(withOrc);
      await connected();
      event({
        type: 'STATES_ENDED',
        mapId: 'm2',
        statesEnded: [{ tokenId: 'orc', stateId: 'st' }],
      });
      expect(told()).toEqual([]);
    });
  });

  describe('players joining', () => {
    const pia = { id: 'p-pia', displayName: 'Pia', role: 'PLAYER', presence: 'CONNECTED' } as const;
    const bo = { id: 'p-bo', displayName: 'Bo', role: 'PLAYER', presence: 'DISCONNECTED' } as const;
    const withBo = () => of({ ...snapshot('m1'), participants: [bo] } as BoardSnapshot);

    it('tells the GM about a player joining for the first time, until the notice is done with', async () => {
      const { store, connected, event } = setup(withBo);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: pia });

      expect(store.newPlayers().map((p) => p.displayName)).toEqual(['Pia']);
      expect(store.board()?.participants.map((p) => p.id)).toContain('p-pia');

      store.forgetNewPlayer('p-pia');
      expect(store.newPlayers()).toEqual([]);
    });

    it('says nothing when someone known comes back, even joining again', async () => {
      const { store, connected, event } = setup(withBo);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: bo });
      event({ type: 'PARTICIPANT_CONNECTED', participant: bo });

      expect(store.newPlayers()).toEqual([]);
    });

    it('forgets the players who joined when the tab enters another campaign', async () => {
      const { store, connected, event } = setup(withBo);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: pia });

      store.enter({ ...gm, role: 'PLAYER' }); // the same campaign, as a player
      expect(store.newPlayers().map((p) => p.displayName)).toEqual(['Pia']);
      store.enter({ ...gm, sessionId: 's2', participantId: 'gm-2' });
      expect(store.newPlayers()).toEqual([]);
    });

    it("forgets this browser's rejoin key when the tab leaves the campaign", async () => {
      const { store, connected } = setup(withBo);
      await connected();
      const keys = TestBed.inject(RejoinKeysService);
      keys.remember('CODE1234', {
        rejoinKey: 'key',
        displayName: 'GM',
        role: 'GM',
        sessionId: 's1',
      });

      await store.forgetMe();

      expect(keys.get('CODE1234')).toBeNull();
    });

    it('goes home without ending anything: neither the login nor the key that brings them back', async () => {
      const logout = vi.fn(() => of(void 0));
      const { api, store, connected } = setup(withBo);
      Object.assign(api, { logout });
      await connected();
      const keys = TestBed.inject(RejoinKeysService);
      const key = { rejoinKey: 'key', displayName: 'GM', role: 'GM', sessionId: 's1' } as const;
      keys.remember('CODE1234', key);

      store.goHome();

      expect(store.me()).toBeNull();
      expect(store.board()).toBeNull();
      expect(tabParticipant()).toBeNull();
      expect(logout).not.toHaveBeenCalled();
      expect(keys.get('CODE1234')).toEqual(key);

      store.enter(gm);
      await store.forgetMe();
      expect(logout).toHaveBeenCalledOnce();
      expect(keys.get('CODE1234')).toBeNull();
    });

    it('says so when the server could not forget the viewer', async () => {
      const { api, store, connected } = setup(withBo);
      Object.assign(api, { logout: vi.fn(() => throwError(() => new Error('offline'))) });
      await connected();

      await store.forgetMe();

      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => [n.kind, n.text]),
      ).toEqual([
        [
          'error',
          'This computer may still remember you here. Enter the campaign and choose Forget me again.',
        ],
      ]);
      expect(tabParticipant()).toBeNull();
    });

    it('tells the GM who left the campaign, and whose the characters are now', async () => {
      const { connected, event } = setup(withBo);
      await connected();

      event({ type: 'PARTICIPANT_LEFT', participant: pia });

      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text),
      ).toEqual([`${pia.displayName} left the campaign. Their characters are yours now.`]);
    });

    it('keeps the new key of its own rejoin link, as the one before no longer works', async () => {
      const { api, connected, campaignCommands } = setup(withBo);
      await connected();
      Object.assign(api, {
        rejoinKey: vi.fn(() => of({ rejoinKey: 'fresh', joinCode: 'CODE1234' })),
      });

      const link = await campaignCommands.rejoinLink({
        id: 'gm-1',
        displayName: 'GM',
      } as Participant);

      expect(link).toContain('key=fresh');
      expect(TestBed.inject(RejoinKeysService).get('CODE1234')).toEqual({
        rejoinKey: 'fresh',
        displayName: 'GM',
        role: 'GM',
        sessionId: 's1',
      });
    });

    it('forgets the players who joined when the tab leaves the campaign', async () => {
      const { store, connected, event } = setup(withBo);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: pia });

      store.goHome();
      expect(store.newPlayers()).toEqual([]);
    });

    it('tells only the GM', async () => {
      const player: SessionInfo = { ...gm, participantId: 'p-bo', role: 'PLAYER' };
      const { store, connected, event } = setup(withBo, player);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: pia });

      expect(store.newPlayers()).toEqual([]);
    });
  });

  describe('pings and the GM view', () => {
    const ping = (x: number) => ({ participantId: 'p-bo', x, y: 0, pull: false });

    it('hands on every ping as it comes, also two in a row before anything is drawn', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1', 'm2')));
      await connected();
      const seen: string[] = [];
      store.incomingPing.subscribe(({ mapId, ping }) => seen.push(`${mapId}@${ping.x}`));

      event({ type: 'PING', mapId: 'm1', ping: ping(1) });
      event({ type: 'PING', mapId: 'm2', ping: ping(2) });

      expect(seen).toEqual(['m1@1', 'm2@2']);
    });

    it('hands on the lights that burnt out as they go out, leaving the board as it was', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1', 'm2')));
      await connected();
      const before = store.board();
      const seen: string[][] = [];
      store.lightsOut.subscribe((out) => seen.push(out.map((l) => l.label)));
      const out = (label: string) => ({
        tokenId: `t-${label}`,
        mapId: 'm2',
        label,
        ownerParticipantId: null,
      });

      event({ type: 'LIGHTS_OUT', lightsOut: [out('Vasana'), out('Brom')] });

      expect(seen).toEqual([['Vasana', 'Brom']]);
      expect(store.board()).toBe(before);
    });

    it('hands on every measure as it comes, from the topic of the view shown', async () => {
      const { store, connected, event, playersEvent } = setup(() => of(snapshot('m1', 'm2')));
      await connected();
      const seen: string[] = [];
      store.incomingMeasure.subscribe(({ mapId, measure }) => seen.push(`${mapId}@${measure.toX}`));
      const measure = (toX: number) => ({
        participantId: 'p-bo',
        fromX: 35,
        fromY: 35,
        toX,
        toY: 35,
        ended: false,
        shown: true,
      });

      event({ type: 'MEASURED', mapId: 'm1', measure: measure(105) });
      playersEvent({ type: 'MEASURED', mapId: 'm1', measure: measure(175) }); // the GM's copy came already
      event({ type: 'MEASURED', mapId: 'm2', measure: measure(245) });

      expect(seen).toEqual(['m1@105', 'm2@245']);
    });

    it('hands on every area template as it comes, from the topic of the view shown, without reloading', async () => {
      const { store, connected, event, playersEvent } = setup(() => of(snapshot('m1', 'm2')));
      await connected();
      const seen: string[] = [];
      store.incomingTemplate.subscribe(({ mapId, template }) =>
        seen.push(`${mapId}@${template.size}`),
      );
      const template = (size: number) => ({
        participantId: 'p-bo',
        shape: 'CIRCLE' as const,
        originX: 70,
        originY: 70,
        originSize: null,
        originTokenId: null,
        towardX: 70,
        towardY: 70,
        size,
        ended: true,
        shown: true,
      });

      event({ type: 'TEMPLATE_PLACED', mapId: 'm1', template: template(1) });
      playersEvent({ type: 'TEMPLATE_PLACED', mapId: 'm1', template: template(2) });
      event({ type: 'TEMPLATE_PLACED', mapId: 'm2', template: template(3) });

      expect(seen).toEqual(['m1@1', 'm2@3']);
    });

    it('does not hand an old ping to a page that starts listening later', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();
      event({ type: 'PING', mapId: 'm1', ping: ping(1) });
      const seen: unknown[] = [];
      store.incomingPing.subscribe((p) => seen.push(p));

      expect(seen).toEqual([]);
    });

    it('hands a player every GM view as it comes, also two in a row', async () => {
      const player: SessionInfo = { ...gm, participantId: 'p-bo', role: 'PLAYER' };
      const { store, connected, event } = setup(() => of(snapshot('m1', 'm2')), player);
      await connected();
      const seen: string[] = [];
      store.incomingGmView.subscribe((view) => seen.push(view.mapId));

      event({ type: 'GM_VIEW', gmView: { mapId: 'm1', centerX: 0, centerY: 0, scale: 1 } });
      event({ type: 'GM_VIEW', gmView: { mapId: 'm2', centerX: 5, centerY: 5, scale: 2 } });

      expect(seen).toEqual(['m1', 'm2']);
    });
  });

  describe('undo', () => {
    async function loaded() {
      const made = setup(() => of(snapshot('m1')));
      await made.connected();
      made.socket.sent.length = 0;
      made.socket.bodies.length = 0;
      return made;
    }
    const last = (socket: { sent: string[]; bodies: unknown[] }) => [
      socket.sent.at(-1),
      socket.bodies.at(-1),
    ];

    it('sends the undo id with deletions, for the server to keep what it deletes', async () => {
      const { socket, drawingCommands, objectCommands, tokenCommands, wallCommands } =
        await loaded();
      tokenCommands.removeToken('t1', 'u1');
      expect(last(socket)).toEqual(['map/m1/token/remove', { tokenId: 't1', undoId: 'u1' }]);
      objectCommands.removeObject('o1', 'u2');
      expect(last(socket)).toEqual(['map/m1/object/remove', { objectId: 'o1', undoId: 'u2' }]);
      drawingCommands.eraseStroke('s1', 'u3');
      expect(last(socket)).toEqual(['map/m1/stroke/erase', { strokeId: 's1', undoId: 'u3' }]);
      wallCommands.eraseWallPiece('w1', 1, 2, 'u4');
      expect(last(socket)).toEqual([
        'map/m1/wall/erase-piece',
        { wallId: 'w1', x: 1, y: 2, undoId: 'u4' },
      ]);
      drawingCommands.clearPlayerStrokes('u5');
      expect(last(socket)).toEqual(['map/m1/stroke/clear-players', { undoId: 'u5' }]);
      tokenCommands.removeToken('t2');
      expect(last(socket)).toEqual(['map/m1/token/remove', { tokenId: 't2', undoId: null }]);
    });

    it('asks the server to put back what was deleted under an undo id', async () => {
      const { socket, tableCommands } = await loaded();
      tableCommands.restoreDeleted('u1');
      expect(last(socket)).toEqual(['undo/restore', { undoId: 'u1' }]);
    });

    it('sends the ids made for new drawings and walls, so they can be erased again', async () => {
      const { socket, drawingCommands, wallCommands } = await loaded();
      drawingCommands.addStroke('#000000', 2, [0, 0, 1, 1], 's1');
      expect(socket.bodies.at(-1)).toMatchObject({ id: 's1', points: [0, 0, 1, 1] });
      wallCommands.addWall('WALL', 0, 0, 70, 0, '#000000', 'w1');
      expect(socket.bodies.at(-1)).toMatchObject({ id: 'w1', kind: 'WALL' });
      wallCommands.addWalls('WALL', [{ x1: 0, y1: 0, x2: 1, y2: 1, id: 'w2' }], '#000000');
      expect(socket.bodies.at(-1)).toMatchObject({ segments: [{ id: 'w2' }] });
    });
  });

  describe('loading the board', () => {
    it('tries again while connected when loading failed, with a growing pause', async () => {
      const answers: Observable<BoardSnapshot>[] = [
        throwError(() => new HttpErrorResponse({ status: 502 })),
        throwError(() => new HttpErrorResponse({ status: 0 })),
        of(snapshot('m1')),
      ];
      const { store, api, connected } = setup(() => answers.shift()!);

      await connected();
      expect(store.board()).toBeNull();
      expect(store.stayingError()).toContain('Trying again'); // waits for Dismiss while the board cannot be loaded
      expect(told()).toEqual([]);

      await vi.advanceTimersByTimeAsync(1000);
      expect(api.board).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1999);
      expect(api.board).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.board).toHaveBeenCalledTimes(3);
      expect(store.board()?.maps.map((m) => m.id)).toEqual(['m1']);
      expect(store.stayingError()).toBeNull(); // loaded now
    });

    it('asks for the limits again when one of them refused something, not after other errors', () => {
      const { error, pastALimit } = setup(() => of(snapshot('m1')));
      const refresh = vi.spyOn(TestBed.inject(LimitsService), 'refresh').mockResolvedValue();

      error('Not your token');
      expect(refresh).not.toHaveBeenCalled();
      pastALimit('Too long');
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the error that stays while ordinary errors come and go, until dismissed', async () => {
      const { store, connected, error } = setup(() =>
        throwError(() => new HttpErrorResponse({ status: 403 })),
      );
      await connected();
      expect(store.stayingError()).toBe('Could not load the board.');

      error('That token is not yours to move.');
      expect(told()).toEqual(['error: That token is not yours to move.']);
      vi.advanceTimersByTime(NOTICE_ERROR_MS);
      expect(told()).toEqual([]);
      expect(store.stayingError()).toBe('Could not load the board.');

      store.dismissStayingError();
      expect(store.stayingError()).toBeNull();
    });

    it('tells the viewer no longer in the campaign so until dismissed, even as a load under way ends', async () => {
      const { store, api, connected, refused, error } = setup(() =>
        of(snapshot('m1')).pipe(delay(100)),
      );
      api.me.mockReturnValue(of({ ...gm, sessionId: 'another' }));
      await connected();

      await refused('Not a member of this campaign.');
      expect(store.stayingError()).toBe(
        'You are no longer in this campaign. Reload the page to join again.',
      );
      await vi.advanceTimersByTimeAsync(100); // the load asked for on connecting ends
      error('Rejected.');
      expect(store.stayingError()).toContain('no longer in this campaign');
    });

    it('tells the viewer that the campaign was deleted, rather than to join it again', async () => {
      const { store, api, connected, refused } = setup(() => of(snapshot('m1')));
      api.me.mockReturnValue(throwError(() => new Error('not logged in')));
      await connected();

      await refused(CAMPAIGN_DELETED_REASON);

      expect(store.stayingError()).toBe(
        'This campaign has been deleted. If the Game Master restores it, reload this page to come back.',
      );
    });

    it('tells a tab whose viewer left the campaign from their home page', async () => {
      const { store, api, connected, refused } = setup(() => of(snapshot('m1')));
      api.me.mockReturnValue(throwError(() => new Error('not logged in')));
      await connected();

      await refused(LEFT_REASON);

      expect(store.stayingError()).toBe('You have left this campaign.');
    });

    it('tells a refusal as an ordinary error while the viewer is still in the campaign', async () => {
      const { store, connected, refused } = setup(() => of(snapshot('m1')));
      await connected();

      await refused('The board is busy.');

      expect(told()).toEqual(['error: The board is busy.']);
      expect(store.stayingError()).toBeNull();
    });

    it('only tells of a roll that was not made, and loads the board again after any other refusal', async () => {
      const { store, api, connected, error, rollRefused } = setup(() => of(snapshot('m1')));
      await connected();
      const loads = api.board.mock.calls.length;

      rollRefused('Too many rolls at once, so this one was not made. Wait a second.', 'r1');
      await vi.advanceTimersByTimeAsync(1000);
      expect(told()).toEqual([
        'error: Too many rolls at once, so this one was not made. Wait a second.',
      ]);
      expect(store.refusedRolls()).toEqual(['r1']);
      expect(api.board.mock.calls.length).toBe(loads);

      rollRefused('Nothing to roll'); // sent without an id: nothing waits for it
      expect(store.refusedRolls()).toEqual(['r1']);

      error('Too many changes, wait a moment');
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.refusedRolls()).toEqual(['r1']);
      expect(api.board.mock.calls.length).toBe(loads + 1);
    });

    it('loads once more after the load under way, not once per error, when errors come in a burst', async () => {
      const { store, api, connected, error } = setup(() => of(snapshot('m1')).pipe(delay(100)));
      await connected();
      await vi.advanceTimersByTimeAsync(100);
      expect(api.board).toHaveBeenCalledTimes(1);

      for (let i = 0; i < 10; i++) {
        error('That token is not yours to move.');
      }
      await vi.advanceTimersByTimeAsync(1000);
      expect(api.board).toHaveBeenCalledTimes(3); // one at the first error, one more for the other nine
      expect(told()).toEqual(['error: That token is not yours to move.']); // once, not ten times
      expect(store.stayingError()).toBeNull();
      expect(store.board()?.maps.map((m) => m.id)).toEqual(['m1']);

      // Once the board is loaded, the next error loads it again.
      error('Rejected again.');
      await vi.advanceTimersByTimeAsync(1000);
      expect(api.board).toHaveBeenCalledTimes(4);
    });

    it('lets errors during a load make just one more load after it', async () => {
      const { api, connected, error } = setup(() => of(snapshot('m1')).pipe(delay(100)));
      await connected();
      error('Rejected.');
      error('Rejected.');
      expect(api.board).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1000);
      expect(api.board).toHaveBeenCalledTimes(2);
    });

    it('does not try again when refused', async () => {
      const { api, connected } = setup(() =>
        throwError(() => new HttpErrorResponse({ status: 403 })),
      );

      await connected();
      await vi.advanceTimersByTimeAsync(60_000);

      expect(api.board).toHaveBeenCalledTimes(1);
    });
  });

  describe('typing in a note', () => {
    async function withNotes() {
      const made = setup(() => of(snapshot('m1', 'm2')));
      await made.connected();
      made.noteCommands.addNote({ id: 'n1', title: '', x: 0, y: 0 });
      made.noteCommands.addNote({ id: 'n2', title: '', x: 0, y: 0 });
      made.socket.sent.length = 0;
      made.socket.bodies.length = 0;
      const edit = (noteId: string, title: string) =>
        made.noteCommands.updateNote({
          noteId,
          title,
          playerText: '',
          gmText: '',
          revealed: false,
        });
      const titleOf = (noteId: string) =>
        made.store.board()?.maps[0].notes.find((n) => n.id === noteId)?.title;
      /** The note commands sent, as where they went and the note and title an update carried; the heartbeat left out. */
      const sent = () =>
        made.socket.sent
          .map((path, i) => {
            const body = made.socket.bodies[i] as { noteId?: string; title?: string };
            return body?.title === undefined ? path : `${path} ${body.noteId} ${body.title}`;
          })
          .filter((path) => path !== 'ping');
      return { ...made, edit, titleOf, sent };
    }

    it('shows every change at once, and sends the first at once and the rest at most every 400 ms, ending with the last', async () => {
      const { edit, titleOf, sent } = await withNotes();
      edit('n1', 'A');
      expect(sent()).toEqual(['map/m1/note/update n1 A']);
      for (const title of ['Al', 'Alt', 'Alta']) {
        await vi.advanceTimersByTimeAsync(100);
        edit('n1', title);
        expect(titleOf('n1')).toBe(title);
      }
      await vi.advanceTimersByTimeAsync(99);
      expect(sent()).toEqual(['map/m1/note/update n1 A']);

      await vi.advanceTimersByTimeAsync(1);
      expect(sent()).toEqual(['map/m1/note/update n1 A', 'map/m1/note/update n1 Alta']);

      await vi.advanceTimersByTimeAsync(100);
      edit('n1', 'Altar');
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toEqual([
        'map/m1/note/update n1 A',
        'map/m1/note/update n1 Alta',
        'map/m1/note/update n1 Altar',
      ]);
    });

    it('keeps a pause per note, and sends a change to the map it was made on after another is shown', async () => {
      const { store, edit, sent } = await withNotes();
      edit('n1', 'A');
      edit('n2', 'B');
      edit('n1', 'Al');
      expect(sent()).toEqual(['map/m1/note/update n1 A', 'map/m1/note/update n2 B']);

      store.selectMap('m2');
      await vi.advanceTimersByTimeAsync(400);
      expect(sent()).toEqual([
        'map/m1/note/update n1 A',
        'map/m1/note/update n2 B',
        'map/m1/note/update n1 Al',
      ]);
    });

    it('sends the change waiting at once when asked, before the note is deleted, and before leaving', async () => {
      const { store, edit, sent, noteCommands } = await withNotes();
      edit('n1', 'A');
      edit('n1', 'Al');
      edit('n2', 'B');
      edit('n2', 'Br');
      noteCommands.flushNoteUpdate('n1');
      expect(sent().slice(2)).toEqual(['map/m1/note/update n1 Al']); // n2 keeps waiting

      edit('n1', 'Alt'); // the pause ended with the flush: goes at once
      edit('n1', 'Alta');
      noteCommands.removeNote('n1', 'u1');
      expect(sent().slice(3)).toEqual([
        'map/m1/note/update n1 Alt',
        'map/m1/note/update n1 Alta',
        'map/m1/note/remove',
      ]);

      store.goHome();
      expect(sent().slice(6)).toEqual(['map/m1/note/update n2 Br']);
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toHaveLength(7);
    });

    it('keeps the text typed here when an older one comes back from the server', async () => {
      const { edit, titleOf, event } = await withNotes();
      const updated = (title: string) =>
        event({
          type: 'NOTE_UPDATED',
          mapId: 'm1',
          note: {
            id: 'n1',
            title,
            playerText: '',
            gmText: '',
            x: 0,
            y: 0,
            revealed: false,
          } as Note,
        });
      edit('n1', 'A');
      edit('n1', 'Al');
      updated('A'); // the echo of the first send
      expect(titleOf('n1')).toBe('Al');

      await vi.advanceTimersByTimeAsync(400);
      updated('Al');
      expect(titleOf('n1')).toBe('Al');
      updated('Altar'); // another GM's change, with nothing of ours waiting
      expect(titleOf('n1')).toBe('Altar');
    });
  });

  describe('a new map', () => {
    it('is shown to the GM who added it', async () => {
      const { store, connected, event, mapCommands } = setup(() => of(snapshot('m1')));
      await connected();

      mapCommands.addMap('Cellar');
      event({ type: 'MAP_ADDED', mapId: 'm2', map: map('m2') });

      expect(store.activeMapId()).toBe('m2');
    });

    it('added by another GM appears as a tab, without taking this GM away from their map', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();

      event({ type: 'MAP_ADDED', mapId: 'm2', map: map('m2') });

      expect(store.board()?.maps.map((m) => m.id)).toEqual(['m1', 'm2']);
      expect(store.activeMapId()).toBe('m1');
    });

    it('imported by a GM comes with a snapshot, as all that is on it does', async () => {
      const boards = [snapshot('m1'), snapshot('m1', 'm2')];
      const { store, connected, event } = setup(() =>
        of(boards.length > 1 ? boards.shift()! : boards[0]),
      );
      await connected();

      event({ type: 'MAP_IMPORTED', mapId: 'm2', map: map('m2') });
      await vi.advanceTimersByTimeAsync(0);

      expect(store.board()?.maps.map((m) => m.id)).toEqual(['m1', 'm2']);
      expect(store.activeMapId()).toBe('m1');
    });

    it('is opened once it is known, or at once if it is', async () => {
      const boards = [snapshot('m1'), snapshot('m1', 'm2')];
      const { store, connected } = setup(() => of(boards.length > 1 ? boards.shift()! : boards[0]));
      await connected();

      store.openMap('m2');
      expect(store.activeMapId()).toBe('m1');
      await vi.advanceTimersByTimeAsync(0);
      expect(store.activeMapId()).toBe('m2');

      store.openMap('m1');
      expect(store.activeMapId()).toBe('m1');
    });

    it('is not followed for an ask that came to nothing long ago', async () => {
      const { store, connected, event, mapCommands } = setup(() => of(snapshot('m1')));
      await connected();

      mapCommands.addMap('Refused');
      await vi.advanceTimersByTimeAsync(11_000);
      event({ type: 'MAP_ADDED', mapId: 'm2', map: map('m2') });

      expect(store.activeMapId()).toBe('m1');
    });
  });

  describe('dragging', () => {
    /** A map with a token, an object and a note on it, all at the top left corner. */
    const withPieces = () => {
      const board = snapshot('m1');
      const at = { x: 0, y: 0, rotation: 0 };
      board.maps[0] = {
        ...board.maps[0],
        tokens: [{ id: 't1', ...at } as Token],
        objects: [{ id: 'o1', ...at } as MapObject],
        notes: [{ id: 'n1', x: 0, y: 0 } as Note],
      };
      return of(board);
    };
    const moves = (socket: { sent: string[] }, destination: string) =>
      socket.sent.filter((sent) => sent === destination).length;

    it("keeps a dragged token's steps out of the board, relaying them, and puts in where it was dropped", async () => {
      const { store, socket, connected, tokenCommands } = setup(withPieces);
      await connected();
      const before = store.board();

      tokenCommands.moveToken('t1', 10, 20, 0, false);
      tokenCommands.moveToken('t1', 30, 40, 90, false);
      expect(store.board()).toBe(before);
      expect(moves(socket, 'map/m1/token/move')).toBe(2);

      tokenCommands.moveToken('t1', 50, 60, 90, true);
      expect(store.activeMap()?.tokens[0]).toMatchObject({ x: 50, y: 60, rotation: 90 });
      expect(socket.bodies.at(-1)).toEqual({
        tokenId: 't1',
        x: 50,
        y: 60,
        rotation: 90,
        done: true,
      });
    });

    it("keeps a dragged object's steps out of the board, and puts in where it was dropped", async () => {
      const { store, socket, connected, objectCommands } = setup(withPieces);
      await connected();
      const before = store.board();

      objectCommands.moveObject('o1', 10, 20, 45, false);
      expect(store.board()).toBe(before);
      expect(moves(socket, 'map/m1/object/move')).toBe(1);

      objectCommands.moveObject('o1', 30, 40, 45, true);
      expect(store.activeMap()?.objects[0]).toMatchObject({ x: 30, y: 40, rotation: 45 });
    });

    it("keeps a dragged note's steps out of the board, and puts in where it was dropped", async () => {
      const { store, socket, connected, noteCommands } = setup(withPieces);
      await connected();
      const before = store.board();

      noteCommands.moveNote('n1', 10, 20, false);
      expect(store.board()).toBe(before);
      expect(moves(socket, 'map/m1/note/move')).toBe(1);

      noteCommands.moveNote('n1', 30, 40, true);
      expect(store.activeMap()?.notes[0]).toMatchObject({ x: 30, y: 40 });
    });

    it('leaves the board alone when the steps of its own drag come back, until the drop is settled', async () => {
      const { store, connected, event, tokenCommands } = setup(withPieces);
      await connected();
      const before = store.board();

      tokenCommands.moveToken('t1', 10, 20, 0, false);
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 10, y: 20 } as Token,
        settled: false,
      });
      expect(store.board()).toBe(before);

      tokenCommands.moveToken('t1', 30, 40, 0, true);
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 30, y: 40 } as Token,
        settled: true,
      });
      expect(store.activeMap()?.tokens[0]).toMatchObject({ x: 30, y: 40 });
    });

    it('passes on where a token landed once for each last drop, with the stairs it took', async () => {
      const { store, connected, event, tokenCommands } = setup(withPieces);
      await connected();
      const landed: [number, string | undefined][] = [];
      store.settledMoves.subscribe(({ mapId, token, stairs }) => {
        expect(mapId).toBe('m1');
        // the board has it there already
        expect(store.activeMap()?.tokens[0].x).toBe(token.x);
        landed.push([token.x, stairs?.way]);
      });
      const told = (x: number, fields = {}) =>
        event({
          type: 'TOKEN_MOVED',
          mapId: 'm1',
          token: { id: 't1', x, y: 40 } as Token,
          settled: true,
          ...fields,
        });

      tokenCommands.moveToken('t1', 30, 40, 0, true);
      tokenCommands.moveToken('t1', 50, 40, 0, true);
      told(30);
      expect(landed).toEqual([]); // an earlier drop, with a later one on its way
      told(50);
      told(60, { settled: false });
      told(700, { stairs: { way: 'UP', byParticipantId: 'p1' } });

      expect(landed).toEqual([
        [50, undefined],
        [700, 'UP'],
      ]);
    });

    it('passes on stairs that came without their tags, and no other object', async () => {
      const { store, connected, event } = setup(withPieces);
      await connected();
      const untagged = vi.fn();
      store.untaggedStairs.subscribe(untagged);
      const added = (id: string, takenTags?: string[]) =>
        event({
          type: 'OBJECT_ADDED',
          mapId: 'm1',
          object: { id, name: 'Stairs down A' } as MapObject,
          settled: true,
          ...(takenTags ? { takenTags } : {}),
        });

      added('o7');
      added('o8', ['A']);

      expect(untagged).toHaveBeenCalledExactlyOnceWith({ name: 'Stairs down A', tags: ['A'] });
    });

    it('sends the stairs taken and those made', async () => {
      const { socket, connected, tokenCommands, objectCommands } = setup(withPieces);
      await connected();

      tokenCommands.takeStairs('t1', 'o1', 'UP', 'u1');
      objectCommands.makeStairs({ objectId: 'o1' }, { objectId: 'n', x: 35, y: 35 }, 'A', 'u2');

      expect(moves(socket, 'map/m1/stairs/take')).toBe(1);
      expect(moves(socket, 'map/m1/stairs/make')).toBe(1);
    });

    it('tells a player whose token a wall stopped sooner than where they let it go, on a map whose walls stop them', async () => {
      const player: SessionInfo = { ...gm, participantId: 'p-bo', role: 'PLAYER' };
      const walled = () => {
        const board = snapshot('m1');
        board.maps[0] = {
          ...board.maps[0],
          tokens: [{ id: 't1', x: 105, y: 105, rotation: 0 } as Token],
          wallsStopTokens: true,
        };
        return of(board);
      };
      const { connected, event, tokenCommands } = setup(walled, player);
      await connected();
      const notices = TestBed.inject(NoticeService);
      const dropped = (sentX: number, putX: number) => {
        tokenCommands.moveToken('t1', sentX, 105, 0, true);
        event({
          type: 'TOKEN_MOVED',
          mapId: 'm1',
          token: { id: 't1', x: putX, y: 105 } as Token,
          settled: true,
        });
      };

      dropped(175, 175); // the drag showed the stop already
      expect(notices.notices()).toEqual([]);

      dropped(385, 175); // a wall the player did not know of
      expect(notices.notices().map((n) => n.text)).toEqual(['Stopped at a wall on the way.']);

      // Others' moves say nothing.
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 0, y: 0 } as Token,
        settled: true,
      });
      expect(notices.notices()).toHaveLength(1);
    });

    it('tells the GM too when a drag they had walls stop ended sooner than shown', async () => {
      const { connected, event, tokenCommands } = setup(withPieces);
      await connected();
      const token = { id: 't1', x: 175, y: 105 } as Token;

      tokenCommands.moveToken('t1', 385, 105, 0, true, 'm1', [], { wallsStop: true });
      event({ type: 'TOKEN_MOVED', mapId: 'm1', token, settled: true });

      expect(
        TestBed.inject(NoticeService)
          .notices()
          .map((n) => n.text),
      ).toEqual(['Stopped at a wall on the way.']);
    });

    it('tells nothing of where the server put a token where walls stop no token', async () => {
      const { connected, event, tokenCommands } = setup(withPieces);
      await connected();

      tokenCommands.moveToken('t1', 385, 105, 0, true);
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 175, y: 105 } as Token,
        settled: true,
      });

      expect(TestBed.inject(NoticeService).notices()).toEqual([]);
    });

    it('keeps a later turn made here when the echo of an earlier drop comes back after it', async () => {
      const { store, connected, event, objectCommands } = setup(withPieces);
      await connected();

      objectCommands.moveObject('o1', 30, 40, 98, true); // dropped after a free turn
      objectCommands.moveObject('o1', 30, 40, 105, true); // E: on to the next 15 degrees
      const echo = (rotation: number) =>
        event({
          type: 'OBJECT_MOVED',
          mapId: 'm1',
          object: { id: 'o1', x: 30, y: 40, rotation } as MapObject,
          settled: true,
        });

      echo(98); // the drop comes back, the turn is still on its way
      expect(store.activeMap()?.objects[0].rotation).toBe(105);
      echo(105);
      expect(store.activeMap()?.objects[0].rotation).toBe(105);

      // The move is over: what comes next (another GM's turn, say) goes in.
      echo(120);
      expect(store.activeMap()?.objects[0].rotation).toBe(120);
    });

    it('remembers where a token others drag started, until its drop or a long quiet', async () => {
      const { store, connected, event } = setup(withPieces);
      await connected();
      const step = (x: number, settled: boolean) =>
        event({ type: 'TOKEN_MOVED', mapId: 'm1', token: { id: 't1', x, y: 0 } as Token, settled });

      step(70, false);
      step(140, false);
      expect(store.othersDrags()).toEqual(new Map([['t1', { x: 0, y: 0, waypoints: [] }]]));

      step(210, true);
      expect(store.othersDrags().size).toBe(0);

      // A drag whose drop never comes goes after a while without a step.
      step(280, false);
      expect(store.othersDrags().get('t1')).toEqual({ x: 210, y: 0, waypoints: [] });
      vi.advanceTimersByTime(OTHERS_DRAG_MS - 1);
      step(350, false);
      vi.advanceTimersByTime(OTHERS_DRAG_MS - 1);
      expect(store.othersDrags().get('t1')).toEqual({ x: 210, y: 0, waypoints: [] });
      vi.advanceTimersByTime(1);
      expect(store.othersDrags().size).toBe(0);
    });

    it('keeps the waypoints of the drag others make as each step says them', async () => {
      const { store, connected, event } = setup(withPieces);
      await connected();
      const step = (x: number, waypoints?: { x: number; y: number }[] | null) =>
        event({
          type: 'TOKEN_MOVED',
          mapId: 'm1',
          token: { id: 't1', x, y: 0 } as Token,
          settled: false,
          waypoints,
        });

      step(70, [{ x: 70, y: 70 }]);
      expect(store.othersDrags().get('t1')).toEqual({ x: 0, y: 0, waypoints: [{ x: 70, y: 70 }] });
      const kept = store.othersDrags();
      step(140, [{ x: 70, y: 70 }]);
      expect(store.othersDrags()).toBe(kept); // the same way: nothing to draw anew

      step(210, [
        { x: 70, y: 70 },
        { x: 140, y: 70 },
      ]);
      expect(store.othersDrags().get('t1')?.waypoints).toEqual([
        { x: 70, y: 70 },
        { x: 140, y: 70 },
      ]);
      step(280, null);
      expect(store.othersDrags().get('t1')).toEqual({ x: 0, y: 0, waypoints: [] });
    });

    it("does not take its own drag for another's, nor a token it does not know", async () => {
      const { store, connected, event, tokenCommands } = setup(withPieces);
      await connected();

      tokenCommands.moveToken('t1', 10, 20, 0, false);
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 10, y: 20 } as Token,
        settled: false,
      });
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 'tX', x: 10, y: 20 } as Token,
        settled: false,
      });

      expect(store.othersDrags().size).toBe(0);
    });

    it("forgets the others' drags with the campaign", async () => {
      const { store, connected, event } = setup(withPieces);
      await connected();
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 70, y: 0 } as Token,
        settled: false,
      });

      store.goHome();

      expect(store.othersDrags().size).toBe(0);
    });

    it('keeps the campaign while tokens move, and has a new one when the campaign changes', async () => {
      const { store, connected, event } = setup(withPieces);
      await connected();
      const campaign = store.campaign();
      expect(campaign?.sessionId).toBe('s1');

      // Someone else drags a token: the map changes with every step, the campaign does not.
      event({
        type: 'TOKEN_MOVED',
        mapId: 'm1',
        token: { id: 't1', x: 5, y: 5 } as Token,
        settled: false,
      });
      expect(store.activeMap()?.tokens[0].x).toBe(5);
      expect(store.campaign()).toBe(campaign);

      event({ type: 'SETTINGS_CHANGED', settings: { playersDraw: true } as SessionSettings });
      expect(store.campaign()).not.toBe(campaign);
      expect(store.campaign()?.settings.playersDraw).toBe(true);
    });
  });

  describe('at the table', () => {
    const cara = {
      id: 'p-cara',
      displayName: 'Cara',
      role: 'PLAYER',
      presence: 'CONNECTED',
    } as const;
    const dan = { id: 'p-dan', displayName: 'Dan', role: 'PLAYER', presence: 'CONNECTED' } as const;
    const withPlayers = () => of({ ...snapshot('m1'), participants: [cara, dan] } as BoardSnapshot);
    const hidden = (value: boolean) =>
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    afterEach(() => {
      delete (document as { hidden?: boolean }).hidden;
    });

    it('tells the server with each heartbeat whether the board is hidden, and at once when that changes', async () => {
      const { socket, connected } = setup(withPlayers);
      hidden(false);
      await connected();
      expect(socket.bodies.at(-1)).toEqual({ hidden: false });

      hidden(true);
      document.dispatchEvent(new Event('visibilitychange'));
      expect(socket.sent.at(-1)).toBe('ping');
      expect(socket.bodies.at(-1)).toEqual({ hidden: true });

      const sent = socket.sent.length;
      vi.advanceTimersByTime(5_000); // the heartbeat
      expect(socket.sent.length).toBe(sent + 1);
      expect(socket.bodies.at(-1)).toEqual({ hidden: true });
    });

    it("keeps its pace by a worker's timer, which the browser does not slow down in a hidden tab", async () => {
      const workers: { onmessage: (() => void) | null; ended: boolean }[] = [];
      vi.stubGlobal(
        'Worker',
        class {
          onmessage: (() => void) | null = null;
          onerror: (() => void) | null = null;
          ended = false;
          constructor() {
            workers.push(this);
          }
          readonly postMessage = vi.fn();
          terminate(): void {
            this.ended = true;
          }
        },
      );
      try {
        const { store, socket, connected } = setup(withPlayers);
        await connected();
        const sent = socket.sent.length;
        workers.at(-1)!.onmessage!();
        expect(socket.sent.slice(sent)).toEqual(['ping']);

        store.goHome();
        expect(workers.every((worker) => worker.ended)).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('uses the login once an hour, which would end when nothing but the connection is used', async () => {
      const { store, api, connected } = setup(withPlayers);
      await connected();
      api.me.mockClear();
      await vi.advanceTimersByTimeAsync(59 * 60_000);
      expect(api.me).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(api.me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60 * 60_000);
      expect(api.me).toHaveBeenCalledTimes(2);
      expect(store.stayingError()).toBeNull();

      store.goHome();
      await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
      expect(api.me).toHaveBeenCalledTimes(2);
    });

    it("uses the login at once when the computer's clock was set back, and then once an hour again", async () => {
      const { api, connected } = setup(withPlayers);
      await connected();
      api.me.mockClear();
      vi.setSystemTime(Date.now() - 24 * 60 * 60_000);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(api.me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(58 * 60_000);
      expect(api.me).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2 * 60_000);
      expect(api.me).toHaveBeenCalledTimes(2);
    });

    it('ends the board when the login is gone, but not when the server cannot say', async () => {
      const { store, api, socket, connected } = setup(withPlayers);
      const disconnect = vi.spyOn(socket, 'disconnect');
      await connected();
      api.me.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 503 })));
      await vi.advanceTimersByTimeAsync(61 * 60_000);
      expect(store.stayingError()).toBeNull();
      expect(disconnect).not.toHaveBeenCalled();

      // It asks again within minutes
      api.me.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
      await vi.advanceTimersByTimeAsync(6 * 60_000);
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(store.stayingError()).toContain('no longer in this campaign');
      const sent = socket.sent.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(socket.sent.length).toBe(sent);
    });

    it("ends the board when the browser's login is another's", async () => {
      const { store, api, connected } = setup(withPlayers);
      await connected();
      api.me.mockReturnValue(of({ ...gm, participantId: 'somebody-else' }));
      await vi.advanceTimersByTimeAsync(61 * 60_000);
      expect(store.stayingError()).toContain('no longer in this campaign');
    });

    it('asks whether the login still is there when the board is shown again after a while', async () => {
      const { store, api, connected } = setup(withPlayers);
      await connected();
      api.me.mockClear();
      const show = async (shown: boolean) => {
        hidden(!shown);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(0);
      };
      await show(false);
      await show(true);
      expect(api.me).not.toHaveBeenCalled(); // entered a moment ago

      await show(false);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.me).not.toHaveBeenCalled();
      api.me.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 401 })));
      await show(true);
      expect(api.me).toHaveBeenCalledTimes(1);
      expect(store.stayingError()).toContain('no longer in this campaign');
    });

    it('leaves the board entered anew alone when the login of the one before was gone', async () => {
      const { store, api, connected } = setup(withPlayers);
      await connected();
      const answer = new Subject<SessionInfo>();
      api.me.mockReturnValue(answer);
      await vi.advanceTimersByTimeAsync(61 * 60_000);
      store.enter(gm); // the same campaign, on a new connection
      answer.error(new HttpErrorResponse({ status: 401 }));
      await vi.advanceTimersByTimeAsync(0);
      expect(store.stayingError()).toBeNull();
    });

    it('says nothing of the board shown or hidden once the campaign is left', async () => {
      const { store, socket, connected } = setup(withPlayers);
      await connected();
      store.goHome();
      const sent = socket.sent.length;
      document.dispatchEvent(new Event('visibilitychange'));
      expect(socket.sent.length).toBe(sent);
    });

    it('passes the safety cards on: those open when loaded, each played and each got, once for a GM', async () => {
      const card = { id: 'c1', kind: 'PAUSE' } as const;
      const { store, connected, event, playersEvent } = setup(() =>
        of({ ...snapshot('m1'), safetyCards: [card] } as BoardSnapshot),
      );
      const changes: unknown[] = [];
      store.safetyCardChanges.subscribe((change) => changes.push(change));
      await connected();
      expect(changes).toEqual([{ type: 'loaded', cards: [card] }]);
      expect(store.openSafetyCards()).toEqual([card]);

      // The GM gets each card on both topics; the players' copy is not theirs while they see as the GM.
      event({ type: 'SAFETY_CARD', safetyCard: card });
      playersEvent({ type: 'SAFETY_CARD', safetyCard: card });
      event({ type: 'SAFETY_CARD_DONE', safetyCard: card });
      playersEvent({ type: 'SAFETY_CARD_DONE', safetyCard: card });
      expect(changes.slice(1)).toEqual([
        { type: 'played', card },
        { type: 'got', card },
      ]);
      expect(store.openSafetyCards()).toEqual([]);

      const skip = { id: 'c2', kind: 'SKIP' } as const;
      event({ type: 'SAFETY_CARD', safetyCard: skip });
      event({ type: 'SAFETY_CARD', safetyCard: card });
      event({ type: 'SAFETY_CARD', safetyCard: skip }); // played again: once, last
      expect(store.openSafetyCards()).toEqual([card, skip]);

      store.goHome();
      expect(changes.at(-1)).toEqual({ type: 'reset' });
      expect(store.openSafetyCards()).toEqual([]);
    });

    it('tells the GM of the first hand raised only, and never of their own', async () => {
      const { connected, event } = setup(withPlayers);
      await connected();
      event({ type: 'SIGNALS_CHANGED', signals: { away: [], hands: ['p-cara'] } });
      expect(told()).toEqual(['info: Cara raised a hand.']);

      event({ type: 'SIGNALS_CHANGED', signals: { away: [], hands: ['p-cara', 'p-dan'] } });
      expect(told()).toEqual(['info: Cara raised a hand.']);

      event({ type: 'SIGNALS_CHANGED', signals: { away: [], hands: [] } });
      event({ type: 'SIGNALS_CHANGED', signals: { away: [], hands: ['gm-1'] } });
      expect(told()).toEqual(['info: Cara raised a hand.']);
    });

    it('tells a player of no hand', async () => {
      const { store, connected, event } = setup(withPlayers, {
        ...gm,
        role: 'PLAYER',
        participantId: 'p-dan',
      });
      await connected();
      event({ type: 'SIGNALS_CHANGED', signals: { away: ['p-dan'], hands: ['p-cara'] } });
      expect(told()).toEqual([]);
      expect(store.board()?.signals).toEqual({ away: ['p-dan'], hands: ['p-cara'] });
    });
  });
});

describe('boardIsCurrent', () => {
  afterEach(() => localStorage.clear());

  it('is not while the board is loaded again, as what others change waits for that', async () => {
    const again = new Subject<BoardSnapshot>();
    const loads: Observable<BoardSnapshot>[] = [of(campaignSnapshot()), again];
    const { store, refuse, event, shownMap } = await boardSession({
      api: { board: () => loads.shift()! },
    });
    const [chest] = shownMap().objects;
    expect(store.boardIsCurrent()).toBe(true);

    refuse('No such thing'); // loads the board again
    event({ type: 'OBJECT_UPDATED', mapId: 'm1', object: { ...chest, name: 'Trap' } });
    expect(shownMap().objects[0].name).toBe(chest.name);
    expect(store.maySaveTexts()).toBe(true);
    expect(store.boardIsCurrent()).toBe(false);

    again.next(campaignSnapshot());
    again.complete();
    await new Promise((resolve) => setTimeout(resolve));
    expect(shownMap().objects[0].name).toBe('Trap');
    expect(store.boardIsCurrent()).toBe(true);
    store.goHome();
  });

  it('is for a player too, but not for a GM in Player view', async () => {
    const player = await boardSession({ me: PLAYER });
    expect(player.store.boardIsCurrent()).toBe(true);
    player.lose();
    expect(player.store.boardIsCurrent()).toBe(false);
    player.store.goHome();

    TestBed.resetTestingModule();
    const { store } = await boardSession();
    store.setViewAsPlayers(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(store.boardIsCurrent()).toBe(false);
    store.goHome();
  });
});
