import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { provideApi } from './api';

import {
  BoardSocketService,
  ConnectionState,
  SocketHandlers,
} from '../app/core/board-socket.service';
import { BoardStore } from '../app/core/board.store';
import { BoardEvent, BoardSnapshot, SessionInfo } from '../app/core/models';
import { mapObject, note, token } from './pixi-board';

/** A command the store sent over the socket: where to, and what. */
export interface SentCommand {
  destination: string;
  body: unknown;
}

/** The GM of campaign s1. */
export const GM: SessionInfo = {
  sessionId: 's1',
  sessionName: 'Campaign',
  joinCode: 'CODE1234',
  participantId: 'p-gm',
  displayName: 'Gwen',
  role: 'GM',
  rejoinKey: 'key',
};

/** A player of campaign s1. */
export const PLAYER: SessionInfo = {
  ...GM,
  participantId: 'p-cara',
  displayName: 'Cara',
  role: 'PLAYER',
};

/**
 * The campaign as the server sends it: map m1 (shown first) with the orc, the chest and the note n1 on it, and an
 * empty map m2.
 */
export function campaignSnapshot(): BoardSnapshot {
  const emptyMap = { tokens: [], strokes: [], walls: [], notes: [], objects: [], fog: null };
  return {
    sessionId: 's1',
    sessionName: 'Campaign',
    joinCode: 'CODE1234',
    settings: { playersMoveAnyPc: false, playersAddTokens: false, playersDraw: false },
    participants: [
      { id: 'p-gm', displayName: 'Gwen', role: 'GM', presence: 'CONNECTED' },
      { id: 'p-cara', displayName: 'Cara', role: 'PLAYER', presence: 'CONNECTED' },
    ],
    states: [],
    stats: [],
    skills: [],
    gear: [],
    rolls: [],
    maps: [
      {
        id: 'm1',
        name: 'Town',
        revealed: true,
        sortOrder: 0,
        originX: 0,
        originY: 0,
        worldWidth: 1400,
        worldHeight: 1050,
        ...emptyMap,
        tokens: [token({ id: 'orc', x: 70, y: 70 })],
        objects: [mapObject({ id: 'chest', x: 210, y: 70 })],
        notes: [note({ id: 'n1', title: 'Crypt' })],
      },
      { id: 'm2', name: 'Cave', revealed: false, sortOrder: 1, ...emptyMap },
    ],
  } as unknown as BoardSnapshot;
}

/**
 * The real board store, entered as {@code me} and connected, over a socket that records what is sent and REST calls
 * stood in for by {@code api} (the board snapshot comes from {@link campaignSnapshot}). Use fake timers: the store
 * sends a heartbeat.
 */
export async function boardSession(options: { me?: SessionInfo; api?: object } = {}) {
  let handlers!: SocketHandlers;
  const sent: SentCommand[] = [];
  const socket = {
    state: signal<ConnectionState>('disconnected'),
    connect: (_s: string, _p: string, _gm: boolean, h: SocketHandlers) => (handlers = h),
    disconnect: () => undefined,
    send(destination: string, body?: unknown) {
      if (socket.state() !== 'connected') {
        return false;
      }
      sent.push({ destination, body });
      return true;
    },
  };
  const api = { board: () => of(campaignSnapshot()), ...options.api };
  TestBed.configureTestingModule({
    providers: [{ provide: BoardSocketService, useValue: socket }, ...provideApi(api)],
  });
  const me = options.me ?? GM;
  const store = TestBed.inject(BoardStore);
  store.enter(me);
  socket.state.set('connected');
  handlers.onConnected();
  await Promise.resolve();
  sent.length = 0; // the heartbeat's first ping
  const event = (e: Partial<BoardEvent>) =>
    handlers.onEvent(e as BoardEvent, me.role === 'GM' ? 'gm' : 'players');
  return {
    store,
    sent,
    /** The last command sent. */
    last: () => sent.at(-1),
    event,
    /** An event on the tab's own queues (a handout, a hidden roll), as the server sends it to this participant. */
    privately: (e: Partial<BoardEvent>) => handlers.onEvent(e as BoardEvent, 'private'),
    /** The server refuses a command, saying why. */
    refuse: (message: string) => handlers.onError({ status: 400, message }),
    /** The server refuses the connection: the tab asks whether it is still in the campaign. */
    turnAway: (message: string) => handlers.onRefused(message),
    /** The connection is lost. */
    lose: () => {
      socket.state.set('connecting');
      TestBed.tick(); // the store notes when
    },
    /** The connection is back, and the board loaded again. */
    async reconnect() {
      socket.state.set('connected');
      handlers.onConnected();
      await Promise.resolve();
    },
    /** The shown map as the store has it now. */
    shownMap: () => store.activeMap()!,
  };
}
