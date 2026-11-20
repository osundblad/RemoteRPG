import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, Observable, Subject } from 'rxjs';
import { apiError } from './api-error';
import { ApiService } from './api.service';
import { loadShownMap, saveShownMap } from './shown-map';
import { readString, remove, write } from './storage';
import {
  applyEvent,
  BoardState,
  Campaign,
  campaignOf,
  needsSync,
  sameCampaign,
  withMapOrder,
  withNotePosition,
  withObjectOrder,
  withObjectPlacement,
  withTokenPosition,
} from './board-state';
import { BoardSocketService, EventSource } from './board-socket.service';
import { RejoinKeysService } from './rejoin-keys.service';
import { mergeRolls } from './rolls';
import { setTabParticipant } from './tab-login';
import {
  AddNoteCommand,
  AddObjectCommand,
  AddTokenCommand,
  BoardEvent,
  BoardGrowth,
  CampaignSkill,
  CampaignStat,
  StatModifierStyle,
  DerivedValue,
  Gear,
  CampaignState,
  CharacterSheet,
  HitPoints,
  GmView,
  Ping,
  ImageInfo,
  ImageType,
  LibraryImage,
  MapObject,
  MapState,
  Note,
  Participant,
  PlacementArea,
  Role,
  Roll,
  ServerError,
  SessionInfo,
  SessionSettings,
  SheetInput,
  UpdateNoteCommand,
  UpdateObjectCommand,
  UpdateTokenCommand,
  WallKind,
  WallSegment,
} from './models';

/** How long incoming in-flight updates of a token are ignored after the local user stopped dragging it. */
const DRAG_GRACE_MS = 3000;
/** Slider-like controls send at most this often, but always the last value. */
const THROTTLE_MS = 100;
/** A note being typed in is sent at most this often, but always with the last text. */
const NOTE_THROTTLE_MS = 400;
/** The pause before trying a failed board load again, doubling with each failure up to the longest. */
const SYNC_RETRY_MS = 1000;
const SYNC_RETRY_MAX_MS = 30_000;
/** How long an ask for a new map waits for it to arrive. */
const MAP_ASK_MS = 10_000;
/** Said when a change could not be sent: the connection is down. */
const NOT_SENT = 'Not connected: that change was not saved. Make it again once the board is back.';

@Injectable({ providedIn: 'root' })
export class BoardStore {
  private readonly api = inject(ApiService);
  private readonly socket = inject(BoardSocketService);
  private readonly rejoinKeys = inject(RejoinKeysService);

  readonly me = signal<SessionInfo | null>(null);
  readonly board = signal<BoardState | null>(null);
  readonly lastError = signal<string | null>(null);
  readonly connection = this.socket.state;

  /**
   * Bumped when a player asks the GM where they are looking; the page responds with the canvas view, and sets it back
   * to 0 so a board page made later (after Settings, say) does not answer an old ask.
   */
  readonly gmViewRequested = signal(0);
  /**
   * GM: the players who joined the campaign for the first time while this board was open, until the GM gives them a PC
   * or puts the notice away. Someone coming back (a reload, a rejoin link) is already known and is not listed.
   */
  readonly newPlayers = signal<readonly Participant[]>([]);
  private readonly gmViews = new Subject<GmView>();
  /**
   * Each GM view a player receives after asking to follow, as it comes; the page jumps to it. An event, not a value:
   * a board page made later (after Settings, say) does not jump to an old view.
   */
  readonly incomingGmView: Observable<GmView> = this.gmViews.asObservable();
  /** The campaign's recent rolls the viewer may see, oldest first. */
  readonly rolls = signal<readonly Roll[]>([]);
  /** The latest sheet change the viewer may see (the GM any, a player those of the PCs they control). */
  readonly changedSheet = signal<CharacterSheet | null>(null);
  /** Every sheet the viewer may see, once {@link ensureSheets} loaded them; kept up to date by sheet changes. */
  readonly sheets = signal<readonly CharacterSheet[]>([]);
  /** The tokens there were when the sheets were last loaded; a token not among them may have a sheet not loaded. */
  private sheetsLoadedFor: ReadonlySet<string> | null = null;
  private sheetsLoading: Promise<void> | null = null;
  /**
   * Counts resets of the sheets (another campaign, the GM viewing as players): a load started before the latest
   * reset is for another viewer, and is dropped.
   */
  private sheetsGeneration = 0;
  private readonly pings = new Subject<{ mapId: string; ping: Ping }>();
  /**
   * Each ping on any map, as it comes; the page shows it. An event, not a value: two pings in a row both show (even on
   * the same spot), and a board page made later does not show (or follow) an old ping.
   */
  readonly incomingPing: Observable<{ mapId: string; ping: Ping }> = this.pings.asObservable();

  /**
   * Per destination (and item, such as a note): a send happened recently, and what is waiting to be sent when the
   * pause is over. See {@link sendThrottled}.
   */
  private readonly throttles = new Map<string, Throttle>();

  /** The real role: decides the join code, admin and the answers to players' requests. */
  readonly isGm = computed(() => this.me()?.role === 'GM');

  /** GM only: the board is shown exactly as the players get it, with the player controls. */
  readonly viewAsPlayers = signal(false);

  /** Whether the board's tools and panels are the GM's. False for players and for the GM viewing as the players. */
  readonly seesAsGm = computed(() => this.isGm() && !this.viewAsPlayers());

  /** Who the board is shown for: the GM viewing as the players gets a player's controls (owning no tokens). */
  readonly viewer = computed<SessionInfo | null>(() => {
    const me = this.me();
    return me && me.role === 'GM' && this.viewAsPlayers() ? { ...me, role: 'PLAYER' } : me;
  });

  /** The tab the user picked. Every participant chooses for themselves; the GM does not move the players. */
  private readonly selectedMapId = signal<string | null>(null);

  /** The map being shown: the picked tab, or the first map when none is picked or the picked one is gone. */
  readonly activeMap = computed<MapState | null>(() => {
    const maps = this.board()?.maps ?? [];
    return maps.find((m) => m.id === this.selectedMapId()) ?? maps[0] ?? null;
  });

  /** The id of the active/shown map. Unlike {@link activeMap} it only changes when another map is shown. */
  readonly activeMapId = computed(() => this.activeMap()?.id ?? null);

  /**
   * The board without its maps: the campaign's settings, people, states and rules. Unlike {@link board} it stays the
   * same while only the maps change (someone dragging a token changes them as often as every 40 ms), so what shows
   * only the campaign is not drawn again for every move.
   */
  readonly campaign = computed<Campaign | null>(() => campaignOf(this.board()), {
    equal: sameCampaign,
  });

  /** Events received while a snapshot is being loaded; replayed afterward (applyEvent is idempotent). */
  private buffer: BoardEvent[] | null = [];
  /** Counts snapshot loads, so an answer that a newer load has overtaken is dropped. */
  private syncGeneration = 0;
  /**
   * When this tab asked for new maps that have not arrived yet: the GM is shown the map they added, not one another GM
   * added. An ask older than {@link MAP_ASK_MS} (refused, say) no longer counts.
   */
  private mapsAsked: number[] = [];
  /** Failed board loads in a row, for the pause before the next try. */
  private syncFailures = 0;
  /** A board load of the latest generation is under way. */
  private syncing = false;
  /** Asked for a fresh board while a load was under way: one more load follows it (see {@link requestSync}). */
  private syncQueued = false;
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
    } catch (e) {
      const refused = apiError(e);
      if (refused && !refused.unreachable) {
        setTabParticipant(null); // the tab's campaign login is gone, e.g. logged out or expired
      }
      return false;
    }
  }

  /** Puts this tab in the campaign; the browser's other campaigns stay logged in for other tabs. */
  enter(info: SessionInfo): void {
    this.flushThrottled(); // changes still waiting go over the connection they were made on, before it is replaced
    setTabParticipant(info.participantId);
    if (this.me()?.sessionId !== info.sessionId) {
      this.newPlayers.set([]); // they joined the campaign this tab was in before
    }
    this.me.set(info);
    this.board.set(null);
    this.rolls.set([]);
    this.resetSheets();
    this.selectedMapId.set(loadShownMap(info.sessionId));
    this.viewAsPlayers.set(info.role === 'GM' && loadViewAsPlayers(info.sessionId));
    this.buffer = [];
    this.lastError.set(null);
    this.socket.connect(info.sessionId, info.participantId, info.role === 'GM', {
      onConnected: () => {
        this.socket.send('ping'); // announce presence at once, then keep the heartbeat going
        void this.sync();
      },
      onEvent: (event, source) => this.onEvent(event, source),
      onError: (error) => this.onServerError(error),
      onRefused: (message) => void this.onRefused(info.sessionId, message),
      onRoleChanged: () => void this.onRoleChanged(info.sessionId),
    });
    this.startHeartbeat();
  }

  /**
   * The server refused the board, e.g. because the tab's campaign login was logged out (in another tab) or expired.
   * Stops reconnecting then, instead of being refused every few seconds.
   */
  private async onRefused(sessionId: string, message: string): Promise<void> {
    let stillIn: boolean;
    try {
      stillIn = (await firstValueFrom(this.api.me())).sessionId === sessionId;
    } catch {
      stillIn = false;
    }
    if (this.me()?.sessionId !== sessionId) {
      return; // this tab left or switched campaign meanwhile
    }
    if (stillIn) {
      this.lastError.set(message);
      return;
    }
    this.stopHeartbeat();
    this.socket.disconnect();
    this.lastError.set('You are no longer in this campaign. Reload the page to join again.');
  }

  /** The owner made this participant GM or player: enters again as they are now, on a connection for that role. */
  private async onRoleChanged(sessionId: string): Promise<void> {
    try {
      const info = await firstValueFrom(this.api.me());
      if (this.me()?.sessionId === sessionId && info.sessionId === sessionId) {
        this.enter(info);
      }
    } catch {
      // The connection keeps retrying; a reload sorts it out.
    }
  }

  /** Owner: makes a participant a GM or a player. */
  setParticipantRole(participantId: string, role: Role): void {
    this.send(`participant/${participantId}/role`, { role });
  }

  /** Owner: gives the campaign to another GM who is signed in. */
  transferOwnership(participantId: string): void {
    this.send(`participant/${participantId}/owner`);
  }

  /** GM: adds a user who has signed in, by email, as a player. */
  async addMember(email: string): Promise<void> {
    const me = this.me();
    if (me) {
      await firstValueFrom(this.api.addMember(me.sessionId, email));
    }
  }

  /** GM: a new join code; the old one stops working. */
  async newJoinCode(): Promise<void> {
    const me = this.me();
    if (!me) {
      return;
    }
    const { joinCode } = await firstValueFrom(this.api.newJoinCode(me.sessionId));
    this.me.update((m) => (m ? { ...m, joinCode } : m));
    this.board.update((b) => (b ? { ...b, joinCode } : b));
  }

  /** A GM enters their campaign as a player (only player rights), or back as GM. */
  async enterAs(asPlayer: boolean): Promise<void> {
    const me = this.me();
    if (me) {
      this.enter(await firstValueFrom(this.api.enterLogin(me.participantId, asPlayer)));
    }
  }

  async leave(): Promise<void> {
    const left = this.me()?.sessionId;
    if (left) {
      // On a shared computer the next person who types the code must not come back as this player
      this.rejoinKeys.forgetSession(left);
    }
    this.flushThrottled(); // what was typed last still goes out before the connection closes
    this.stopHeartbeat();
    this.socket.disconnect();
    this.me.set(null);
    this.newPlayers.set([]);
    this.board.set(null);
    this.rolls.set([]);
    this.resetSheets();
    this.viewAsPlayers.set(false);
    try {
      await firstValueFrom(this.api.logout());
    } catch {
      // The local state is already cleared; the server session simply expires.
    }
    setTabParticipant(null);
  }

  /** GM only: switches between the GM's board and the board exactly as the players get it. */
  setViewAsPlayers(on: boolean): void {
    const me = this.me();
    if (me?.role !== 'GM' || this.viewAsPlayers() === on) {
      return;
    }
    this.viewAsPlayers.set(on);
    saveViewAsPlayers(me.sessionId, on);
    void this.sync();
  }

  // ---- maps (GM) ----

  selectMap(mapId: string): void {
    this.showMap(mapId);
  }

  /** Shows a map, and remembers it for coming back to the board in this browser tab. */
  private showMap(mapId: string): void {
    this.selectedMapId.set(mapId);
    const sessionId = this.me()?.sessionId;
    if (sessionId) {
      saveShownMap(sessionId, mapId);
    }
  }

  addMap(name = ''): void {
    this.mapsAsked.push(Date.now());
    this.send('maps/add', { name });
  }

  renameMap(mapId: string, name: string): void {
    this.send(`map/${mapId}/rename`, { name });
  }

  /** Puts the map tabs in a new order; {@code leftFirst} lists every map. */
  reorderMaps(leftFirst: string[]): void {
    this.board.update((board) => (board ? withMapOrder(board, leftFirst) : board));
    this.send('maps/reorder', { mapIds: leftFirst });
  }

  /** Shows a map to the players, or hides it again. */
  setMapRevealed(mapId: string, revealed: boolean): void {
    this.send(`map/${mapId}/reveal`, { revealed });
  }

  removeMap(mapId: string): void {
    this.send(`map/${mapId}/remove`);
  }

  /** Fog of war options of the shown map. */
  updateFogSettings(fogEnabled: boolean, autoRecalculateFog: boolean): void {
    this.sendToMap('fog-settings', { fogEnabled, autoRecalculateFog });
  }

  /** Sets the vision, in squares, PCs on the shown map get when their vision is activated. */
  setDefaultVision(visionRadius: number): void {
    this.sendToMap('default-vision', { visionRadius });
  }

  /** Turns turn tracking on the shown map on (starting at Turn 1) or off. */
  setTurnsEnabled(enabled: boolean): void {
    this.sendToMap('turns', { enabled });
  }

  /** The New turn button: clears who has acted on the shown map and counts the turn on. */
  nextTurn(): void {
    this.sendToMap('turn/next');
  }

  /** Corrects the turn counter of the shown map; who has acted is left alone. */
  setTurn(turn: number): void {
    this.sendToMap('turn/set', { turn });
  }

  setActed(tokenId: string, acted: boolean): void {
    this.sendToMap('token/acted', { tokenId, acted });
  }

  /** Shows the PCs' and NPCs' states on the shown map and lets them be set, or not. */
  setStatesEnabled(enabled: boolean): void {
    this.sendToMap('states', { enabled });
  }

  /** Whether the turns left on states are shown to the GM only, on the active map. */
  setStateTurnsGmOnly(turnsGmOnly: boolean): void {
    this.sendToMap('states', { turnsGmOnly });
  }

  /** Puts a token in a campaign state (for {@code turns} turns, or until cleared when null) or takes it out. */
  setTokenState(tokenId: string, stateId: string, on: boolean, turns: number | null = null): void {
    this.sendToMap('token/state', { tokenId, stateId, on, turns });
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

  /** Sets the color of the shown map's board where the picture does not cover it, for everybody. */
  setBackgroundColor(color: string): void {
    this.sendToMap('background-color', { color });
  }

  /** Grows or shrinks the shown map's board by whole squares on each side. */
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

  /** Adds a token to the shown map, or to the map given (e.g. the one shown when its picture began to upload). */
  addToken(command: AddTokenCommand, mapId = this.activeMap()?.id): void {
    this.sendToMap('token/add', command, mapId);
  }

  /**
   * GM only: copies tokens from other maps onto the shown one, as the same characters: each to its place in
   * {@code positions} (in the order of the ids), or side by side from (x, y) without them.
   */
  copyTokens(
    tokenIds: string[],
    x: number,
    y: number,
    positions: { x: number; y: number }[] | null = null,
  ): void {
    this.sendToMap('token/copy', { tokenIds, x, y, positions });
  }

  /**
   * GM: changes the campaign rules given, keeping the rest. Only what changes is sent, so a second change made before
   * the first has come back cannot put the first one back.
   */
  updateSettings(change: Partial<SessionSettings>): void {
    this.send('settings', change);
  }

  assignOwner(tokenId: string, ownerParticipantId: string | null): void {
    this.sendToMap('token/assign', { tokenId, ownerParticipantId });
  }

  /** Renames the token and sets its description, color and picture; the GM, or a player for a token they own. */
  updateToken(command: UpdateTokenCommand, mapId = this.activeMap()?.id): void {
    this.sendToMap('token/update', command, mapId);
  }

  /** With an {@code undoId} the server keeps the token (and the sheet that goes with it) for {@link restoreDeleted}. */
  removeToken(tokenId: string, undoId: string | null = null): void {
    this.sendToMap('token/remove', { tokenId, undoId });
  }

  /** The GM viewing as the players, draws like a player: the line counts as a player drawing. */
  addStroke(color: string, width: number, points: number[], id: string | null = null): void {
    this.sendToMap('stroke/add', {
      id,
      color,
      width,
      points,
      asPlayer: this.isGm() && this.viewAsPlayers(),
    });
  }

  eraseStroke(strokeId: string, undoId: string | null = null): void {
    this.sendToMap('stroke/erase', { strokeId, undoId });
  }

  clearStrokes(undoId: string | null = null): void {
    this.sendToMap('stroke/clear', { undoId });
  }

  /** Removes every drawing made by players. The GM and the players can do this. */
  clearPlayerStrokes(undoId: string | null = null): void {
    this.sendToMap('stroke/clear-players', { undoId });
  }

  /** Removes every drawing the user made themselves on the active map. */
  clearMyStrokes(undoId: string | null = null): void {
    this.sendToMap('stroke/clear-mine', { undoId });
  }

  /**
   * Puts back what this user deleted with {@code undoId} (see {@link UndoHistory}): the server adds it again, with its
   * own ids, and says so to everybody as it does for anything added.
   */
  restoreDeleted(undoId: string): void {
    this.send('undo/restore', { undoId });
  }

  setVision(tokenId: string, visionRadius: number): void {
    this.sendToMap('token/vision', { tokenId, visionRadius });
  }

  /** GM only: shows an NPC to the players or hides it from them again. */
  setTokenRevealed(tokenId: string, revealed: boolean): void {
    this.sendToMap('token/reveal', { tokenId, revealed });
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

  /**
   * Moves a note and relays it; {@code done} persists the position on the server. Like a token's (see
   * {@link moveToken}), only where it is dropped goes into the {@link board}.
   */
  moveNote(noteId: string, x: number, y: number, done: boolean): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    if (done) {
      this.board.update((board) => (board ? withNotePosition(board, mapId, noteId, x, y) : board));
    }
    this.markLocalDrag(noteId, done);
    this.sendToMap('note/move', { noteId, x, y, done });
  }

  /**
   * Changes a note's title, texts or reveal. Shown here at once; sent at most every {@link NOTE_THROTTLE_MS} while the
   * GM types, always ending with the last text, to the map the note is on even when another map is shown meanwhile.
   */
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
    this.sendThrottled('note/update', command, mapId, {
      item: command.noteId,
      ms: NOTE_THROTTLE_MS,
    });
  }

  /**
   * Sends the last change of a note at once if it is still waiting for the pause between sends to end, e.g. when the
   * GM leaves or closes its window. The next change goes out at once again.
   */
  flushNoteUpdate(noteId: string): void {
    this.flushThrottled((key) => key.endsWith(`/note/update/${noteId}`));
  }

  removeNote(noteId: string, undoId: string | null = null): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.flushNoteUpdate(noteId); // so it is not sent after the note is gone, and comes back with it on undo
    this.updateNotes(mapId, (notes) => notes.filter((n) => n.id !== noteId));
    this.sendToMap('note/remove', { noteId, undoId });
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

  // ---- objects ----

  /** GM only: places a picture on the shown map, or on the map given (e.g. the one shown when it began to upload). */
  addObject(command: AddObjectCommand, mapId = this.activeMap()?.id): void {
    this.sendToMap('object/add', command, mapId);
  }

  /** GM only: a hidden copy of the object, one square right of and below it, on top; it shows the same picture. */
  duplicateObject(objectId: string): void {
    this.sendToMap('object/duplicate', { objectId });
  }

  /**
   * Moves and turns an object and relays it; {@code done} persists it on the server. The GM may move any object,
   * players those the GM lets them move. Only where it ends up goes into the {@link board} (see {@link moveToken}).
   */
  moveObject(objectId: string, x: number, y: number, rotation: number, done: boolean): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    if (done) {
      this.board.update((board) =>
        board ? withObjectPlacement(board, mapId, objectId, x, y, rotation) : board,
      );
    }
    this.markLocalDrag(objectId, done);
    this.sendToMap('object/move', { objectId, x, y, rotation, done });
  }

  /** GM only: name, picture, size, whether players may move it and whether they see it. */
  updateObject(command: UpdateObjectCommand): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const { objectId, ...fields } = command;
    this.updateObjects(mapId, (objects) =>
      objects.map((o) => (o.id === objectId ? { ...o, ...fields } : o)),
    );
    this.sendToMap('object/update', command);
  }

  /** GM only: restacks the shown map's objects; {@code topFirst} lists every one, the top one first. */
  reorderObjects(topFirst: string[]): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.board.update((board) => (board ? withObjectOrder(board, mapId, topFirst) : board));
    this.sendToMap('object/reorder', { objectIds: topFirst });
  }

  removeObject(objectId: string, undoId: string | null = null): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.updateObjects(mapId, (objects) => objects.filter((o) => o.id !== objectId));
    this.sendToMap('object/remove', { objectId, undoId });
  }

  /** The campaign's object pictures, for picking an existing picture for an object. */
  listObjectImages(): Promise<ImageInfo[]> {
    return firstValueFrom(this.api.sessionImages(this.requireSessionId(), 'OBJECT'));
  }

  private updateObjects(mapId: string, change: (objects: MapObject[]) => MapObject[]): void {
    this.board.update((board) =>
      board
        ? {
            ...board,
            maps: board.maps.map((m) =>
              m.id === mapId ? { ...m, objects: change(m.objects) } : m,
            ),
          }
        : board,
    );
  }

  /** The "Update FoW" button. */
  recalculateFog(): void {
    this.sendToMap('fog/recalculate');
  }

  /** The "Reset FoW" button forgets everything the players have explored. */
  resetExploration(): void {
    this.sendToMap('fog/reset');
  }

  addWall(
    kind: WallKind,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    id: string | null = null,
  ): void {
    this.sendToMap('wall/add', { id, kind, x1, y1, x2, y2, color });
  }

  /** Several segments of one kind in one message, so the server recalculates the fog once. */
  addWalls(kind: WallKind, segments: readonly WallSegment[], color: string): void {
    this.sendToMap('wall/add-many', { kind, segments, color });
  }

  toggleDoor(wallId: string): void {
    this.sendToMap('wall/toggle', { wallId });
  }

  /** Turns a secret door into an ordinary door that players can see. */
  revealSecretDoor(wallId: string): void {
    this.sendToMap('wall/reveal', { wallId });
  }

  removeWall(wallId: string, undoId: string | null = null): void {
    this.sendToMap('wall/remove', { wallId, undoId });
  }

  /** Erases the stretch of a plain wall around (x, y), between the walls crossing it. */
  eraseWallPiece(wallId: string, x: number, y: number, undoId: string | null = null): void {
    this.sendToMap('wall/erase-piece', { wallId, x, y, undoId });
  }

  /**
   * A link that brings a participant back as themselves (same PCs), on any device. It carries their secret, so it
   * should only be shared with that person. Anyone may make their own; the GM may make one for any guest. Each link
   * has a new secret: the participant's earlier links no longer work.
   */
  async rejoinLink(participant: Participant): Promise<string> {
    const sessionId = this.requireSessionId();
    const { rejoinKey, joinCode } = await firstValueFrom(
      this.api.rejoinKey(sessionId, participant.id),
    );
    const me = this.me();
    if (participant.id === me?.participantId) {
      // A new key every time (the server keeps only hashes): this browser keeps the new one, the old one is dead
      this.rejoinKeys.remember(joinCode, {
        rejoinKey,
        displayName: participant.displayName,
        role: me.role,
        sessionId,
      });
    }
    const query = new URLSearchParams({ key: rejoinKey, name: participant.displayName });
    return `${location.origin}/#/join/${joinCode}?${query.toString()}`;
  }

  /**
   * GM: puts the objects of a zip from the object generator page on the shown map, around (x, y), or in rows from
   * there as their top left corner ({@code fromCorner}).
   */
  async importObjects(file: File, x: number, y: number, fromCorner = false): Promise<number> {
    const sessionId = this.requireSessionId();
    const mapId = this.requireMapId();
    return (await firstValueFrom(this.api.importObjects(sessionId, mapId, file, x, y, fromCorner)))
      .added;
  }

  /** GM: where the shown map puts new PCs, NPCs and objects; null for the default area. */
  setPlacementAreas(areas: {
    pcArea: PlacementArea | null;
    npcArea: PlacementArea | null;
    objectArea: PlacementArea | null;
  }): void {
    this.sendToMap('placement-areas', areas);
  }

  /**
   * The campaign's copy of a picture from the image library for this use (an object, a token or a background), made
   * the first time it is used, described as the campaign image it now is.
   */
  async useLibraryImage(image: LibraryImage, type: ImageType): Promise<ImageInfo> {
    const sessionId = this.requireSessionId();
    const { imageId } = await firstValueFrom(this.api.useLibraryImage(sessionId, image.id, type));
    return {
      id: imageId,
      name: image.name,
      folder: 'Library',
      type,
      contentType: image.contentType,
      createdAt: new Date().toISOString(),
    };
  }

  async uploadImage(file: File, type: ImageType = 'TOKEN'): Promise<string> {
    const sessionId = this.requireSessionId();
    return (await firstValueFrom(this.api.uploadImage(sessionId, file, type))).imageId;
  }

  // ---- commands (GM and players) ----

  /**
   * Moves and turns a token and relays it; rotation is in degrees, clockwise. {@code done} persists it on the server.
   * Only where it ends up goes into the {@link board}: the board canvas shows a token being dragged or turned under
   * the pointer by itself, and putting each step into the board (as often as every 40 ms) had the page and the whole
   * board drawn again for every one of them.
   */
  moveToken(tokenId: string, x: number, y: number, rotation: number, done: boolean): void {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      return;
    }
    if (done) {
      this.board.update((board) =>
        board ? withTokenPosition(board, mapId, tokenId, x, y, rotation) : board,
      );
    }
    this.markLocalDrag(tokenId, done);
    this.sendToMap('token/move', { tokenId, x, y, rotation, done });
  }

  imageUrl(imageId: string, size?: number): string {
    return this.api.imageUrl(this.requireSessionId(), imageId, size);
  }

  /** GM only: removes a player and turns their tokens into GM tokens. */
  removeParticipant(participantId: string): void {
    this.send(`participant/${participantId}/remove`);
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
    this.send('gm-view/request');
  }

  /** The GM shares the map and view a player asked for; the server forwards it only if that map is revealed. */
  publishGmView(view: GmView): void {
    this.send('gm-view/publish', view);
  }

  // ---- dice ----

  /**
   * Rolls dice written like "2d6+1" on the server; the result arrives in {@link rolls}. A hidden roll is seen only
   * by the GM and the roller. With {@code forPcs} (GM only) the dice are rolled once for each PC on the shown map.
   */
  roll(notation: string, hidden: boolean, forPcs = false): void {
    this.send('roll', {
      notation,
      hidden,
      forPcs,
      mapId: forPcs ? this.activeMapId() : null,
      // The GM trying the players' dice in the player view: only game masters see the roll.
      preview: this.isGm() && this.viewAsPlayers(),
    });
  }

  /** Adds rolls to the log; the GM seeing the board as the players does not see hidden rolls. */
  private addRolls(rolls: readonly Roll[]): void {
    const hideHidden = this.isGm() && this.viewAsPlayers();
    this.rolls.update((current) => mergeRolls(current, rolls, hideHidden));
  }

  // ---- ping ----

  /** Points at a spot on the shown map for everybody. With {@code pull} the GM also moves everybody's view there. */
  ping(x: number, y: number, pull: boolean): void {
    this.sendToMap('ping', { x, y, pull: pull && this.seesAsGm() });
  }

  /** GM: renames the campaign. Rejects with the server's error when the name is not accepted. */
  async renameCampaign(name: string): Promise<void> {
    const saved = await firstValueFrom(this.api.renameSession(this.requireSessionId(), name));
    this.campaignRenamed(saved.name);
  }

  /** Shows the campaign's new name, whether this tab renamed it or the name came with an event. */
  private campaignRenamed(sessionName: string): void {
    this.board.update((board) => (board ? { ...board, sessionName } : board));
    this.me.update((me) => (me ? { ...me, sessionName } : me));
  }

  /** GM: saves the campaign's list of states. Rejects with the server's error when the list is not accepted. */
  async saveCampaignStates(states: CampaignState[]): Promise<void> {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const saved = await firstValueFrom(this.api.saveCampaignStates(sessionId, states));
    this.board.update((board) => (board ? { ...board, states: saved } : board));
  }

  async saveHitPoints(hitPoints: HitPoints): Promise<void> {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const saved = await firstValueFrom(this.api.saveHitPoints(sessionId, hitPoints));
    this.board.update((board) => (board ? { ...board, hitPoints: saved } : board));
  }

  /** GM: the campaign's stats with how many sheets have a value for each. */
  loadCampaignStats(): Promise<{ stats: CampaignStat[]; sheetCounts: Record<string, number> }> {
    return firstValueFrom(this.api.campaignStats(this.requireSessionId()));
  }

  /** GM: saves the campaign's list of stats. Rejects with the server's error when the list is not accepted. */
  async saveCampaignStats(
    stats: CampaignStat[],
    statModifierStyle?: StatModifierStyle,
    derivedValues?: DerivedValue[],
    tablesProjectIds?: string[],
  ): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveCampaignStats(
        this.requireSessionId(),
        stats,
        statModifierStyle,
        derivedValues,
        tablesProjectIds,
      ),
    );
    this.board.update((board) =>
      board
        ? {
            ...board,
            stats: saved,
            statModifierStyle: statModifierStyle ?? board.statModifierStyle,
            derivedValues: derivedValues ?? board.derivedValues,
            tablesProjectIds: derivedValues ? (tablesProjectIds ?? []) : board.tablesProjectIds,
          }
        : board,
    );
  }

  /**
   * GM: saves the campaign's list of skills, and whether experience is tracked (undefined: as it is). Rejects with the
   * server's error when the list is not accepted.
   */
  async saveCampaignSkills(skills: CampaignSkill[], trackExperience?: boolean): Promise<void> {
    const saved = await firstValueFrom(
      this.api.saveCampaignSkills(this.requireSessionId(), skills, trackExperience),
    );
    this.board.update((board) =>
      board
        ? { ...board, skills: saved, trackExperience: trackExperience ?? board.trackExperience }
        : board,
    );
  }

  /**
   * Loads every sheet the viewer may see into {@link sheets}, unless they were loaded already while all of
   * {@code tokenIds} existed: a newer token (added, copied, imported) may have a sheet not loaded yet.
   */
  ensureSheets(tokenIds: readonly string[]): Promise<void> {
    const known = this.sheetsLoadedFor;
    if (this.sheetsLoading || (known && tokenIds.every((id) => known.has(id)))) {
      return this.sheetsLoading ?? Promise.resolve();
    }
    const sessionId = this.requireSessionId();
    const generation = this.sheetsGeneration;
    const loadedFor = new Set(this.board()?.maps.flatMap((m) => m.tokens.map((t) => t.id)) ?? []);
    tokenIds.forEach((id) => loadedFor.add(id));
    const loading: Promise<void> = firstValueFrom(this.api.sheets(sessionId))
      .then((sheets) => {
        if (generation === this.sheetsGeneration && this.me()?.sessionId === sessionId) {
          this.sheets.set(sheets);
          this.sheetsLoadedFor = loadedFor;
        }
      })
      .catch(() => {
        // Searching sheets is a convenience; without them the list just shows no values.
      })
      .finally(() => {
        if (this.sheetsLoading === loading) {
          this.sheetsLoading = null;
        }
      });
    this.sheetsLoading = loading;
    return loading;
  }

  private resetSheets(): void {
    this.sheetsGeneration++;
    this.sheetsLoading = null;
    this.sheets.set([]);
    this.sheetsLoadedFor = null;
  }

  loadSheet(tokenId: string): Promise<CharacterSheet> {
    return firstValueFrom(this.api.sheet(this.requireSessionId(), tokenId));
  }

  /** Replaces the sheet of a token's character with one from a sheet file; rejects with the server's error. */
  uploadSheet(tokenId: string, sheet: SheetInput): Promise<CharacterSheet> {
    return firstValueFrom(this.api.uploadSheet(this.requireSessionId(), tokenId, sheet));
  }

  setExperience(tokenId: string, skill: string, experience: number): Promise<CharacterSheet> {
    return firstValueFrom(
      this.api.setExperience(this.requireSessionId(), tokenId, skill, experience),
    );
  }

  /** Sets the temporary modifier of one of the stats of a token's character; rejects with the server's error. */
  async setStatModifier(
    tokenId: string,
    statId: string,
    modifier: number,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.setStatModifier(this.requireSessionId(), tokenId, statId, modifier),
    );
    this.sheetChanged(sheet);
    return sheet;
  }

  /** GM: saves the campaign's library of gear. Rejects with the server's error when it is not accepted. */
  async saveCampaignGear(gear: Gear[]): Promise<void> {
    const saved = await firstValueFrom(this.api.saveCampaignGear(this.requireSessionId(), gear));
    this.board.update((board) => (board ? { ...board, gear: saved } : board));
  }

  /** Turns a piece of the gear on a token's character's sheet on or off; rejects with the server's error. */
  async setSheetGearActive(
    tokenId: string,
    gearId: string,
    active: boolean,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.setSheetGear(this.requireSessionId(), tokenId, { gearId, active }),
    );
    this.sheetChanged(sheet);
    return sheet;
  }

  /**
   * Sets what is left of the durability of a weapon on a token's character's sheet (kept from 0 to its max); rejects
   * with the server's error.
   */
  async setSheetWeaponDurability(
    tokenId: string,
    gearId: string,
    durability: number,
  ): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.setSheetGear(this.requireSessionId(), tokenId, { gearId, durability }),
    );
    this.sheetChanged(sheet);
    return sheet;
  }

  /** GM: grants the experience held in the skills of a token's character; rejects with the server's error. */
  async grantHeldExperience(tokenId: string): Promise<CharacterSheet> {
    const sheet = await firstValueFrom(
      this.api.grantHeldExperience(this.requireSessionId(), tokenId),
    );
    this.sheetChanged(sheet);
    return sheet;
  }

  /** GM: grants the experience held on every sheet; resolves to how many characters had some. */
  grantAllHeldExperience(): Promise<number> {
    return firstValueFrom(this.api.grantAllHeldExperience(this.requireSessionId()));
  }

  /**
   * Adds experience (negative: takes some away) to a skill of a token's character, held when the GM gives it; says
   * so when it fails.
   */
  async addExperience(tokenId: string, skill: string, add: number): Promise<void> {
    try {
      this.sheetChanged(
        await firstValueFrom(this.api.addExperience(this.requireSessionId(), tokenId, skill, add)),
      );
    } catch {
      this.lastError.set(`Could not change the experience in ${skill}.`);
    }
  }

  setCurrentHp(
    tokenId: string,
    locationId: string | null,
    current: number,
  ): Promise<CharacterSheet> {
    return firstValueFrom(
      this.api.setCurrentHp(this.requireSessionId(), tokenId, locationId, current),
    );
  }

  dismissError(): void {
    this.lastError.set(null);
  }

  // ---- internals ----

  /** Whether a new map is one this tab asked for (and takes that ask). */
  private askedForMap(): boolean {
    const now = Date.now();
    this.mapsAsked = this.mapsAsked.filter((at) => now - at < MAP_ASK_MS);
    return this.mapsAsked.shift() !== undefined;
  }

  private async sync(): Promise<void> {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const generation = ++this.syncGeneration;
    this.syncing = true;
    this.syncQueued = false; // this load starts after the asks so far, so it answers them
    this.buffer = [];
    try {
      const snapshot = await firstValueFrom(
        this.api.board(sessionId, this.isGm() && this.viewAsPlayers()),
      );
      if (generation !== this.syncGeneration) {
        return; // a newer load is under way, e.g., for the other view
      }
      const replay = this.buffer ?? [];
      this.buffer = null;
      let unknownMap = false;
      const board = replay.reduce<BoardState>((state, event) => {
        unknownMap = unknownMap || needsSync(state, event);
        return applyEvent(state, event);
      }, snapshot);
      this.syncFailures = 0;
      this.syncing = false;
      this.board.set(board);
      this.addRolls(snapshot.rolls ?? []);
      if (unknownMap || this.syncQueued) {
        // A map was revealed while loading, and the snapshot predates it; or the board was asked for again meanwhile.
        void this.sync();
      }
    } catch (e) {
      if (generation !== this.syncGeneration) {
        return;
      }
      this.buffer = null;
      // Asks that came while this load failed are answered by the next try, not by one more at once.
      this.syncing = false;
      this.syncQueued = false;
      // The connection may well stay up (the server answered with an error, or not at all), so nothing else would load
      // the board again: try again after a pause that grows, unless something newer loads it first. A refusal (no
      // longer in the campaign, say) is not tried again.
      const failed = apiError(e);
      const passing = !failed || failed.unreachable || failed.status >= 500;
      if (!passing) {
        this.lastError.set('Could not load the board.');
        return;
      }
      this.lastError.set('Could not load the board. Trying again...');
      const pause = Math.min(SYNC_RETRY_MAX_MS, SYNC_RETRY_MS * 2 ** this.syncFailures++);
      setTimeout(() => {
        if (
          generation === this.syncGeneration &&
          this.me()?.sessionId === sessionId &&
          this.connection() === 'connected'
        ) {
          void this.sync();
        }
      }, pause);
    }
  }

  /**
   * Loads the board again, unless a load is already under way: then exactly one more follows it, however often this is
   * called meanwhile. A burst of rejected commands so makes at most two loads rather than one each. For a load that
   * must start now (the other view, a new connection) call {@link sync}, which drops the answer of the one under way.
   */
  private requestSync(): void {
    if (this.syncing) {
      this.syncQueued = true;
    } else {
      void this.sync();
    }
  }

  private sheetChanged(sheet: CharacterSheet): void {
    this.changedSheet.set(sheet);
    if (this.sheetsLoadedFor) {
      this.sheets.update((all) => [
        ...all.filter((s) => s.characterId !== sheet.characterId),
        sheet,
      ]);
    }
  }

  private onEvent(event: BoardEvent, source: EventSource): void {
    if (event.type === 'SHEET_CHANGED') {
      if (event.sheet) {
        this.sheetChanged(event.sheet);
      }
      return;
    }
    if (event.type === 'ROLLED') {
      // The GM gets a public roll on both board topics; the log takes each roll once.
      if (event.roll) {
        this.addRolls([event.roll]);
      }
      return;
    }
    if (event.type === 'GM_VIEW_REQUEST') {
      this.gmViewRequested.update((n) => n + 1); // the GM is asked where they are looking
      return;
    }
    if (event.type === 'GM_VIEW') {
      if (!this.isGm() && event.gmView) {
        this.gmViews.next(event.gmView); // a player may now jump to the GM's view
      }
      return;
    }
    // The GM listens to both board topics; only the one for the view being shown counts.
    if (source !== 'private' && source !== (this.seesAsGm() ? 'gm' : 'players')) {
      return;
    }
    if (event.type === 'PING') {
      if (event.mapId && event.ping) {
        this.pings.next({ mapId: event.mapId, ping: event.ping });
      }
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
    if (event.type === 'OBJECT_MOVED' && event.object && this.localDrags.has(event.object.id)) {
      if (event.settled) {
        this.clearLocalDrag(event.object.id);
      } else {
        return;
      }
    }
    if (event.type === 'MAP_ADDED' && event.map && this.seesAsGm() && this.askedForMap()) {
      this.showMap(event.map.id); // this GM wants to work on the map they just added
    }
    if (event.type === 'NOTE_UPDATED' && event.note && this.noteEditWaiting(event)) {
      return; // an older text of ours (or another GM's) that the text waiting to be sent from here replaces
    }
    const board = this.board();
    if (board && needsSync(board, event) && !this.seesAsGm()) {
      void this.sync(); // the GM revealed a map: its content comes with a snapshot
      return;
    }
    // Turning fog on or off changes which walls a player may see, and the fog update does not carry that change,
    // so reload the map's content from a snapshot.
    if (event.type === 'MAP_UPDATED' && event.map && !this.seesAsGm()) {
      const known = board?.maps.find((m) => m.id === event.map!.id);
      if (known && known.fogEnabled !== event.map.fogEnabled) {
        void this.sync();
        return;
      }
    }
    if (event.type === 'SESSION_RENAMED' && event.sessionName) {
      this.campaignRenamed(event.sessionName);
      return;
    }
    this.noteFirstJoin(event, board);
    this.board.update((current) => (current ? applyEvent(current, event) : current));
  }

  /** GM: a player the board has not seen before joined; see {@link newPlayers}. */
  private noteFirstJoin(event: BoardEvent, board: BoardState | null): void {
    const joined = event.participant;
    if (
      event.type !== 'PARTICIPANT_JOINED' ||
      !joined ||
      !board ||
      !this.isGm() ||
      joined.role !== 'PLAYER' ||
      board.participants.some((p) => p.id === joined.id)
    ) {
      return;
    }
    this.newPlayers.update((list) => [...list, joined]);
  }

  /** GM: the notice about a new player is done with (a PC given, or put away). */
  forgetNewPlayer(participantId: string): void {
    this.newPlayers.update((list) => list.filter((p) => p.id !== participantId));
  }

  private onServerError(error: ServerError): void {
    this.lastError.set(error.message);
    this.requestSync(); // our optimistic state may be wrong, e.g., a rejected move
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

  /**
   * For controls that change continuously: the first value goes out at once, later ones at most every {@code ms}
   * (100 ms unless given), always ending with the last one. Each goes to the map shown when it was set, also when it
   * goes out later after the GM switched to another map. With an {@code item} (a note, say) each item has its own
   * pause, so a change of one is not held up by, or sent in place of, a change of another.
   */
  private sendThrottled(
    destination: string,
    payload: unknown,
    mapId: string | undefined = this.activeMap()?.id,
    options: { item?: string; ms?: number } = {},
  ): void {
    if (!mapId) {
      return;
    }
    const path = `map/${mapId}/${destination}`;
    const key = options.item ? `${path}/${options.item}` : path;
    const state = this.throttles.get(key);
    if (state) {
      state.pending = payload;
      state.hasPending = true;
      return;
    }
    this.send(path, payload);
    const entry: Throttle = {
      path,
      pending: undefined,
      hasPending: false,
      timer: setTimeout(() => {
        this.throttles.delete(key);
        if (entry.hasPending) {
          this.sendThrottled(destination, entry.pending, mapId, options);
        }
      }, options.ms ?? THROTTLE_MS),
    };
    this.throttles.set(key, entry);
  }

  /**
   * Sends at once what is waiting for the pause between sends to end, for the throttle keys that match (every one
   * when none is given). The next value for them goes out at once again.
   */
  private flushThrottled(matches: (key: string) => boolean = () => true): void {
    for (const [key, entry] of this.throttles) {
      if (matches(key)) {
        clearTimeout(entry.timer);
        this.throttles.delete(key);
        if (entry.hasPending) {
          this.send(entry.path, entry.pending);
        }
      }
    }
  }

  /** Whether a change of the event's note made here is waiting to be sent (see {@link updateNote}). */
  private noteEditWaiting(event: BoardEvent): boolean {
    const key = `map/${event.mapId}/note/update/${event.note?.id}`;
    return this.throttles.get(key)?.hasPending ?? false;
  }

  /**
   * Sends a command, or says it was not saved when the connection is down: the board may already show the change, and
   * the snapshot loaded on reconnecting puts it back as the server has it.
   */
  private send(path: string, body?: unknown): void {
    if (!this.socket.send(path, body)) {
      this.lastError.set(NOT_SENT);
    }
  }

  private sendToMap(path: string, body: unknown = {}, mapId = this.activeMap()?.id): void {
    if (mapId) {
      this.send(`map/${mapId}/${path}`, body);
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

/** A destination sent to at most every so often; see {@code BoardStore.sendThrottled}. */
interface Throttle {
  /** Where the values go. */
  path: string;
  /** The last value set since the latest send, when {@link hasPending}. */
  pending: unknown;
  hasPending: boolean;
  /** Ends the pause after the latest send. */
  timer: ReturnType<typeof setTimeout>;
}

/** Per browser tab, so a reload keeps the GM in the view they were in. */
const VIEW_AS_PLAYERS_KEY = 'rrpg.viewAsPlayers';

function loadViewAsPlayers(sessionId: string): boolean {
  return readString(VIEW_AS_PLAYERS_KEY, 'session') === sessionId;
}

function saveViewAsPlayers(sessionId: string, on: boolean): void {
  if (on) {
    write(VIEW_AS_PLAYERS_KEY, sessionId, 'session');
  } else {
    remove(VIEW_AS_PLAYERS_KEY, 'session');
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
