import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { BoardSocketService, ConnectionState, SocketHandlers } from './board-socket.service';
import { BoardStore } from './board.store';
import { BoardEvent, BoardSnapshot, MapInfo, SessionInfo } from './models';
import { setTabParticipant } from './tab-login';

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
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    /** Set to drop what is sent, as the real socket does while offline. */
    offline: false,
    send(destination: string, body?: unknown) {
      if (this.offline) {
        return false;
      }
      this.sent.push(destination);
      this.bodies.push(body);
      return true;
    },
  };
  const api = { board: vi.fn(board) };
  TestBed.configureTestingModule({
    providers: [
      { provide: BoardSocketService, useValue: socket },
      { provide: ApiService, useValue: api },
    ],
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
  return { store, api, socket, connected, event };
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
      const { store, socket, connected } = setup(() => of(snapshot('m1', 'm2')));
      await connected();
      expect(store.activeMap()?.id).toBe('m1');

      store.addToken({ label: 'Orc' } as never, 'm2');
      store.addObject({ name: 'Chair' } as never, 'm2');
      store.updateToken({ tokenId: 't', label: 'Orc', color: '#000', imageId: null }, 'm2');
      store.addToken({ label: 'Rat' } as never);
      expect(socket.sent).toEqual([
        'ping',
        'map/m2/token/add',
        'map/m2/object/add',
        'map/m2/token/update',
        'map/m1/token/add',
      ]);
    });
  });

  describe('sending while offline', () => {
    it('says a change was not saved when the connection is down', async () => {
      const { store, socket, connected } = setup(() => of(snapshot('m1')));
      await connected();
      store.addMap('Cellar');
      expect(store.lastError()).toBeNull();

      socket.offline = true;
      store.addMap('Attic');
      expect(store.lastError()).toContain('not saved');
    });

    it('keeps quiet about the heartbeat', async () => {
      const { store, socket, connected } = setup(() => of(snapshot('m1')));
      await connected();
      socket.offline = true;
      vi.advanceTimersByTime(60_000);
      expect(store.lastError()).toBeNull();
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

    it('forgets the players who joined when the tab leaves the campaign', async () => {
      const { store, connected, event } = setup(withBo);
      await connected();
      event({ type: 'PARTICIPANT_JOINED', participant: pia });

      await store.leave();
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
      const { store, socket } = await loaded();
      store.removeToken('t1', 'u1');
      expect(last(socket)).toEqual(['map/m1/token/remove', { tokenId: 't1', undoId: 'u1' }]);
      store.removeObject('o1', 'u2');
      expect(last(socket)).toEqual(['map/m1/object/remove', { objectId: 'o1', undoId: 'u2' }]);
      store.eraseStroke('s1', 'u3');
      expect(last(socket)).toEqual(['map/m1/stroke/erase', { strokeId: 's1', undoId: 'u3' }]);
      store.eraseWallPiece('w1', 1, 2, 'u4');
      expect(last(socket)).toEqual([
        'map/m1/wall/erase-piece',
        { wallId: 'w1', x: 1, y: 2, undoId: 'u4' },
      ]);
      store.clearPlayerStrokes('u5');
      expect(last(socket)).toEqual(['map/m1/stroke/clear-players', { undoId: 'u5' }]);
      store.removeToken('t2');
      expect(last(socket)).toEqual(['map/m1/token/remove', { tokenId: 't2', undoId: null }]);
    });

    it('asks the server to put back what was deleted under an undo id', async () => {
      const { store, socket } = await loaded();
      store.restoreDeleted('u1');
      expect(last(socket)).toEqual(['undo/restore', { undoId: 'u1' }]);
    });

    it('sends the ids made for new drawings and walls, so they can be erased again', async () => {
      const { store, socket } = await loaded();
      store.addStroke('#000000', 2, [0, 0, 1, 1], 's1');
      expect(socket.bodies.at(-1)).toMatchObject({ id: 's1', points: [0, 0, 1, 1] });
      store.addWall('WALL', 0, 0, 70, 0, '#000000', 'w1');
      expect(socket.bodies.at(-1)).toMatchObject({ id: 'w1', kind: 'WALL' });
      store.addWalls('WALL', [{ x1: 0, y1: 0, x2: 1, y2: 1, id: 'w2' }], '#000000');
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
      expect(store.lastError()).toContain('Trying again');

      await vi.advanceTimersByTimeAsync(1000);
      expect(api.board).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1999);
      expect(api.board).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(api.board).toHaveBeenCalledTimes(3);
      expect(store.board()?.maps.map((m) => m.id)).toEqual(['m1']);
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

  describe('a new map', () => {
    it('is shown to the GM who added it', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();

      store.addMap('Cellar');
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

    it('is not followed for an ask that came to nothing long ago', async () => {
      const { store, connected, event } = setup(() => of(snapshot('m1')));
      await connected();

      store.addMap('Refused');
      await vi.advanceTimersByTimeAsync(11_000);
      event({ type: 'MAP_ADDED', mapId: 'm2', map: map('m2') });

      expect(store.activeMapId()).toBe('m1');
    });
  });
});
