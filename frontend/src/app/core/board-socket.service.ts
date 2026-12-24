import { Injectable, signal } from '@angular/core';
import {
  Client,
  IMessage,
  ReconnectionTimeMode,
  StompSubscription,
  TickerStrategy,
} from '@stomp/stompjs';
import { AddedReply, BoardEvent, ServerError } from './models';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';

/** Where an event came from: the GM's topic, the players' topic, or the participant's private queue. */
export type EventSource = 'gm' | 'players' | 'private';

export interface SocketHandlers {
  /** Called after every (re)connect once the subscriptions are in place, so the caller can (re)sync. */
  onConnected(): void;
  onEvent(event: BoardEvent, source: EventSource): void;
  onError(error: ServerError): void;
  /** The server says what a command sent with a request id added (see {@link BoardSocketService.send}). */
  onAdded?(reply: AddedReply): void;
  /**
   * The server refused the connection or a subscription (STOMP ERROR frame), or closed the connection because the
   * participant was removed from the game or the campaign deleted ({@link CAMPAIGN_DELETED_REASON}); the client keeps reconnecting until the caller disconnects.
   */
  onRefused(message: string): void;
  /** The participant's role changed (the owner made them GM or player): the caller enters again in the new role. */
  onRoleChanged?(): void;
}

/** The close code the server uses when a participant's role changed (one of the codes left to applications). */
export const ROLE_CHANGED_CLOSE_CODE = 4001;

/** The close code the server uses when it cuts off a participant the GM removed (WebSocket "policy violation"). */
export const REMOVED_CLOSE_CODE = 1008;

/** The reason the server gives with {@link REMOVED_CLOSE_CODE} when the whole campaign was deleted. */
export const CAMPAIGN_DELETED_REASON = 'The campaign was deleted';
/** The reason with {@link REMOVED_CLOSE_CODE} when the participant left the campaign, from their home page. */
export const LEFT_REASON = 'Left the campaign';

/** How long the client waits before it tries again after a lost connection the first time. */
export const FIRST_RECONNECT_DELAY_MS = 1_000;
/** The longest the client waits between two tries to reconnect. */
export const MAX_RECONNECT_DELAY_MS = 30_000;

/** STOMP over WebSocket. Reconnects automatically; the caller resyncs from a REST snapshot on every connect. */
@Injectable({ providedIn: 'root' })
export class BoardSocketService {
  readonly state = signal<ConnectionState>('disconnected');

  private client: Client | null = null;
  private subscriptions: StompSubscription[] = [];
  private sessionId: string | null = null;

  /** Connects as the browser's login of {@code participantId}, so each tab can be in a campaign of its own. */
  connect(sessionId: string, participantId: string, isGm: boolean, handlers: SocketHandlers): void {
    this.disconnect();
    this.sessionId = sessionId;
    this.state.set('connecting');

    const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
    const client = new Client({
      brokerURL: `${scheme}://${location.host}/ws?participant=${encodeURIComponent(participantId)}`,
      // The first retry comes soon; then each waits twice as long, up to a limit, so a server that is down for a
      // while (a deploy, a restart) is not asked by every open tab every few seconds.
      reconnectDelay: FIRST_RECONNECT_DELAY_MS,
      reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
      maxReconnectDelay: MAX_RECONNECT_DELAY_MS,
      heartbeatIncoming: 10000,
      heartbeatOutgoing: 10000,
      // By a worker's timer: the browser slows a hidden page's own down to once a minute, and the server closes a
      // connection it has heard nothing on for 30 seconds.
      heartbeatStrategy: TickerStrategy.Worker,
    });

    client.onConnect = () => {
      const board = (source: 'gm' | 'players') =>
        client.subscribe(`/topic/session/${sessionId}/board/${source}`, (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent, source),
        );
      this.subscriptions = [
        // The game master's topic carries everything; the players' topic only what the PCs can see. The GM listens
        // to both, so they can switch to seeing the board as the players do.
        ...(isGm ? [board('gm'), board('players')] : [board('players')]),
        client.subscribe('/user/queue/errors', (message: IMessage) =>
          handlers.onError(JSON.parse(message.body) as ServerError),
        ),
        // What this tab added, with the ids the server made, for its undo.
        client.subscribe('/user/queue/added', (message: IMessage) =>
          handlers.onAdded?.(JSON.parse(message.body) as AddedReply),
        ),
        // The GM's shared view arrives privately, only for the player who asked to follow it.
        client.subscribe('/user/queue/gm-view', (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent, 'private'),
        ),
        // The sheets of the PCs a player controls arrive privately; the GM gets every sheet on the GM topic.
        client.subscribe('/user/queue/sheet', (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent, 'private'),
        ),
        // A player's own hidden rolls arrive privately; the GM gets every hidden roll on the GM topic.
        client.subscribe('/user/queue/roll', (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent, 'private'),
        ),
        // The handouts a player may read arrive privately; the GM gets every handout on the GM topic.
        client.subscribe('/user/queue/handout', (message: IMessage) =>
          handlers.onEvent(JSON.parse(message.body) as BoardEvent, 'private'),
        ),
      ];
      this.state.set('connected');
      handlers.onConnected();
    };
    client.onWebSocketClose = (event: CloseEvent) => {
      if (this.client !== client) {
        return;
      }
      this.state.set('connecting');
      if (event.code === REMOVED_CLOSE_CODE) {
        handlers.onRefused(event.reason || 'Removed from the game');
      } else if (event.code === ROLE_CHANGED_CLOSE_CODE) {
        handlers.onRoleChanged?.();
      }
    };
    client.onStompError = (frame) => handlers.onRefused(frame.headers['message'] ?? 'STOMP error');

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

  /**
   * Sends a command to {@code /app/session/{id}/{path}}; false when it was dropped, as nothing is sent offline. With a
   * {@code requestId}, a command that adds PCs, NPCs or objects is answered with what it added (see
   * {@link SocketHandlers.onAdded}).
   */
  send(path: string, body: unknown = {}, requestId?: string): boolean {
    if (!this.client?.connected || !this.sessionId) {
      return false;
    }
    this.client.publish({
      destination: `/app/session/${this.sessionId}/${path}`,
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        ...(requestId ? { 'request-id': requestId } : {}),
      },
    });
    return true;
  }
}
