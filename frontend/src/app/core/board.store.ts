import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom, Observable, Subject } from 'rxjs';
import { apiError } from './api-error';
import { AuthApiService } from './auth-api.service';
import { CampaignApiService } from './campaign-api.service';
import { LimitsService } from './limits';
import { SheetApiService } from './sheet-api.service';
import { loadShownMap, saveShownMap } from './shown-map';
import { readString, remove, write } from './storage';
import {
  applyEvent,
  BoardState,
  Campaign,
  campaignOf,
  needsSync,
  sameCampaign,
} from './board-state';
import {
  BoardSocketService,
  CAMPAIGN_DELETED_REASON,
  EventSource,
  LEFT_REASON,
} from './board-socket.service';
import {
  changedByOthers,
  isSaved,
  MissingText,
  OwnTexts,
  ownTexts,
  SentTexts,
  Unnamed,
  withoutEmptied,
} from './sent-texts';
import { RejoinKeysService } from './rejoin-keys.service';
import { mergeRolls } from './rolls';
import { steadyInterval } from './steady-timer';
import { setTabParticipant } from './tab-login';
import { NoticeService } from '../ui/notices';
import { UnsavedWork } from '../ui/unsaved-work';
import {
  AddedReply,
  AddedThing,
  BoardEvent,
  CharacterSheet,
  GmView,
  Handout,
  LightOut,
  Measure,
  AreaTemplate,
  Ping,
  MapState,
  OthersDrag,
  Participant,
  Roll,
  SafetyCard,
  Saving,
  SafetyCardChange,
  ServerError,
  SessionInfo,
  StairsTaken,
  Token,
} from './models';

/** How long incoming in-flight updates of a token are ignored after the local user stopped dragging it. */
const DRAG_GRACE_MS = 3000;
/** How far, in board pixels, the server may put a token from where this tab let it go before a wall is said to have stopped it. */
const STOPPED_DISTANCE = 0.5;
/**
 * How long a drag by someone else is remembered without a step of it (its start, for the distance it went to show):
 * they may hold the token still a while, but one whose drop never comes (they left) goes.
 */
export const OTHERS_DRAG_MS = 15_000;
/** Slider-like controls send at most this often, but always the last value. */
const THROTTLE_MS = 100;
/** How long after the last key a text typed in a window is saved, when its field is not left before that. */
export const TYPING_PAUSE_MS = 10_000;
/** The pause before trying a failed board load again, doubling with each failure up to the longest. */
const SYNC_RETRY_MS = 1000;
/** How long after a change on a hidden map the GM sees as the players the board is loaded again. */
const HIDDEN_MAP_RELOAD_MS = 150;
const SYNC_RETRY_MAX_MS = 30_000;
/** How long an ask for a new map waits for it to arrive. */
const MAP_ASK_MS = 10_000;
/** How many of the rolls that arrived as they were made the store remembers; more than can come between two renders. */
const LIVE_ROLLS_KEPT = 20;
/** Said when what was typed in a window could not be saved. */
const TEXT_NOT_SAVED =
  'What you typed is not saved: the board is away. Its window has a Save button for when it is back.';
/** Said when a thing is to be shown to the players with a text that is not saved. */
const SAVE_FIRST = 'Save or discard what you typed in it first.';
/** Said when the thing typed in was deleted, by another GM. */
const TEXT_DELETED = 'What you typed last was not saved: it was deleted meanwhile.';
/** Said when the connection dropped and the thing typed in is not there after it. */
const TEXT_GONE = 'What you typed last may not have been saved: what it was in is no longer there.';
/** Said when a click could not be sent while the board is loaded. */
const NOT_LOADED =
  'The board is loading: that change was not saved. Make it again once it is here.';
/** Said when a change could not be sent: the connection is down. */
const NOT_SENT = 'Not connected: that change was not saved. Make it again once the board is back.';

/** How many commands to add things may wait for their answer (see {@link BoardStore.whenAdded}). */
const MAX_WAITING_FOR_ADDED = 100;

/** Where a token was let go, and whether the GM who let it go had walls stop it. */
interface SentDrop {
  x: number;
  y: number;
  wallsStop?: boolean;
}

/** The game is saved, as it is but for an outage. */
const SAVED: Saving = { unsavedSince: null, savedAgainAt: null };

/**
 * The board of the campaign this tab is in, as the server last told it: the session, the maps and what is on them,
 * the people, rolls and sheets. It keeps the connection, loads the board, applies what the server sends, and holds
 * what a change made here shows at once. The commands that change the board are in core/commands, one service per
 * area (tokens, maps, walls...); they send through {@link send}, {@link sendToMap} and {@link sendThrottled} here.
 */
@Injectable({ providedIn: 'root' })
export class BoardStore {
  private readonly authApi = inject(AuthApiService);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly sheetApi = inject(SheetApiService);
  private readonly socket = inject(BoardSocketService);
  /** What waits for the answer to a command to add things, by its request id, oldest first. */
  private readonly waitingForAdded = new Map<string, (things: AddedThing[]) => void>();
  private readonly rejoinKeys = inject(RejoinKeysService);
  private readonly limits = inject(LimitsService);
  private readonly notices = inject(NoticeService);

  readonly me = signal<SessionInfo | null>(null);
  readonly board = signal<BoardState | null>(null);
  private readonly staying = signal<string | null>(null);
  /**
   * What went wrong that stays over the board until dismissed, as it asks the viewer to act: the board cannot be loaded,
   * or the viewer is no longer in the campaign. Other errors come and go as notices ({@link showError}), beside it.
   */
  readonly stayingError = this.staying.asReadonly();
  private readonly newestError = signal<{ readonly text: string } | null>(null);
  /**
   * The newest error told by {@link showError}, a new object each time (the same words again too): for what wants to
   * know whether something went wrong since it acted, as the server refusing what it sent.
   */
  readonly latestError = this.newestError.asReadonly();
  /** Whether the staying error is that the board could not be loaded, which a load that works takes away. */
  private stayingForLoad = false;
  readonly connection = this.socket.state;

  /**
   * Bumped when a player asks the GM where they are looking; the page responds with the canvas view, and sets it back
   * to 0 so a board page made later (after Settings, say) does not answer an old ask.
   */
  readonly gmViewRequested = signal(0);
  /** Counts the changes of the campaign's Discord channel told the GM, so what shows it loads it again. */
  readonly discordChanged = signal(0);
  /** Counts the changes of the campaign's planned sessions, so what shows them loads them again. */
  readonly scheduleChanged = signal(0);
  /** GM: whether the game is saved, as the server last said. */
  readonly saving = signal<Saving>(SAVED);
  /** Whether the server told of the saving while the board was being loaded, which is newer than what comes with it. */
  private savingTold = false;
  /** Counts the deletions (and Undos) in the campaign's logs, so what shows its past sessions loads them again. */
  readonly logsChanged = signal(0);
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
  /**
   * The ids of the rolls that arrived as they were made, newest last (at most {@link LIVE_ROLLS_KEPT}), so the dice log
   * can make each one stand out, also one that came up as the roll before; not those the board loads with the log.
   */
  readonly liveRolls = signal<readonly string[]>([]);
  /**
   * The ids of this tab's rolls the server did not make, newest last (at most {@link LIVE_ROLLS_KEPT}), for what waits
   * for a roll to come back; not those sent without an id.
   */
  readonly refusedRolls = signal<readonly string[]>([]);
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
  private readonly notes = new Subject<Roll>();
  /**
   * The Dice log's lines that are no rolls as they arrive, new or with a change gone on them: changes to resources
   * everyone sees, and rests.
   */
  readonly incomingNote: Observable<Roll> = this.notes.asObservable();
  private readonly burntOut = new Subject<LightOut[]>();
  /** The lights tokens carried that burnt out as the in-game time moved on, as they go out, on any map. */
  readonly lightsOut: Observable<LightOut[]> = this.burntOut.asObservable();
  private readonly opened = new Subject<Handout>();
  /**
   * Each handout the GM opens on the players' screens, as it comes: for a player one they may read, to open; for the
   * GM, one they or another GM opened. An event, so a board page made later opens nothing old.
   */
  readonly openedHandouts: Observable<Handout> = this.opened.asObservable();
  private readonly safety = new Subject<SafetyCardChange>();
  /**
   * The safety cards as the board tells of them: those open when it is loaded, each one played (or played again), and
   * each a GM got. An event, as a ping is; SafetyCardService keeps what shows, starting from {@link openSafetyCards}.
   */
  readonly safetyCardChanges: Observable<SafetyCardChange> = this.safety.asObservable();
  /**
   * The safety cards open now, as the server told: those the board was loaded with and those played since, but none a
   * GM got. SafetyCardService, which loads with the first page that shows cards, starts from them.
   */
  readonly openSafetyCards = signal<readonly SafetyCard[]>([]);
  private readonly measures = new Subject<{ mapId: string; measure: Measure }>();
  /** Each word of a measure with the ruler on any map, as it comes (the viewer's own too); the page shows the others'. */
  readonly incomingMeasure: Observable<{ mapId: string; measure: Measure }> =
    this.measures.asObservable();
  private readonly settled = new Subject<SettledMove>();
  /**
   * Each PC or NPC put down on any map, once the board has it there: those the viewer let go of too, when the server has
   * said where they landed.
   */
  readonly settledMoves: Observable<SettledMove> = this.settled.asObservable();
  private readonly untagged = new Subject<UntaggedStairs>();
  /** GM: each time stairs come onto a map without a tag that others there have already. */
  readonly untaggedStairs: Observable<UntaggedStairs> = this.untagged.asObservable();
  private readonly templates = new Subject<{ mapId: string; template: AreaTemplate }>();
  /** Each word of an area template on any map, as it comes (the viewer's own too); the page shows the others'. */
  readonly incomingTemplate: Observable<{ mapId: string; template: AreaTemplate }> =
    this.templates.asObservable();
  /**
   * The tokens others are dragging now, by id: where each stood when its drag started, and the waypoints a player's
   * drag goes by, so the way it takes and the distance it went show to everybody who sees the drag. A drag goes from
   * here with its drop, or after {@link OTHERS_DRAG_MS} without a step.
   */
  readonly othersDrags = signal<ReadonlyMap<string, OthersDrag>>(new Map());
  private readonly othersDragTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Per destination (and item, such as a note): a send happened recently, and what is waiting to be sent when the
   * pause is over. See {@link sendThrottled}.
   */
  private readonly throttles = new Map<string, Throttle>();
  /** Edits made in windows and not yet saved, by the key their change is throttled under. See {@link holdTyped}. */
  private readonly typed = new Map<string, Typed & { timer: ReturnType<typeof setTimeout> }>();
  /**
   * What was typed while the board was away, by the same keys. It is saved only when the GM says so, having seen the
   * board as it is now: another GM may have shown the thing to the players meanwhile. See {@link saveUnsaved}.
   */
  private readonly unsaved = signal<ReadonlyMap<string, Unsaved>>(new Map());
  /** The ids of the things with a text that is not saved, for the lists to mark. */
  readonly unsavedIds = computed<ReadonlySet<string>>(
    () => new Set(this.seesAsGm() ? [...this.unsaved().values()].map(({ of }) => of.what.id) : []),
  );
  /** The texts sent and not yet heard back, which are lost when the connection was dead already. */
  private readonly sentTexts = new SentTexts<EditOf<object>>();
  /** The connection is a new one, and {@link sentTexts} not yet compared with the board loaded over it. */
  private sentUnchecked = false;
  /** Counts the changes of {@link typed} and {@link sentTexts}. */
  private readonly heldVersion = signal(0);
  private readonly held = computed(() => {
    this.heldVersion();
    const held: Map<string, object> = this.sentTexts.held();
    for (const [key, { edit }] of this.typed) {
      held.set(key, { ...held.get(key), ...edit });
    }
    return held;
  });
  /** Lost and refused texts the GM discarded, which may have been only late. */
  private readonly discarded = new Map<string, Unsaved>();
  private readonly lost = new Subject<readonly LostText[]>();
  /** The texts a dropped connection lost, as the board is back; each is {@link unsavedOf} its thing. */
  readonly lostTexts = this.lost.asObservable();
  private readonly late = new Subject<LostText>();
  /** A lost text the GM discarded was only late, and is saved after all. */
  readonly lateTexts = this.late.asObservable();
  /** The board is the one of this connection and this view, rather than one from before. */
  private readonly boardFresh = signal(false);
  private readonly loadedAsGm = signal(false);
  /**
   * The board was loaded as the GM sees it, with the texts only for the GM. Until it is, as the Player view is left,
   * the GM's windows are not shown: on the players' board they would lack those texts.
   */
  readonly boardOfGm = this.loadedAsGm.asReadonly();
  /** Whether the GM's texts can be saved: the board here is the GM's, and as the server has it now. */
  readonly maySaveTexts = computed(
    () => this.connection() === 'connected' && this.seesAsGm() && this.boardFresh(),
  );

  /**
   * Whether the board here is the one its user works on, a GM's own or a player's, as the server has it, with no load
   * of it under way, during which what others change waits; not while a GM looks at the players' (Player view). Asked
   * before a whole thing of the board is sent back after a wait: what has changed since would be undone. It says
   * nothing of whose board it is: whoever needs the GM asks {@link seesAsGm}.
   */
  boardIsCurrent(): boolean {
    return (
      this.connection() === 'connected' &&
      !this.viewAsPlayers() &&
      this.boardFresh() &&
      !this.syncing
    );
  }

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

  /**
   * In the player view: the map the GM was on when switching to it, shown as the players would get it even if it is
   * hidden from them.
   */
  private viewedMapId: string | null = null;
  private viewedMapReload: ReturnType<typeof setTimeout> | undefined;

  /** A map to show once it is known here, see {@link openMap}. */
  private opening: string | null = null;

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
  /**
   * The tokens, objects and notes this tab is moving, by id: until when the local position wins over what comes from
   * the server, and how many settled moves (drops, turns) of it were sent and have not come back yet.
   */
  private readonly localDrags = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; settling: number }
  >();
  /** Where this tab last let a token go, until the server says where it put it: a wall may have stopped it sooner. */
  private readonly sentDrops = new Map<string, SentDrop>();

  /** How often the browser tells the server it is still here, so others see a live presence indicator. */
  private static readonly PING_INTERVAL_MS = 5000;
  /** Stops the heartbeat, while there is one. */
  private stopPinging: (() => void) | null = null;

  /**
   * How often an open board uses the browser's login, which ends after 12 hours unused: what goes over the connection
   * does not count, so without this the board would stay connected with a login that no longer is.
   */
  private static readonly LOGIN_INTERVAL_MS = 60 * 60_000;
  /** How soon it is used again when the server could not say whether there still is one. */
  private static readonly LOGIN_RETRY_MS = 5 * 60_000;
  /** How old the last use may be when the board is shown again: whoever looks at it then may be somebody else. */
  private static readonly LOGIN_FRESH_MS = 60_000;
  /** When this board used the login last (entering counts). */
  private loginUsedAt = 0;

  constructor() {
    const anyUnsaved = computed(() => this.unsaved().size > 0);
    inject(DestroyRef).onDestroy(inject(UnsavedWork).trackDrafts(anyUnsaved));
    effect((onCleanup) => {
      if (anyUnsaved()) {
        const ask = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', ask);
        onCleanup(() => window.removeEventListener('beforeunload', ask));
      }
    });
    // A text that was only late, or is what another GM wrote too, leaves nothing to save. That is looked at as the texts
    // on the board change, not as it is typed in: a text may be like the saved one on the way to another, the GM's to save.
    let compared = new Map<string, object | undefined>();
    effect(() => {
      const board = this.board();
      if (board && this.maySaveTexts()) {
        const before = compared;
        const unsaved = untracked(this.unsaved);
        compared = new Map([...unsaved].map(([key, { of }]) => [key, of.on(board)]));
        for (const [key, { edit, of }] of unsaved) {
          const thing = compared.get(key);
          if (isOn(thing, edit, of) && !isOn(before.get(key), pickFrom(thing!, edit), of)) {
            untracked(() => this.letGo(key));
          }
        }
      }
    });
    effect(() => {
      const board = this.board();
      if (board && this.maySaveTexts()) {
        const gone = [...this.unsaved()].filter(([, { of }]) => !of.on(board));
        untracked(() => gone.forEach(([key]) => this.forgetDeleted(key)));
      }
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityChanged);
      window.addEventListener('pagehide', this.pageLeft);
      inject(DestroyRef).onDestroy(() => {
        document.removeEventListener('visibilitychange', this.visibilityChanged);
        window.removeEventListener('pagehide', this.pageLeft);
      });
    }
  }

  /** Restores the login after a page reload. Resolves false when there is no valid session. */
  async restore(): Promise<boolean> {
    if (this.me()) {
      return true;
    }
    try {
      this.enter(await firstValueFrom(this.authApi.me()));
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
    if (this.me()?.participantId !== info.participantId || info.role !== 'GM') {
      this.forgetTyped();
    }
    this.boardAway();
    setTabParticipant(info.participantId);
    if (this.me()?.sessionId !== info.sessionId) {
      this.newPlayers.set([]); // they joined the campaign this tab was in before
    }
    this.me.set(info);
    this.board.set(null);
    this.safetyChanged({ type: 'reset' });
    this.saving.set(SAVED);
    this.forgetOthersDrags();
    this.rolls.set([]);
    this.liveRolls.set([]);
    this.resetSheets();
    this.selectedMapId.set(loadShownMap(info.sessionId));
    this.viewAsPlayers.set(info.role === 'GM' && loadViewAsPlayers(info.sessionId));
    this.viewMap(this.viewAsPlayers() ? this.selectedMapId() : null);
    this.buffer = [];
    this.dismissStayingError();
    this.socket.connect(info.sessionId, info.participantId, info.role === 'GM', {
      onConnected: () => {
        this.boardAway();
        this.sentUnchecked = true;
        this.heartbeat(); // announce presence at once, then keep the heartbeat going
        void this.sync();
      },
      onEvent: (event, source) => this.onEvent(event, source),
      onError: (error) => this.onServerError(error),
      onAdded: (reply) => this.onAdded(reply),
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
      stillIn = (await firstValueFrom(this.authApi.me())).sessionId === sessionId;
    } catch {
      stillIn = false;
    }
    if (this.me()?.sessionId !== sessionId) {
      return; // this tab left or switched campaign meanwhile
    }
    if (stillIn) {
      this.showError(message);
      return;
    }
    this.noLongerIn(message);
  }

  /** Ends the board of a tab that is no longer in the campaign, and says why. */
  private noLongerIn(message: string | null): void {
    this.forgetTyped();
    this.stopHeartbeat();
    this.socket.disconnect();
    this.showLastingError(
      message === CAMPAIGN_DELETED_REASON
        ? 'This campaign has been deleted. If the Game Master restores it, reload this page to come back.'
        : message === LEFT_REASON
          ? 'You have left this campaign.'
          : 'You are no longer in this campaign. Reload the page to join again.',
    );
  }

  /** The owner made this participant GM or player: enters again as they are now, on a connection for that role. */
  private async onRoleChanged(sessionId: string): Promise<void> {
    try {
      const info = await firstValueFrom(this.authApi.me());
      if (this.me()?.sessionId === sessionId && info.sessionId === sessionId) {
        this.enter(info);
      }
    } catch {
      // The connection keeps retrying; a reload sorts it out.
    }
  }

  /** A GM enters their campaign as a player (only player rights), or back as GM. */
  async enterAs(asPlayer: boolean): Promise<void> {
    const me = this.me();
    if (me) {
      this.enter(await firstValueFrom(this.authApi.enterLogin(me.participantId, asPlayer)));
    }
  }

  /**
   * Takes this tab off the board, for the home page. Nothing else ends: the browser stays logged in to the campaign,
   * whose row on the home page brings the viewer back.
   */
  goHome(): void {
    this.closeBoard();
    setTabParticipant(null);
  }

  /**
   * Makes this browser forget who the viewer was in the campaign, for a guest on a shared computer: it logs out and
   * loses the key that brings them back when they type the code again. They stay in the campaign.
   */
  async forgetMe(): Promise<void> {
    const left = this.me()?.sessionId;
    if (left) {
      this.rejoinKeys.forgetSession(left);
    }
    this.closeBoard();
    try {
      await firstValueFrom(this.authApi.logout());
    } catch {
      this.notices.error(
        'This computer may still remember you here. Enter the campaign and choose Forget me again.',
      );
    }
    setTabParticipant(null);
  }

  /** Closes the connection and forgets what this tab showed of the campaign. */
  private closeBoard(): void {
    this.flushThrottled(); // what was typed last still goes out before the connection closes
    this.forgetTyped();
    this.stopHeartbeat();
    this.socket.disconnect();
    this.me.set(null);
    this.newPlayers.set([]);
    this.board.set(null);
    this.safetyChanged({ type: 'reset' });
    this.saving.set(SAVED);
    this.forgetOthersDrags();
    this.rolls.set([]);
    this.liveRolls.set([]);
    this.resetSheets();
    this.viewAsPlayers.set(false);
    this.viewMap(null);
  }

  /** GM only: switches between the GM's board and the board exactly as the players get it. */
  setViewAsPlayers(on: boolean): void {
    const me = this.me();
    if (me?.role !== 'GM' || this.viewAsPlayers() === on) {
      return;
    }
    this.flushThrottled(); // what was typed is saved into the GM's board, before the players' takes its place
    const shown = this.activeMapId();
    if (on && shown) {
      this.showMap(shown); // stays shown, also when it was only the first of the GM's maps
    }
    this.viewMap(on ? shown : null);
    this.viewAsPlayers.set(on);
    this.boardAway();
    saveViewAsPlayers(me.sessionId, on);
    void this.sync();
  }

  private viewMap(mapId: string | null): void {
    clearTimeout(this.viewedMapReload);
    this.viewedMapId = mapId;
  }

  /**
   * In the player view: whether the event is a change of the GM's of the hidden map shown there. The players get no
   * events for it, so it is loaded again as they would get it.
   */
  private changesViewedMap(event: BoardEvent, source: EventSource): boolean {
    const mapId = event.mapId;
    if (this.seesAsGm() || !mapId || mapId !== this.viewedMapId) {
      return false;
    }
    if (source === 'players') {
      return event.type === 'MAP_REMOVED'; // hidden just now (or deleted, which the board then shows)
    }
    const shown = this.board()?.maps.find((m) => m.id === mapId);
    return source === 'gm' && !!shown && !shown.revealed;
  }

  private reloadViewedMap(event: BoardEvent): void {
    const moved = movedIn(event);
    if (moved && (!event.settled || !this.takesMove(moved, true))) {
      return;
    }
    this.scheduleViewedMapReload();
  }

  private scheduleViewedMapReload(): void {
    clearTimeout(this.viewedMapReload);
    this.viewedMapReload = setTimeout(() => {
      if (this.localDrags.size) {
        this.scheduleViewedMapReload(); // not under a drag, which it would put back
      } else {
        this.requestSync();
      }
    }, HIDDEN_MAP_RELOAD_MS);
  }

  // ---- maps (GM) ----

  selectMap(mapId: string): void {
    this.showMap(mapId);
  }

  /** GM: shows a map that may not be known here yet, such as one just imported: then as soon as it is. */
  openMap(mapId: string): void {
    this.opening = mapId;
    this.showOpening();
    if (this.opening) {
      this.requestSync();
    }
  }

  private showOpening(): void {
    const mapId = this.opening;
    if (mapId && this.board()?.maps.some((m) => m.id === mapId)) {
      this.opening = null;
      this.showMap(mapId);
    }
  }

  /** Shows a map, and remembers it for coming back to the board in this browser tab. */
  private showMap(mapId: string): void {
    this.selectedMapId.set(mapId);
    const sessionId = this.me()?.sessionId;
    if (sessionId) {
      saveShownMap(sessionId, mapId);
    }
  }

  // ---- notes (GM) ----

  // ---- commands (GM and players) ----

  imageUrl(imageId: string, size?: number): string {
    return this.campaignApi.imageUrl(this.requireSessionId(), imageId, size);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.loginUsedAt = Date.now();
    this.stopPinging = steadyInterval(() => {
      this.heartbeat();
      if (this.loginUnusedFor(BoardStore.LOGIN_INTERVAL_MS)) {
        void this.useLogin();
      }
    }, BoardStore.PING_INTERVAL_MS);
  }

  /**
   * Whether the login was last used so long ago, or cannot be told: the computer's clock was set back since. (A clock
   * that only goes forward would stand still in some browsers while the computer sleeps.)
   */
  private loginUnusedFor(ms: number): boolean {
    const since = Date.now() - this.loginUsedAt;
    return since < 0 || since >= ms;
  }

  /**
   * Uses the browser's login, so that it lasts while a board is open; ends the board when the login is gone, or is
   * another's (the server answers for the browser's latest when the tab has forgotten its own).
   */
  private async useLogin(): Promise<void> {
    this.loginUsedAt = Date.now();
    const board = this.stopPinging;
    let stillIn = true;
    try {
      const info = await firstValueFrom(this.authApi.me());
      stillIn = info.participantId === this.me()?.participantId;
    } catch (e) {
      if (apiError(e)?.status === 401) {
        stillIn = false;
      } else if (this.stopPinging === board) {
        // Any other failure says nothing of the login
        this.loginUsedAt += BoardStore.LOGIN_RETRY_MS - BoardStore.LOGIN_INTERVAL_MS;
      }
    }
    if (!stillIn && board && this.stopPinging === board) {
      this.noLongerIn(null);
    }
  }

  /**
   * Tells the server this board is still here, and whether the browser shows it: hidden behind another tab or window,
   * the player may not see that it is their turn (for the Discord turn posts). Nobody else is told.
   */
  private heartbeat(): void {
    this.socket.send('ping', { hidden: typeof document !== 'undefined' && document.hidden });
  }

  /**
   * A board shown or hidden tells the server at once, rather than with the next heartbeat. One that is shown again
   * asks whether its login still is there.
   */
  private readonly visibilityChanged = (): void => {
    if (document.hidden) {
      this.pageLeft();
    }
    if (this.stopPinging) {
      this.heartbeat();
      if (!document.hidden && this.loginUnusedFor(BoardStore.LOGIN_FRESH_MS)) {
        void this.useLogin();
      }
    }
  };

  private stopHeartbeat(): void {
    this.stopPinging?.();
    this.stopPinging = null;
  }

  // ---- dice ----

  /** Notes a roll that arrived as it was made; the GM gets a public one twice, and it counts once. */
  private rolledLive(id: string): void {
    this.liveRolls.update((ids) => (ids.includes(id) ? ids : [...ids, id].slice(-LIVE_ROLLS_KEPT)));
  }

  /**
   * Asks for the dice log again, in place of the one shown: after rolls were deleted from the campaign's logs or put
   * back. Rolls that arrive meanwhile are kept.
   */
  private async reloadRolls(): Promise<void> {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    // The rolls shown when asking: those that arrive while the log loads are kept, the rest are as the server says.
    const shown = new Set(this.rolls().map((r) => r.id));
    try {
      const rolls = await firstValueFrom(this.campaignApi.rolls(sessionId, this.viewAsPlayers()));
      if (this.me()?.sessionId === sessionId) {
        const kept = new Set(rolls.map((r) => r.id));
        const arrived = this.rolls().filter((r) => !shown.has(r.id) && !kept.has(r.id));
        this.rolls.set(mergeRolls(rolls, arrived, this.isGm() && this.viewAsPlayers()));
      }
    } catch {
      // The log stays as it was; the next reload of the board brings it.
    }
  }

  /** Adds rolls to the log; the GM seeing the board as the players does not see hidden rolls. */
  private addRolls(rolls: readonly Roll[]): void {
    const hideHidden = this.isGm() && this.viewAsPlayers();
    this.rolls.update((current) => mergeRolls(current, rolls, hideHidden));
  }

  // ---- ping ----

  /** Shows the campaign's new name, whether this tab renamed it or the name came with an event. */
  campaignRenamed(sessionName: string): void {
    this.updateBoard((board) => ({ ...board, sessionName }));
    this.me.update((me) => (me ? { ...me, sessionName } : me));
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
    const loading: Promise<void> = firstValueFrom(this.sheetApi.sheets(sessionId))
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

  /** Tells that something went wrong (a refusal, a change not sent, a failed upload) in a notice that goes by itself. */
  showError(message: string): void {
    this.newestError.set({ text: message });
    this.notices.error(message);
  }

  dismissStayingError(): void {
    this.staying.set(null);
    this.stayingForLoad = false;
  }

  /** Shows a message that waits for Dismiss: the board cannot be loaded, or the viewer is no longer in the campaign. */
  private showLastingError(message: string, forLoad = false): void {
    this.staying.set(message);
    this.stayingForLoad = forLoad;
  }

  // ---- internals ----

  /** This tab asked for a new map: it is shown when it arrives (see {@link askedForMap}). */
  expectNewMap(): void {
    this.mapsAsked.push(Date.now());
  }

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
    const asGm = this.seesAsGm();
    this.syncing = true;
    this.syncQueued = false; // this load starts after the asks so far, so it answers them
    this.savingTold = false;
    this.buffer = [];
    try {
      const snapshot = await firstValueFrom(
        this.campaignApi.board(sessionId, this.isGm() && this.viewAsPlayers(), this.viewedMapId),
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
      if (this.stayingForLoad) {
        this.dismissStayingError(); // the board could not be loaded: now it is
      }
      this.board.set(board);
      this.boardFresh.set(true);
      this.loadedAsGm.set(asGm);
      if (asGm && !this.sentUnchecked) {
        const refused = this.sentTexts.takeRefused(
          (of) => of.on(board),
          (key) => this.throttles.get(key)?.hasPending ?? false,
        );
        if (refused.some(({ gone }) => gone)) {
          this.notices.error(TEXT_GONE);
        }
        this.dropWaiting(refused, board);
        this.putUnsaved(
          refused.filter(({ gone }) => !gone),
          'refused',
        );
        this.heldChanged();
      }
      if (asGm && this.sentUnchecked) {
        this.sentUnchecked = false;
        this.discarded.clear();
        this.findLost(board);
      }
      this.safetyChanged({ type: 'loaded', cards: snapshot.safetyCards ?? [] });
      this.savingLoaded(snapshot.unsavedSince ?? null);
      this.showOpening();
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
      this.boardAway(); // what happened during the load is missed
      // Asks that came while this load failed are answered by the next try, not by one more at once.
      this.syncing = false;
      this.syncQueued = false;
      // The connection may well stay up (the server answered with an error, or not at all), so nothing else would load
      // the board again: try again after a pause that grows, unless something newer loads it first. A refusal (no
      // longer in the campaign, say) is not tried again.
      const failed = apiError(e);
      const passing = !failed || failed.unreachable || failed.status >= 500;
      if (!passing) {
        this.showLastingError('Could not load the board.', true);
        return;
      }
      this.showLastingError('Could not load the board. Trying again...', true);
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

  sheetChanged(sheet: CharacterSheet): void {
    this.changedSheet.set(sheet);
    if (this.sheetsLoadedFor) {
      this.sheets.update((all) => [
        ...all.filter((s) => s.characterId !== sheet.characterId),
        sheet,
      ]);
    }
  }

  /** The server says that the game is not saved, or that it is again: that is told once, where the first was shown. */
  private savingChanged(unsavedSince: string | null): void {
    this.savingTold = true;
    if (unsavedSince) {
      this.saving.set({ unsavedSince, savedAgainAt: null });
    } else if (this.saving().unsavedSince) {
      this.saving.set({ unsavedSince: null, savedAgainAt: new Date().toISOString() });
      this.notices.success('The game is saved again.');
    }
  }

  /**
   * The board came with whether the game is saved. That it is may mean that the server started again without what was
   * not, so nobody is told that it was saved.
   */
  private savingLoaded(unsavedSince: string | null): void {
    if (!this.savingTold && this.saving().unsavedSince !== unsavedSince) {
      this.saving.set({ unsavedSince, savedAgainAt: null });
    }
  }

  private onEvent(event: BoardEvent, source: EventSource): void {
    if (source === 'gm') {
      this.hearTexts(event); // also while the GM sees the board as the players, or it is loaded
    }
    if (event.type === 'SHEET_CHANGED') {
      this.sheetChanged(event.sheet);
      return;
    }
    if (event.type === 'ROLLED') {
      // A line that is no roll, new or changed (a change went on it): told once, though the GM gets it twice.
      const roll = event.roll;
      const before = roll.note ? this.rolls().find((r) => r.id === roll.id) : undefined;
      if (roll.note && !roll.undone && before?.note !== roll.note) {
        this.notes.next(roll);
      }
      // The GM gets a public roll on both board topics; the log takes each roll once.
      this.addRolls([event.roll]);
      this.rolledLive(event.roll.id);
      return;
    }
    if (event.type === 'PARTICIPANT_LEFT') {
      // Told to the GMs only, after the event that took them away
      if (event.participant.id !== this.me()?.participantId) {
        this.notices.info(
          `${event.participant.displayName} left the campaign. Their characters are yours now.`,
        );
      }
      return;
    }
    if (event.type === 'DISCORD_CHANGED') {
      this.discordChanged.update((n) => n + 1);
      return;
    }
    if (event.type === 'SCHEDULE_CHANGED') {
      this.scheduleChanged.update((n) => n + 1);
      return;
    }
    if (event.type === 'SAVING_CHANGED') {
      this.savingChanged(event.unsavedSince ?? null);
      return;
    }
    if (event.type === 'LOGS_CHANGED') {
      this.logsChanged.update((n) => n + 1);
      void this.reloadRolls();
      return;
    }
    if (event.type === 'GM_VIEW_REQUEST') {
      this.gmViewRequested.update((n) => n + 1); // the GM is asked where they are looking
      return;
    }
    if (event.type === 'GM_VIEW') {
      if (!this.isGm()) {
        this.gmViews.next(event.gmView); // a player may now jump to the GM's view
      }
      return;
    }
    if (
      event.type !== 'PING' &&
      event.type !== 'MEASURED' &&
      event.type !== 'TEMPLATE_PLACED' &&
      this.changesViewedMap(event, source)
    ) {
      this.reloadViewedMap(event);
      return;
    }
    // The GM listens to both board topics; only the one for the view being shown counts.
    if (source !== 'private' && source !== (this.seesAsGm() ? 'gm' : 'players')) {
      return;
    }
    if (event.type === 'PING') {
      this.pings.next({ mapId: event.mapId, ping: event.ping });
      return;
    }
    if (event.type === 'LIGHTS_OUT') {
      this.burntOut.next(event.lightsOut);
      return;
    }
    if (event.type === 'SAFETY_CARD' || event.type === 'SAFETY_CARD_DONE') {
      this.safetyChanged({
        type: event.type === 'SAFETY_CARD' ? 'played' : 'got',
        card: event.safetyCard,
      });
      return;
    }
    if (event.type === 'MEASURED') {
      this.measures.next({ mapId: event.mapId, measure: event.measure });
      return;
    }
    if (event.type === 'TEMPLATE_PLACED') {
      this.templates.next({ mapId: event.mapId, template: event.template });
      return;
    }
    if (event.type === 'HANDOUT_OPENED') {
      // Told now, also while the board loads: the handout comes with the event, and the load keeps it.
      this.opened.next(event.handout);
    }
    if (this.buffer) {
      this.buffer.push(event);
      return;
    }
    const moved = movedIn(event);
    if (moved && !this.takesMove(moved, event.settled)) {
      return;
    }
    if (event.type === 'TOKEN_MOVED' && event.settled) {
      this.tellIfStopped(event.mapId, event.token);
    }
    if (event.type === 'MAP_ADDED' && this.seesAsGm() && this.askedForMap()) {
      this.showMap(event.map.id); // this GM wants to work on the map they just added
    }
    if (event.type === 'NOTE_UPDATED' && this.noteEditWaiting(event.mapId, event.note.id)) {
      return; // an older text of ours (or another GM's) that the text waiting to be sent from here replaces
    }
    if (event.type === 'HANDOUT_UPDATED' && this.handoutEditWaiting(event.handout.id)) {
      return; // as a note's: the text waiting to be sent from here replaces it
    }
    const board = this.board();
    if (board && needsSync(board, event) && (event.type === 'MAP_IMPORTED' || !this.seesAsGm())) {
      void this.sync(); // the GM revealed or imported a map: its content comes with a snapshot
      return;
    }
    // Turning fog on or off changes which walls a player may see, and the fog update does not carry that change,
    // so reload the map's content from a snapshot.
    if (event.type === 'MAP_UPDATED' && !this.seesAsGm()) {
      const known = board?.maps.find((m) => m.id === event.map.id);
      if (known && known.fogEnabled !== event.map.fogEnabled) {
        void this.sync();
        return;
      }
    }
    if (event.type === 'SESSION_RENAMED') {
      this.campaignRenamed(event.sessionName);
      return;
    }
    this.noteFirstJoin(event, board);
    this.noteFirstHand(event, board);
    this.noteStatesEnded(event, board);
    this.noteOthersDrag(event, board);
    this.updateBoard((current) => applyEvent(current, event));
    if (event.type === 'TOKEN_MOVED' && event.settled) {
      this.settled.next({ mapId: event.mapId, token: event.token, stairs: event.stairs ?? null });
    }
    if (event.type === 'OBJECT_ADDED' && event.takenTags?.length) {
      this.untagged.next({ name: event.object.name ?? 'Stairs', tags: event.takenTags });
    }
  }

  /**
   * A token moved by someone else (this tab's own steps do not come here, see takesMove): the first step of a drag
   * remembers where the token stood before it, each step the waypoints it goes by, the drop forgets it. See
   * {@link othersDrags}.
   */
  private noteOthersDrag(event: BoardEvent, board: BoardState | null): void {
    if (event.type !== 'TOKEN_MOVED') {
      return;
    }
    const id = event.token.id;
    if (event.settled) {
      this.forgetOthersDrag(id);
      return;
    }
    clearTimeout(this.othersDragTimers.get(id));
    this.othersDragTimers.set(
      id,
      setTimeout(() => this.forgetOthersDrag(id), OTHERS_DRAG_MS),
    );
    const waypoints = event.waypoints ?? [];
    const known = this.othersDrags().get(id);
    if (known) {
      if (!sameWay(known.waypoints ?? [], waypoints)) {
        this.othersDrags.update((drags) => new Map(drags).set(id, { ...known, waypoints }));
      }
      return;
    }
    const token = board?.maps.find((m) => m.id === event.mapId)?.tokens.find((t) => t.id === id);
    if (token) {
      this.othersDrags.update((drags) =>
        new Map(drags).set(id, { x: token.x, y: token.y, waypoints }),
      );
    }
  }

  private forgetOthersDrag(id: string): void {
    clearTimeout(this.othersDragTimers.get(id));
    this.othersDragTimers.delete(id);
    if (this.othersDrags().has(id)) {
      this.othersDrags.update((drags) => {
        const left = new Map(drags);
        left.delete(id);
        return left;
      });
    }
  }

  private forgetOthersDrags(): void {
    this.othersDragTimers.forEach((timer) => clearTimeout(timer));
    this.othersDragTimers.clear();
    this.othersDrags.set(new Map());
  }

  /** States that ran out on the shown map's tokens are told for a while: "Stunned is over: Orc 2". */
  private noteStatesEnded(event: BoardEvent, board: BoardState | null): void {
    if (event.type !== 'STATES_ENDED' || !board || event.mapId !== this.activeMapId()) {
      return;
    }
    const map = board.maps.find((m) => m.id === event.mapId);
    const names = new Map(board.states.map((s) => [s.id, s.name]));
    // One notice per state that ran out, naming every token it ran out on.
    const tokensByState = new Map<string, string[]>();
    for (const ended of event.statesEnded) {
      const token = map?.tokens.find((t) => t.id === ended.tokenId);
      const state = names.get(ended.stateId) ?? 'A state';
      tokensByState.set(state, [...(tokensByState.get(state) ?? []), token?.label ?? '?']);
    }
    tokensByState.forEach((tokens, state) =>
      this.notices.info(`${state} is over: ${tokens.join(', ')}`),
    );
  }

  /** GM: a player the board has not seen before joined; see {@link newPlayers}. */
  private noteFirstJoin(event: BoardEvent, board: BoardState | null): void {
    if (event.type !== 'PARTICIPANT_JOINED' || !board || !this.isGm()) {
      return;
    }
    const joined = event.participant;
    if (joined.role !== 'PLAYER' || board.participants.some((p) => p.id === joined.id)) {
      return;
    }
    this.newPlayers.update((list) => [...list, joined]);
  }

  /** Keeps the cards open, and tells of the change. */
  private safetyChanged(change: SafetyCardChange): void {
    this.openSafetyCards.update((open) => {
      switch (change.type) {
        case 'reset':
          return [];
        case 'loaded':
          return change.cards;
        case 'played':
          return [...open.filter((c) => c.id !== change.card.id), change.card];
        case 'got':
          return open.filter((c) => c.id !== change.card.id);
      }
    });
    this.safety.next(change);
  }

  /**
   * GM: the first hand raised while none was up is told in a notice; the hands after it show only in the People box,
   * so a busy table is not interrupted for each. A GM's own hand is not told to them.
   */
  private noteFirstHand(event: BoardEvent, board: BoardState | null): void {
    if (event.type !== 'SIGNALS_CHANGED' || !board || !this.isGm()) {
      return;
    }
    const first = event.signals.hands[0];
    if ((board.signals?.hands.length ?? 0) > 0 || !first || first === this.me()?.participantId) {
      return;
    }
    const name = board.participants.find((p) => p.id === first)?.displayName;
    if (name) {
      this.notices.info(`${name} raised a hand.`);
    }
  }

  /** GM: the notice about a new player is done with (a PC given, or put away). */
  forgetNewPlayer(participantId: string): void {
    this.newPlayers.update((list) => list.filter((p) => p.id !== participantId));
  }

  private onServerError(error: ServerError): void {
    // What was sent over the connection before is not what was refused, and is still to be compared with the board
    if (!this.sentUnchecked) {
      this.sentTexts.refused();
    }
    this.showError(error.message);
    if (error.limit) {
      void this.limits.refresh();
    }
    if (error.rollRefused) {
      const id = error.rollId;
      if (id) {
        this.refusedRolls.update((ids) => [...ids, id].slice(-LIVE_ROLLS_KEPT));
      }
    } else {
      this.requestSync(); // our optimistic state may be wrong, e.g., a rejected move
    }
  }

  /**
   * This tab moves a token, object or note: a step of a drag, or with {@code done} a settled move (a drop, a turn) the
   * server keeps and sends back to everybody.
   */
  markLocalDrag(id: string, done: boolean, at?: SentDrop): void {
    const drag = this.localDrags.get(id);
    if (drag) {
      clearTimeout(drag.timer);
    }
    if (done && at) {
      this.sentDrops.set(id, at);
    }
    this.localDrags.set(id, {
      settling: (drag?.settling ?? 0) + (done ? 1 : 0),
      timer: setTimeout(
        () => {
          this.localDrags.delete(id);
          this.sentDrops.delete(id);
        },
        done ? DRAG_GRACE_MS : DRAG_GRACE_MS * 3,
      ),
    });
  }

  /**
   * The server put a token this tab let go somewhere else than it was let go: on a map whose walls stop the players'
   * tokens, a wall the player has not seen stopped it, which is told (where the drag showed the stop, nothing is).
   */
  private tellIfStopped(mapId: string | null, token: { id: string; x: number; y: number }): void {
    const sent = this.sentDrops.get(token.id);
    this.sentDrops.delete(token.id);
    const map = this.board()?.maps.find((m) => m.id === mapId);
    if (
      sent &&
      (sent.wallsStop || (map?.wallsStopTokens && !this.seesAsGm())) &&
      Math.hypot(sent.x - token.x, sent.y - token.y) > STOPPED_DISTANCE
    ) {
      this.notices.info('Stopped at a wall on the way.');
    }
  }

  /**
   * Whether a move of an item this tab is moving goes into the board. The steps of a drag do not: the local position
   * wins. Nor does the settled echo of an earlier drop or turn while a later one sent from here is on its way, as it
   * would put the item back where it was before that (and a turn made then would start from there); the changes of
   * a campaign come back in the order they were made, so the last echo is that of the last move. It ends the local
   * move.
   */
  private takesMove(id: string, settled: boolean): boolean {
    const drag = this.localDrags.get(id);
    if (!drag) {
      return true;
    }
    if (!settled) {
      return false;
    }
    if (drag.settling > 1) {
      drag.settling--;
      return false;
    }
    clearTimeout(drag.timer);
    this.localDrags.delete(id);
    return true;
  }

  /**
   * For controls that change continuously: the first value goes out at once, later ones at most every {@code ms}
   * (100 ms unless given), always ending with the last one. Each goes to the map shown when it was set, also when it
   * goes out later after the GM switched to another map. With an {@code item} (a note, say) each item has its own
   * pause, so a change of one is not held up by, or sent in place of, a change of another.
   */
  sendThrottled(
    destination: string,
    payload: unknown,
    mapId: string | undefined = this.activeMap()?.id,
    options: { item?: string; ms?: number } = {},
  ): void {
    if (mapId) {
      this.throttle(`map/${mapId}/${destination}`, payload, options);
    }
  }

  /** As {@link sendThrottled}, to a destination of the campaign rather than of a map (a handout's, say). */
  sendThrottledToCampaign(
    destination: string,
    payload: unknown,
    options: { item?: string; ms?: number } = {},
  ): void {
    this.throttle(destination, payload, options);
  }

  private throttle(path: string, payload: unknown, options: { item?: string; ms?: number }): void {
    const key = options.item ? `${path}/${options.item}` : path;
    const state = this.throttles.get(key);
    if (state) {
      state.pending = payload;
      state.hasPending = true;
      return;
    }
    this.send(path, payload);
    const pause = options.ms ?? THROTTLE_MS;
    const resume = () => {
      if (entry.hasPending && this.syncing && this.sentTexts.isDoubted(key)) {
        entry.timer = setTimeout(resume, pause); // what waits may hold a refused text, as the load will tell
        return;
      }
      this.throttles.delete(key);
      if (entry.hasPending) {
        this.throttle(path, entry.pending, options);
      }
    };
    const entry: Throttle = {
      path,
      sent: payload,
      pending: undefined,
      hasPending: false,
      timer: setTimeout(resume, pause),
    };
    this.throttles.set(key, entry);
  }

  /**
   * Sends at once what is waiting for the pause between sends to end, for the throttle keys that match (every one
   * when none is given), texts typed and not yet saved among it. The next value for them goes out at once again.
   */
  flushThrottled(matches: (key: string) => boolean = () => true): void {
    [...this.typed.keys()].filter(matches).forEach((key) => this.saveTyped(key));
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

  /**
   * Keeps what is typed in a window until nothing was typed for {@link TYPING_PAUSE_MS}, or until
   * {@link flushThrottled} asks for its key (its window closed, the page left) or {@link saveTyped} (its field left),
   * and then saves it. Until then the {@link board} does not have it: each change of the board draws much of the page
   * again, which made typing slow. Saving is given all fields edited since the last save, to put into the thing as it
   * is then. What cannot be saved, as the board is away, is {@link unsavedOf} the thing, and so is all that is typed
   * in it until the GM saves or discards it.
   */
  holdTyped<T extends object>(key: string, edit: T, of: EditOf<T>): void {
    const before = this.takeTyped(key);
    const board = this.board();
    const typed = {
      edit: { ...before?.edit, ...edit },
      of: of as unknown as EditOf<object>,
      ours: ownTexts(edit, board ? of.on(board) : undefined, before?.ours),
    };
    if (this.unsaved().has(key) || !this.maySaveTexts()) {
      this.keepUnsaved(key, typed);
    } else {
      const timer = setTimeout(() => this.saveTyped(key), TYPING_PAUSE_MS);
      this.typed.set(key, { ...typed, timer });
      this.heldChanged();
    }
  }

  /**
   * Makes a change of a click, with what was typed before it unless that cannot be saved. Not on the players' board,
   * shown until the GM's is loaded, nor on one from before the connection dropped: the whole thing is sent, and there
   * it is without the texts only for the GM, or what another GM wrote since.
   */
  saveEdit<T extends object>(key: string, edit: T, of: EditOf<T>): void {
    if (!this.maySaveTexts()) {
      this.saveTyped(key); // set aside: the click goes without it
    }
    const stale = this.connection() === 'connected' && !this.boardFresh();
    if (this.board() && (stale || !this.boardOfGm())) {
      this.showError(NOT_LOADED);
      return;
    }
    const typed = this.takeToSave(key);
    if (typed) {
      this.noteSent(key, { ...typed, edit: pickFrom({ ...typed.edit, ...edit }, typed.edit) });
    }
    of.save({ ...typed?.edit, ...edit });
  }

  /** Saves what was typed under the key, if it is not saved yet; what it sends keeps to the pause between sends. */
  saveTyped(key: string): void {
    const typed = this.maySaveTexts() ? this.takeToSave(key) : this.takeTyped(key);
    if (typed && this.maySaveTexts()) {
      const board = this.board();
      if (board && !typed.of.on(board)) {
        this.notices.error(TEXT_DELETED);
      }
      this.noteSent(key, typed);
      typed.of.save(typed.edit);
    } else if (typed) {
      this.keepUnsaved(key, typed);
    }
  }

  /** As {@link takeTyped}, what of it is to be saved now; nothing when none of it is. */
  private takeToSave(key: string): Typed | undefined {
    const typed = this.takeTyped(key);
    const board = this.board();
    const thing = board && typed?.of.on(board);
    if (!typed || !thing) {
      return typed;
    }
    const ours = this.sentTexts.withOurs(key, typed.ours);
    const edit = withoutEmptied(typed.edit, ours, thing, typed.of);
    return Object.keys(edit).length ? { ...typed, edit } : undefined;
  }

  private takeTyped(key: string): Typed | undefined {
    const typed = this.typed.get(key);
    clearTimeout(typed?.timer);
    if (this.typed.delete(key)) {
      this.heldChanged();
    }
    return typed;
  }

  private heldChanged(): void {
    this.heldVersion.update((version) => version + 1);
  }

  /**
   * What was typed in the thing of the key and is not saved yet, or is on its way: its window goes on
   * showing that, whatever the board has.
   */
  heldOf(key: string): object | null {
    return this.held().get(key) ?? null;
  }

  /** What was typed in the thing of the key and could not be saved; nothing when all of it was. */
  unsavedOf(key: string): object | null {
    return this.unsaved().get(key)?.edit ?? null;
  }

  /** Why it is not saved. */
  unsavedWhy(key: string): UnsavedWhy {
    const unsaved = this.unsaved().get(key);
    const board = this.board();
    const thing = board && unsaved?.of.on(board);
    if (unsaved && thing && this.boardFresh()) {
      const { edit, ours, of } = unsaved;
      if (changedByOthers(edit, ours, thing, of)) {
        return 'changed';
      }
    }
    return unsaved?.why ?? 'away';
  }

  /** The GM saves what could not be saved, in the thing as it is on the board now. */
  saveUnsaved(key: string): void {
    const typed = this.unsaved().get(key);
    if (typed && this.maySaveTexts()) {
      this.noteSent(key, typed);
      typed.of.save(typed.edit);
      this.letGo(key);
    }
  }

  /** The GM discards what was not saved. */
  discardUnsaved(key: string): void {
    const unsaved = this.unsaved().get(key);
    if (unsaved && unsaved.why !== 'away') {
      this.discarded.set(key, unsaved);
    }
    this.letGo(key);
  }

  private letGo(key: string): void {
    this.unsaved.update((all) => new Map([...all].filter(([other]) => other !== key)));
  }

  private keepUnsaved(key: string, { edit, of, ours }: Typed): void {
    if (!this.unsaved().size) {
      this.showError(TEXT_NOT_SAVED);
    }
    this.unsaved.update((all) =>
      new Map(all).set(key, {
        edit: { ...all.get(key)?.edit, ...edit },
        of,
        ours: { ...ours, ...all.get(key)?.ours },
        sent: all.get(key)?.sent ?? {},
        why: all.get(key)?.why ?? 'away',
      }),
    );
  }

  /** A text is about to be sent: kept until the server is heard to have it. */
  private noteSent(key: string, { edit, of, ours }: Typed): void {
    this.discarded.delete(key);
    const board = this.board();
    if (board && of.on(board)) {
      this.sentTexts.add(key, edit, ours, of);
      this.heldChanged();
    }
  }

  /** What the server sends of a thing with texts tells which of those sent from here it has. */
  private hearTexts(event: BoardEvent): void {
    for (const [key, thing] of textsIn(event)) {
      this.sentTexts.heard(key, thing);
      this.heldChanged();
      const discarded = this.discarded.get(key);
      if (discarded && hasOneOf(thing, discarded.sent, discarded.of)) {
        this.discarded.delete(key);
        this.late.next({ ...discarded.of.what, name: discarded.of.name(thing) });
      }
    }
  }

  /**
   * Compares what was sent last over the connection before with the board loaded over this one: what is not there was
   * lost, and is the GM's to save or discard like what was typed while the board was away (which is newer, and stays).
   */
  private findLost(board: BoardState): void {
    const missing = this.sentTexts.takeMissing((of) => of.on(board));
    this.heldChanged();
    if (missing.some(({ gone }) => gone)) {
      this.notices.error(TEXT_GONE);
    }
    const lost = missing.filter(({ gone }) => !gone);
    if (!lost.length) {
      return;
    }
    this.putUnsaved(lost, 'lost');
    this.lost.next(lost.map(({ of }) => ({ ...of.what, name: of.name(of.on(board)!) })));
  }

  /**
   * What waits to be sent of things with a text that is not saved is not sent after all: the GM saves the text. But what
   * shows the thing to fewer players is done at once to the thing as the board has it, so that the text saved next goes to them
   * alone.
   */
  private dropWaiting(texts: readonly MissingText<EditOf<object>>[], board: BoardState): void {
    let dropped = false;
    for (const { key, of, edit } of texts) {
      const entry = this.throttles.get(key);
      const thing = of.on(board);
      if (entry?.hasPending) {
        const [change, sent] = [entry.pending as Fields, entry.sent as Fields];
        const hiding = thing && hidingOf(change, sent, thing);
        entry.hasPending = false;
        entry.pending = undefined;
        if (hiding) {
          clearTimeout(entry.timer);
          this.throttles.delete(key); // sent at once, before another GM changes the thing
          of.save(hiding);
        }
        const done: Fields = { ...sent, ...edit, ...hiding };
        dropped ||= !!thing && Object.keys(change).some((f) => !isSame(change[f], done[f]));
      }
    }
    if (dropped) {
      this.notices.error('What you changed right after that was not saved either.');
    }
  }

  /** Texts that are not on the board become the GM's to save or discard; what they typed since is newer, and stays. */
  private putUnsaved(texts: readonly MissingText<EditOf<object>>[], why: Unsaved['why']): void {
    const typing = new Map(texts.map(({ key }) => [key, this.takeTyped(key)]));
    this.unsaved.update((all) => {
      const more = new Map(all);
      for (const { key, edit, of, ours } of texts) {
        const typed = all.get(key);
        more.set(key, {
          edit: { ...edit, ...typed?.edit, ...typing.get(key)?.edit },
          ours: { ...typing.get(key)?.ours, ...typed?.ours, ...ours },
          of,
          sent: { ...typed?.sent, ...edit },
          why,
        });
      }
      return more;
    });
  }

  /** The board here may not be as the server has it until it is loaded: what was typed on it is not saved by itself. */
  private boardAway(): void {
    this.boardFresh.set(false);
    [...this.typed.keys()].forEach((key) => this.saveTyped(key));
  }

  /**
   * Whether the thing of the key is on the server as it is here, so that it can be shown to the players; the GM is told
   * when it is not.
   */
  mayShow(key: string): boolean {
    if (!this.maySaveTexts()) {
      this.showError(this.connection() === 'connected' ? NOT_LOADED : NOT_SENT);
      return false;
    }
    return this.allSaved(key);
  }

  /** Whether all that was typed in the thing of the key is saved or on its way; the GM is told when it is not. */
  allSaved(key: string): boolean {
    if (this.unsaved().has(key)) {
      this.showError(SAVE_FIRST);
      return false;
    }
    return true;
  }

  /**
   * Lets go of what was typed under the key and not saved, as the thing is deleted; not when that cannot be sent. Should
   * the connection be dead, the thing comes back, and the texts sent before are then told to be lost.
   */
  dropTyped(key: string): void {
    if (this.connection() === 'connected') {
      const typed = this.takeTyped(key);
      if (typed) {
        this.noteSent(key, typed);
      }
      this.sentTexts.deleting(key);
      this.letGo(key);
    }
  }

  private forgetDeleted(key: string): void {
    this.letGo(key);
    this.notices.error(TEXT_DELETED);
  }

  /** Lets go of the texts of a campaign this tab is no longer in, and says so when some were not saved. */
  private forgetTyped(): void {
    const unchecked = this.sentUnchecked && this.sentTexts.size > 0;
    if (this.unsaved().size || this.typed.size || unchecked) {
      this.notices.error('What you typed last was not saved.');
    }
    [...this.typed.keys()].forEach((key) => this.takeTyped(key));
    this.sentTexts.clear();
    this.heldChanged();
    this.discarded.clear();
    this.unsaved.set(new Map());
  }

  /** The page is hidden, closed or loaded anew: what waits is sent while it can be. */
  private readonly pageLeft = (): void => this.flushThrottled();

  /** Whether a change of the handout made here is waiting to be sent (see {@code HandoutCommands.update}). */
  private handoutEditWaiting(handoutId: string): boolean {
    return this.throttles.get(handoutKey(handoutId))?.hasPending ?? false;
  }

  /** Whether a change of the note made here is waiting to be sent (see {@link updateNote}). */
  private noteEditWaiting(mapId: string, noteId: string): boolean {
    return this.throttles.get(noteKey(mapId, noteId))?.hasPending ?? false;
  }

  /**
   * Sends a command, or says it was not saved when the connection is down: the board may already show the change, and
   * the snapshot loaded on reconnecting puts it back as the server has it.
   */
  /** Sends a command; with a {@code requestId} (see {@link whenAdded}), one that adds things is answered. */
  send(path: string, body?: unknown, requestId?: string): void {
    if (!this.socket.send(path, body, requestId)) {
      this.showError(NOT_SENT);
    }
  }

  sendToMap(
    path: string,
    body: unknown = {},
    mapId = this.activeMap()?.id,
    requestId?: string,
  ): void {
    if (mapId) {
      this.send(`map/${mapId}/${path}`, body, requestId);
    }
  }

  /**
   * A request id to send with a command that adds PCs, NPCs or objects: {@code then} gets what it added, with the ids
   * the server made, once the server says. A command refused is never answered; the oldest waiting are let go of
   * past {@link MAX_WAITING_FOR_ADDED}.
   */
  whenAdded(then: (things: AddedThing[]) => void): string {
    const requestId = crypto.randomUUID();
    this.waitingForAdded.set(requestId, then);
    if (this.waitingForAdded.size > MAX_WAITING_FOR_ADDED) {
      this.waitingForAdded.delete(this.waitingForAdded.keys().next().value!);
    }
    return requestId;
  }

  private onAdded(reply: AddedReply): void {
    const then = this.waitingForAdded.get(reply.requestId);
    this.waitingForAdded.delete(reply.requestId);
    then?.(reply.things);
  }

  requireMapId(): string {
    const mapId = this.activeMap()?.id;
    if (!mapId) {
      throw new Error('No map');
    }
    return mapId;
  }

  /**
   * Saves something of the campaign entered and hands the answer to {@code show}, unless another campaign has been
   * entered by then: what was saved in one must not be shown, and saved again, in the other. Gives the answer; rejects
   * with the server's error.
   */
  async saveInCampaign<T>(
    save: (campaign: string) => Observable<T>,
    show: (saved: T) => void,
  ): Promise<T> {
    const campaign = this.requireSessionId();
    const saved = await firstValueFrom(save(campaign));
    if (this.me()?.sessionId === campaign) {
      show(saved);
    }
    return saved;
  }

  /** Changes the board shown; while there is none (before a campaign is entered, or after it is left), nothing. */
  updateBoard(change: (board: BoardState) => BoardState): void {
    this.board.update((board) => (board ? change(board) : board));
  }

  requireSessionId(): string {
    const sessionId = this.me()?.sessionId;
    if (!sessionId) {
      throw new Error('Not in a session');
    }
    return sessionId;
  }
}

/** A PC or NPC put down where {@code token} says; {@code stairs} when it took stairs there. */
export interface SettledMove {
  mapId: string;
  token: Token;
  stairs: StairsTaken | null;
}

/** Stairs (by their name) that came onto a map without these tags. */
export interface UntaggedStairs {
  name: string;
  tags: readonly string[];
}

/** A destination sent to at most every so often; see {@code BoardStore.sendThrottled}. */
interface Throttle {
  /** Where the values go. */
  path: string;
  /** The latest value sent. */
  readonly sent: unknown;
  /** The last value set since the latest send, when {@link hasPending}. */
  pending: unknown;
  hasPending: boolean;
  /** Ends the pause after the latest send. */
  timer: ReturnType<typeof setTimeout>;
}

/** The key a note's edits are kept and throttled under: where they are sent, and the note's id. */
export function noteKey(mapId: string | undefined, noteId: string): string {
  return `map/${mapId}/note/update/${noteId}`;
}

/** As {@link noteKey}, a handout's. */
export function handoutKey(handoutId: string): string {
  return `handout/update/${handoutId}`;
}

/** As {@link noteKey}, a site's. */
export function siteKey(mapId: string, siteId: string): string {
  return `map/${mapId}/travel/site/${siteId}`;
}

/** How the edits of a thing are saved; see {@code BoardStore.holdTyped}. */
export interface EditOf<T extends object> extends Unnamed {
  readonly what: TextThing;
  /** What the thing is called, for a message about it. */
  readonly name: (thing: object) => string;
  /** The thing as the board has it; nothing when it is gone. */
  readonly on: (board: BoardState) => object | undefined;
  /** Puts the edit into the thing as it is now, shows that and sends it. */
  readonly save: (edit: T) => void;
}

/** A thing with texts the GM types, and the map it is on (none for a handout). */
export interface TextThing {
  readonly kind: 'note' | 'handout' | 'site';
  readonly id: string;
  readonly mapId: string | null;
}

/** A thing whose text a dropped connection lost, and what it is called. */
export interface LostText extends TextThing {
  readonly name: string;
}

/**
 * Why a text is not saved: the board was away as it was typed, the connection dropped before it arrived, or the server
 * refused it; or one of those and the thing has another text by now than it had then.
 */
export type UnsavedWhy = 'away' | 'lost' | 'refused' | 'changed';

/** What was typed and not yet saved; see {@code BoardStore.holdTyped}. */
interface Typed {
  readonly edit: object;
  readonly of: EditOf<object>;
  readonly ours: OwnTexts;
}

/** What was typed and could not be saved. */
interface Unsaved extends Typed {
  /** What of it was sent, and may be only late, without what was typed since. */
  readonly sent: object;
  readonly why: Exclude<UnsavedWhy, 'changed'>;
}

/** The fields of {@code from} that {@code fields} has. */
function pickFrom(from: object, fields: object): object {
  return Object.fromEntries(Object.entries(from).filter(([field]) => field in fields));
}

/** The fields of a message, by name. */
type Fields = Readonly<Record<string, unknown>>;

/** Who sees a note or a handout. */
interface Audience {
  readonly revealed?: boolean;
  readonly toAll?: boolean;
  readonly players?: readonly string[] | null;
}

/**
 * What of the change shows the thing to fewer players than what was sent before it; otherwise nothing. It is taken from
 * those who see it on the board by now, which may not have what was sent yet, and may have another GM's change.
 */
function hidingOf(change: Audience, sent: Audience, thing: Audience): Audience | undefined {
  if (sent.revealed && !change.revealed) {
    return { revealed: false };
  }
  const left = change.players ?? [];
  const isNarrower =
    !change.toAll && (sent.toAll || sent.players?.some((id) => !left.includes(id)));
  if (!isNarrower) {
    return undefined;
  }
  const players = thing.toAll ? left : left.filter((id) => thing.players?.includes(id));
  return { revealed: !!thing.revealed, toAll: false, players };
}

/** Whether two values of a field of a message are the same. */
function isSame(one: unknown, other: unknown): boolean {
  return JSON.stringify(one) === JSON.stringify(other);
}

/** Whether one of the texts sent is in the thing. */
function hasOneOf(thing: object, sent: object, of: Unnamed): boolean {
  return Object.entries(sent).some(([field, text]) => isSaved(field, text, thing, of));
}

/** Whether the thing says what was typed, as the server saves it. */
function isOn(thing: object | undefined, edit: object, of: Unnamed): boolean {
  return !!thing && Object.entries(edit).every(([field, text]) => isSaved(field, text, thing, of));
}

/** The things with texts that the event brings, by the keys their edits are kept under. */
function textsIn(event: BoardEvent): [string, object][] {
  switch (event.type) {
    case 'NOTE_UPDATED':
      return [[noteKey(event.mapId, event.note.id), event.note]];
    case 'HANDOUT_UPDATED':
    case 'HANDOUT_OPENED':
      return [[handoutKey(event.handout.id), event.handout]];
    case 'TRAVEL_CHANGED':
      return (event.travelChange.sites ?? []).map((site) => [siteKey(event.mapId, site.id), site]);
    default:
      return [];
  }
}

/** The token, note or object the event moves, if it does. */
function movedIn(event: BoardEvent): string | undefined {
  switch (event.type) {
    case 'TOKEN_MOVED':
      return event.token.id;
    case 'NOTE_MOVED':
      return event.note.id;
    case 'OBJECT_MOVED':
      return event.object.id;
    default:
      return undefined;
  }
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

/** Whether two ways go by the same spots, in the same order. */
function sameWay(
  a: readonly { x: number; y: number }[],
  b: readonly { x: number; y: number }[],
): boolean {
  return a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
}
