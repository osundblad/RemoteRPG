import { Injectable, signal } from '@angular/core';
import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { BoardEvent, ServerError } from './models';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

export interface SocketHandlers {
  /** Called after every (re)connect once the subscriptions are in place, so the caller can (re)sync. */
  onConnected(): void;
  onEvent(event: BoardEvent): void;
  onError(error: ServerError): void;
}

/** STOMP over WebSocket. Reconnects automatically; the caller resyncs from a REST snapshot on every connect. */
@Injectable({ providedIn: 'root' })
export class BoardSocketService {
  readonly state = signal<ConnectionState>('disconnected');

  private client: Client | null = null;
  private subscriptions: StompSubscription[] = [];
  private sessionId: string | null = null;

  connect(sessionId: string, isGm: boolean, handlers: SocketHandlers): void {
    this.disconnect();
    this.sessionId = sessionId;
    this.state.set('connecting');

    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const client = new Client({
      brokerURL: `${scheme}://${location.host}/ws`,
      reconnectDelay: 3000,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
    });

    client.onConnect = () => {
      this.subscriptions = [
        // The game master's topic carries everything; the players' topic only what the PCs can see.
        client.subscribe(
          `/topic/session/${sessionId}/board/${isGm ? 'gm' : 'players'}`,
          (message: IMessage) => handlers.onEvent(JSON.parse(message.body) as BoardEvent),
        ),
        client.subscribe('/user/queue/errors', (message: IMessage) =>
          handlers.onError(JSON.parse(message.body) as ServerError),
        ),
        // The GM's shared view arrives privately, only for the player who asked to follow it.
        client.subscribe('/user/queue/gm-view', (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent),
        ),
      ];
      this.state.set('connected');
      handlers.onConnected();
    };
    client.onWebSocketClose = () => {
      if (this.client === client) {
        this.state.set('connecting');
      }
    };
    client.onStompError = (frame) =>
      handlers.onError({ status: 500, message: frame.headers['message'] ?? 'STOMP error' });

    this.client = client;
    client.activate();
  }

  disconnect(): void {
    const client = this.client;
    this.client = null;
    this.sessionId = null;
    this.subscriptions = [];
    this.state.set('disconnected');
    if (client) {
      void client.deactivate();
    }
  }

  /** Sends a command to {@code /app/session/{id}/{path}}. Silently dropped while offline. */
  send(path: string, body: unknown = {}): void {
    if (!this.client?.connected || !this.sessionId) {
      return;
    }
    this.client.publish({
      destination: `/app/session/${this.sessionId}/${path}`,
      body: JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    });
  }
}
