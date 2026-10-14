import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { applyEvent, BoardState, needsSync, withNotePosition, withTokenPosition } from './board-state';
import { BoardSocketService } from './board-socket.service';
import {
  AddNoteCommand,
  AddTokenCommand,
  BoardEvent,
  BoardGrowth,
  GmView,
  ImageInfo,
  ImageType,
  MapState,
  Note,
  Participant,
  ServerError,
  SessionInfo,
  SessionSettings,
  UpdateNoteCommand,
  UpdateTokenCommand,
  WallKind,
} from './models';

/** How long incoming in-flight updates of a token are ignored after the local user stopped dragging it. */
const DRAG_GRACE_MS = 3000;
/** Slider-like controls send at most this often, but always the last value. */
const THROTTLE_MS = 100;

@Injectable({ providedIn: 'root' })
export class BoardStore {
  private readonly api = inject(ApiService);
  private readonly socket = inject(BoardSocketService);

  readonly me = signal<SessionInfo | null>(null);
  readonly board = signal<BoardState | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly connection = this.socket.state;

  /** Bumped when a player asks the GM where they are looking; the page responds with the canvas view. */
  readonly gmViewRequested = signal(0);
  /** The latest GM view a player received after asking to follow; the page jumps to it. */
  readonly incomingGmView = signal<GmView | null>(null);

  /** Per destination: a send happened recently, and what is waiting to be sent when the pause is over. */
  private readonly throttles = new Map<string, { pending: unknown; hasPending: boolean }>();

  readonly isGm = computed(() => this.me()?.role === 'GM');

  /** The tab the user picked. Every participant chooses for themselves; the GM does not move the players. */
  private readonly selectedMapId = signal<string | null>(null);

  /** The map being shown: the picked tab, or the first map when none is picked or the picked one is gone. */
  readonly activeMap = computed<MapState | null>(() => {
    const maps = this.board()?.maps ?? [];
    return maps.find((m) => m.id === this.selectedMapId()) ?? maps[0] ?? null;
  });

  /** Id of the shown map. Unlike {@link activeMap} it only changes when another map is shown. */
  readonly activeMapId = computed(() => this.activeMap()?.id ?? null);

  /** Events received while a snapshot is being loaded; replayed afterwards (applyEvent is idempotent). */
  private buffer: BoardEvent[] | null = [];
  private readonly localDrags = new Map<string, ReturnType<typeof setTimeout>>();

  /** How often the browser tells the server it is still here, so others see a live presence indicator. */
  private static readonly PING_INTERVAL_MS = 5000;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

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
    this.selectedMapId.set(null);
    this.buffer = [];
    this.lastError.set(null);
    this.socket.connect(info.sessionId, info.role === 'GM', {
      onConnected: () => {
        this.socket.send('ping'); // announce presence at once, then keep the heartbeat going
        void this.sync();
      },
      onEvent: (event) => this.onEvent(event),
      onError: (error) => this.onServerError(error),
    });
    this.startHeartbeat();
  }

  async leave(): Promise<void> {
    this.stopHeartbeat();
    this.socket.disconnect();
    this.me.set(null);
    this.board.set(null);
    try {
      await firstValueFrom(this.api.logout());
    } catch {
      // The local state is already cleared; the server session simply expires.
    }
  }

  // ---- maps (GM) ----

  selectMap(mapId: string): void {
    this.selectedMapId.set(mapId);
  }

  addMap(name = ''): void {
    this.socket.send('maps/add', { name });
  }

  renameMap(mapId: string, name: string): void {
    this.socket.send(`map/${mapId}/rename`, { name });
  }

  /** Shows a map to the players, or hides it again. */
  setMapRevealed(mapId: string, revealed: boolean): void {
    this.socket.send(`map/${mapId}/reveal`, { revealed });
  }

  removeMap(mapId: string): void {
    this.socket.send(`map/${mapId}/remove`);
  }

  /** Fog of war options of the shown map. */
  updateFogSettings(fogEnabled: boolean, autoRecalculateFog: boolean): void {
    this.sendToMap('fog-settings', { fogEnabled, autoRecalculateFog });
  }

  /** Shows or hides the grid over the shown map, for everybody. */
  setGridVisible(visible: boolean): void {
    this.sendToMap('grid', { visible });
  }

  /** Scales the picture of the shown map (1 = natural size); see {@link sendThrottled}. */
  setImageScale(scale: number): void {
    this.sendThrottled('image-scale', { scale });
  }

  /** Sets how strongly the grid shows over the shown map (0.05 to 1); see {@link sendThrottled}. */
  setGridOpacity(opacity: number): void {
    this.sendThrottled('grid-opacity', { opacity });
  }

  /** Moves the picture of the shown map on its board, in pixels; see {@link sendThrottled}. */
  setImageOffset(x: number, y: number): void {
    this.sendThrottled('image-offset', { x, y });
  }

  /** Sets the color of the grid lines over the shown map, for everybody. */
  setGridColor(color: string): void {
    this.sendToMap('grid-color', { color });
  }

  /** Grows the shown map's board by whole squares on each side. */
  growMap(sides: BoardGrowth): void {
    this.sendToMap('size', sides);
  }

  /** Uploads a picture and makes it the background of the shown map. */
  async setMapImage(file: File): Promise<void> {
    const sessionId = this.requireSessionId();
    const mapId = this.requireMapId();
    const { width, height } = await imageSize(file);
    const imageId = await this.uploadImage(file, 'BACKGROUND');
    await firstValueFrom(this.api.setMapImage(sessionId, mapId, imageId, width, height));
  }

  /** Reuses an already stored background image as the shown map's background (no re-upload). */
  async setMapImageFromExisting(imageId: string): Promise<void> {
    const sessionId = this.requireSessionId();
    const mapId = this.requireMapId();
    const { width, height } = await imageSizeFromUrl(this.imageUrl(imageId));
    await firstValueFrom(this.api.setMapImage(sessionId, mapId, imageId, width, height));
  }

  /** Removes the shown map's background picture; the board keeps its size. */
  async clearMapImage(): Promise<void> {
    await firstValueFrom(this.api.clearMapImage(this.requireSessionId(), this.requireMapId()));
  }

  /** The campaign's background images, for picking an existing background. */
  listBackgroundImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.requireSessionId(), 'BACKGROUND'));
  }

  /** The campaign's token images, for picking an existing picture for a token. */
  listTokenImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.requireSessionId(), 'TOKEN'));
  }

  // ---- commands on the shown map (GM; players can draw and clear player drawings) ----

  addToken(command: AddTokenCommand): void {
    this.sendToMap('token/add', command);
  }

  updateSettings(settings: SessionSettings): void {
    this.socket.send('settings', settings);
  }

  assignOwner(tokenId: string, ownerParticipantId: string | null): void {
    this.sendToMap('token/assign', { tokenId, ownerParticipantId });
  }

  /** GM only: renames the token and sets its description and picture. */
  updateToken(command: UpdateTokenCommand): void {
    this.sendToMap('token/update', command);
  }

  removeToken(tokenId: string): void {
    this.sendToMap('token/remove', { tokenId });
  }

  addStroke(color: string, width: number, points: number[]): void {
    this.sendToMap('stroke/add', { color, width, points });
  }

  eraseStroke(strokeId: string): void {
    this.sendToMap('stroke/erase', { strokeId });
  }

  clearStrokes(): void {
    this.sendToMap('stroke/clear');
  }

  /** Removes every drawing made by players. The GM and the players can do this. */
  clearPlayerStrokes(): void {
    this.sendToMap('stroke/clear-players');
  }

  setVision(tokenId: string, visionRadius: number): void {
    this.sendToMap('token/vision', { tokenId, visionRadius });
  }

  // ---- notes (GM) ----

  /** Places a new booklet (optimistically, so it and its editor can appear at once) and tells the server. */
  addNote(command: AddNoteCommand): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const note: Note = {
      id: command.id,
      title: command.title,
      playerText: '',
      gmText: '',
      x: command.x,
      y: command.y,
      revealed: false,
    };
    this.updateNotes(mapId, (notes) => [...notes.filter((n) => n.id !== note.id), note]);
    this.sendToMap('note/add', command);
  }

  /** Moves a note locally right away and relays it; {@code done} persists the position on the server. */
  moveNote(noteId: string, x: number, y: number, done: boolean): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.board.update((board) => (board ? withNotePosition(board, mapId, noteId, x, y) : board));
    this.markLocalDrag(noteId, done);
    this.sendToMap('note/move', { noteId, x, y, done });
  }

  updateNote(command: UpdateNoteCommand): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.updateNotes(mapId, (notes) =>
      notes.map((n) =>
        n.id === command.noteId
          ? {
              ...n,
              title: command.title,
              playerText: command.playerText,
              gmText: command.gmText,
              revealed: command.revealed,
            }
          : n,
      ),
    );
    this.sendToMap('note/update', command);
  }

  removeNote(noteId: string): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.updateNotes(mapId, (notes) => notes.filter((n) => n.id !== noteId));
    this.sendToMap('note/remove', { noteId });
  }

  private updateNotes(mapId: string, change: (notes: Note[]) => Note[]): void {
    this.board.update((board) =>
      board
        ? {
            ...board,
            maps: board.maps.map((m) => (m.id === mapId ? { ...m, notes: change(m.notes) } : m)),
          }
        : board,
    );
  }

  /** The "Update FoW" button. */
  recalculateFog(): void {
    this.sendToMap('fog/recalculate');
  }

  /** The "Reset FoW" button: forgets everything the players have explored. */
  resetExploration(): void {
    this.sendToMap('fog/reset');
  }

  addWall(kind: WallKind, x1: number, y1: number, x2: number, y2: number, color: string): void {
    this.sendToMap('wall/add', { kind, x1, y1, x2, y2, color });
  }

  toggleDoor(wallId: string): void {
    this.sendToMap('wall/toggle', { wallId });
  }

  /** Turns a secret door into an ordinary door that players can see. */
  revealSecretDoor(wallId: string): void {
    this.sendToMap('wall/reveal', { wallId });
  }

  removeWall(wallId: string): void {
    this.sendToMap('wall/remove', { wallId });
  }

  /**
   * A link that brings a participant back as themselves (same PCs), on any device. It carries their secret, so it
   * should only be shared with that person. Anyone may make their own; the GM may make one for any player.
   */
  async rejoinLink(participant: Participant): Promise<string> {
    const sessionId = this.requireSessionId();
    const { rejoinKey, joinCode } = await firstValueFrom(
      this.api.rejoinKey(sessionId, participant.id),
    );
    const query = new URLSearchParams({ key: rejoinKey, name: participant.displayName });
    return `${location.origin}/#/join/${joinCode}?${query.toString()}`;
  }

  async uploadImage(file: File, type: ImageType = 'TOKEN'): Promise<string> {
    const sessionId = this.requireSessionId();
    return (await firstValueFrom(this.api.uploadImage(sessionId, file, type))).imageId;
  }

  // ---- commands (GM and players) ----

  /** Moves a token locally right away and relays it; {@code done} persists the position on the server. */
  moveToken(tokenId: string, x: number, y: number, done: boolean): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.board.update((board) => (board ? withTokenPosition(board, mapId, tokenId, x, y) : board));
    this.markLocalDrag(tokenId, done);
    this.sendToMap('token/move', { tokenId, x, y, done });
  }

  imageUrl(imageId: string): string {
    return this.api.imageUrl(this.requireSessionId(), imageId);
  }

  /** GM only: removes a player and turns their tokens into GM tokens. */
  removeParticipant(participantId: string): void {
    this.socket.send(`participant/${participantId}/remove`);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => this.socket.send('ping'), BoardStore.PING_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  // ---- show GM view ----

  /** A player asks to jump to where the GM is looking. The GM answers with {@link publishGmView}. */
  requestGmView(): void {
    this.socket.send('gm-view/request');
  }

  /** The GM shares the map and view a player asked for; the server forwards it only if that map is revealed. */
  publishGmView(view: GmView): void {
    this.socket.send('gm-view/publish', view);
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
      let unknownMap = false;
      const board = replay.reduce<BoardState>((state, event) => {
        unknownMap = unknownMap || needsSync(state, event);
        return applyEvent(state, event);
      }, snapshot);
      this.board.set(board);
      if (unknownMap) {
        void this.sync(); // a map was revealed while loading, and the snapshot predates it
      }
    } catch {
      this.buffer = null;
      this.lastError.set('Could not load the board. Retrying when the connection returns.');
    }
  }

  private onEvent(event: BoardEvent): void {
    if (event.type === 'GM_VIEW_REQUEST') {
      this.gmViewRequested.update((n) => n + 1); // the GM is asked where they are looking
      return;
    }
    if (event.type === 'GM_VIEW') {
      this.incomingGmView.set(event.gmView); // a player may now jump to the GM's view
      return;
    }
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
    if (event.type === 'NOTE_MOVED' && event.note && this.localDrags.has(event.note.id)) {
      if (event.settled) {
        this.clearLocalDrag(event.note.id);
      } else {
        return;
      }
    }
    if (event.type === 'MAP_ADDED' && event.map && this.isGm()) {
      this.selectedMapId.set(event.map.id); // the GM wants to work on the map just added
    }
    const board = this.board();
    if (board && needsSync(board, event) && !this.isGm()) {
      void this.sync(); // the GM revealed a map: its content comes with a snapshot
      return;
    }
    // Turning fog on or off changes which walls a player may see, and the fog update does not carry that change,
    // so reload the map's content from a snapshot.
    if (event.type === 'MAP_UPDATED' && event.map && !this.isGm()) {
      const known = board?.maps.find((m) => m.id === event.map!.id);
      if (known && known.fogEnabled !== event.map.fogEnabled) {
        void this.sync();
        return;
      }
    }
    this.board.update((current) => (current ? applyEvent(current, event) : current));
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

  /** For controls that change continuously: the first value goes out at once, later ones at most every 100 ms. */
  private sendThrottled(destination: string, payload: unknown): void {
    const state = this.throttles.get(destination);
    if (state) {
      state.pending = payload;
      state.hasPending = true;
      return;
    }
    this.sendToMap(destination, payload);
    const entry = { pending: undefined as unknown, hasPending: false };
    this.throttles.set(destination, entry);
    setTimeout(() => {
      this.throttles.delete(destination);
      if (entry.hasPending) {
        this.sendThrottled(destination, entry.pending);
      }
    }, THROTTLE_MS);
  }

  private sendToMap(path: string, body: unknown = {}): void {
    const mapId = this.activeMap()?.id;
    if (mapId) {
      this.socket.send(`map/${mapId}/${path}`, body);
    }
  }

  private requireMapId(): string {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      throw new Error('No map');
    }
    return mapId;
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

/** The natural size of an already stored image, read from its URL, for reusing it as a background. */
function imageSizeFromUrl(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('Could not load image'));
    image.src = url;
  });
}
