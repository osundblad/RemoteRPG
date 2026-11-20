import { TestBed } from '@angular/core/testing';
import { Client, ReconnectionTimeMode } from '@stomp/stompjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BoardSocketService,
  FIRST_RECONNECT_DELAY_MS,
  MAX_RECONNECT_DELAY_MS,
  REMOVED_CLOSE_CODE,
  ROLE_CHANGED_CLOSE_CODE,
  SocketHandlers,
} from './board-socket.service';

/** The STOMP client the service activated last, so a test can play the server's part. */
let lastClient: Client;

describe('BoardSocketService', () => {
  let service: BoardSocketService;
  let handlers: SocketHandlers;

  beforeEach(() => {
    // Never opens a real connection: the test closes it by hand.
    vi.spyOn(Client.prototype, 'activate').mockImplementation(function (this: Client) {
      // eslint-disable-next-line @typescript-eslint/no-this-alias -- the stand-in keeps the client it was called on
      lastClient = this;
    });
    vi.spyOn(Client.prototype, 'deactivate').mockResolvedValue();
    service = TestBed.inject(BoardSocketService);
    handlers = { onConnected: vi.fn(), onEvent: vi.fn(), onError: vi.fn(), onRefused: vi.fn() };
    service.connect('s1', 'p1', false, handlers);
  });

  afterEach(() => vi.restoreAllMocks());

  it('reports a removal from the game as refused', () => {
    lastClient.onWebSocketClose({
      code: REMOVED_CLOSE_CODE,
      reason: 'Removed from the game',
    } as CloseEvent);
    expect(handlers.onRefused).toHaveBeenCalledWith('Removed from the game');
    expect(service.state()).toBe('connecting');
  });

  it('reports a changed role, so the caller enters again in it', () => {
    const onRoleChanged = vi.fn();
    service.connect('s1', 'p1', false, { ...handlers, onRoleChanged });

    lastClient.onWebSocketClose({ code: ROLE_CHANGED_CLOSE_CODE, reason: '' } as CloseEvent);

    expect(onRoleChanged).toHaveBeenCalled();
    expect(handlers.onRefused).not.toHaveBeenCalled();
  });

  it('just reconnects after any other lost connection', () => {
    lastClient.onWebSocketClose({ code: 1006, reason: '' } as CloseEvent);
    expect(handlers.onRefused).not.toHaveBeenCalled();
    expect(service.state()).toBe('connecting');
  });

  it('waits twice as long before each new try to reconnect, up to a limit', () => {
    expect(lastClient.reconnectDelay).toBe(FIRST_RECONNECT_DELAY_MS);
    expect(lastClient.reconnectTimeMode).toBe(ReconnectionTimeMode.EXPONENTIAL);
    expect(lastClient.maxReconnectDelay).toBe(MAX_RECONNECT_DELAY_MS);
    expect(MAX_RECONNECT_DELAY_MS).toBeGreaterThan(FIRST_RECONNECT_DELAY_MS);
  });

  it('ignores the close of a client it has already replaced', () => {
    const old = lastClient;
    service.connect('s1', 'p1', false, handlers);
    old.onWebSocketClose({ code: REMOVED_CLOSE_CODE, reason: '' } as CloseEvent);
    expect(handlers.onRefused).not.toHaveBeenCalled();
  });
});
