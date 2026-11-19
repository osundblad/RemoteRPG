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
function setup(board: () => Observable<BoardSnapshot>) {
  let handlers!: SocketHandlers;
  const state = signal<ConnectionState>('disconnected');
  const socket = {
    state,
    sent: [] as string[],
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    send(destination: string) {
      this.sent.push(destination);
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
  store.enter(gm);
  const connected = async () => {
    state.set('connected');
    handlers.onConnected();
    await Promise.resolve();
  };
  const event = (e: Partial<BoardEvent>) => handlers.onEvent(e as BoardEvent, 'gm');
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
