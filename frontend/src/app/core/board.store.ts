import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { applyEvent, BoardState, withTokenPosition } from './board-state';
import { BoardSocketService } from './board-socket.service';
import {
  AddTokenCommand,
  BoardEvent,
  ServerError,
  SessionInfo,
  SessionSettings,
  WallKind,
} from './models';

/** How long incoming in-flight updates of a token are ignored after the local user stopped dragging it. */
const DRAG_GRACE_MS = 3000;

@Injectable({ providedIn: 'root' })
export class BoardStore {
  private readonly api = inject(ApiService);
  private readonly socket = inject(BoardSocketService);

  readonly me = signal<SessionInfo | null>(null);
  readonly board = signal<BoardState | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly connection = this.socket.state;

  readonly isGm = computed(() => this.me()?.role === 'GM');

  /** Events received while a snapshot is being loaded; replayed afterwards (applyEvent is idempotent). */
  private buffer: BoardEvent[] | null = [];
  private readonly localDrags = new Map<string, ReturnType<typeof setTimeout>>();

  /** Restores the login after a page reload. Resolves false when there is no valid session. */
  async restore(): Promise<boolean> {
    if (this.me()) {
      return true;
    }
    try {
      this.enter(await firstValueFrom(this.api.me()));
      return true;
    } catch {
      return false;
    }
  }

  enter(info: SessionInfo): void {
    this.me.set(info);
    this.board.set(null);
    this.buffer = [];
    this.lastError.set(null);
    this.socket.connect(info.sessionId, info.role === 'GM', {
      onConnected: () => void this.sync(),
      onEvent: (event) => this.onEvent(event),
      onError: (error) => this.onServerError(error),
    });
  }

  async leave(): Promise<void> {
    this.socket.disconnect();
    this.me.set(null);
    this.board.set(null);
    try {
      await firstValueFrom(this.api.logout());
    } catch {
      // The local state is already cleared; the server session simply expires.
    }
  }

  // ---- commands (GM; players can draw and clear player drawings) ----

  addToken(command: AddTokenCommand): void {
    this.socket.send('token/add', command);
  }

  updateSettings(settings: SessionSettings): void {
    this.socket.send('settings', settings);
  }

  assignOwner(tokenId: string, ownerParticipantId: string | null): void {
    this.socket.send('token/assign', { tokenId, ownerParticipantId });
  }

  removeToken(tokenId: string): void {
    this.socket.send('token/remove', { tokenId });
  }

  addStroke(color: string, width: number, points: number[]): void {
    this.socket.send('stroke/add', { color, width, points });
  }

  eraseStroke(strokeId: string): void {
    this.socket.send('stroke/erase', { strokeId });
  }

  clearStrokes(): void {
    this.socket.send('stroke/clear');
  }

  /** Removes every drawing made by players. The GM and the players can do this. */
  clearPlayerStrokes(): void {
    this.socket.send('stroke/clear-players');
  }

  setVision(tokenId: string, visionRadius: number): void {
    this.socket.send('token/vision', { tokenId, visionRadius });
  }

  /** The "Update fog" button. */
  recalculateFog(): void {
    this.socket.send('fog/recalculate');
  }

  addWall(kind: WallKind, x1: number, y1: number, x2: number, y2: number): void {
    this.socket.send('wall/add', { kind, x1, y1, x2, y2 });
  }

  toggleDoor(wallId: string): void {
    this.socket.send('wall/toggle', { wallId });
  }

  /** Turns a secret door into an ordinary door that players can see. */
  revealSecretDoor(wallId: string): void {
    this.socket.send('wall/reveal', { wallId });
  }

  removeWall(wallId: string): void {
    this.socket.send('wall/remove', { wallId });
  }

  async uploadImage(file: File): Promise<string> {
    const sessionId = this.requireSessionId();
    return (await firstValueFrom(this.api.uploadImage(sessionId, file))).imageId;
  }

  async setMap(file: File): Promise<void> {
    const sessionId = this.requireSessionId();
    const { width, height } = await imageSize(file);
    const imageId = await this.uploadImage(file);
    await firstValueFrom(this.api.setMap(sessionId, imageId, width, height));
  }

  // ---- commands (GM and players) ----

  /** Moves a token locally right away and relays it; {@code done} persists the position on the server. */
  moveToken(tokenId: string, x: number, y: number, done: boolean): void {
    this.board.update((board) => (board ? withTokenPosition(board, tokenId, x, y) : board));
    this.markLocalDrag(tokenId, done);
    this.socket.send('token/move', { tokenId, x, y, done });
  }

  imageUrl(imageId: string): string {
    return this.api.imageUrl(this.requireSessionId(), imageId);
  }

  dismissError(): void {
    this.lastError.set(null);
  }

  // ---- internals ----

  private async sync(): Promise<void> {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    this.buffer = [];
    try {
      const snapshot = await firstValueFrom(this.api.board(sessionId));
      const replay = this.buffer ?? [];
      this.buffer = null;
      this.board.set(replay.reduce<BoardState>(applyEvent, snapshot));
    } catch {
      this.buffer = null;
      this.lastError.set('Could not load the board. Retrying when the connection returns.');
    }
  }

  private onEvent(event: BoardEvent): void {
    if (this.buffer) {
      this.buffer.push(event);
      return;
    }
    if (event.type === 'TOKEN_MOVED' && event.token && this.localDrags.has(event.token.id)) {
      // Our own echo (or a concurrent move): the local position wins until the final position is acknowledged.
      if (event.settled) {
        this.clearLocalDrag(event.token.id);
      } else {
        return;
      }
    }
    this.board.update((board) => (board ? applyEvent(board, event) : board));
  }

  private onServerError(error: ServerError): void {
    this.lastError.set(error.message);
    void this.sync(); // our optimistic state may be wrong, e.g. a rejected move
  }

  private markLocalDrag(tokenId: string, done: boolean): void {
    const existing = this.localDrags.get(tokenId);
    if (existing) {
      clearTimeout(existing);
    }
    this.localDrags.set(
      tokenId,
      setTimeout(() => this.localDrags.delete(tokenId), done ? DRAG_GRACE_MS : DRAG_GRACE_MS * 3),
    );
  }

  private clearLocalDrag(tokenId: string): void {
    const timer = this.localDrags.get(tokenId);
    if (timer) {
      clearTimeout(timer);
    }
    this.localDrags.delete(tokenId);
  }

  private requireSessionId(): string {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      throw new Error('Not in a session');
    }
    return sessionId;
  }
}

/** The board is as large as the map image, which the server needs to know for the fog bitmaps. */
async function imageSize(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}
