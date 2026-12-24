import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  freeTag,
  MAX_STAIRS_TAG,
  stairsAt,
  stairsKey,
  stairsName,
  stairsSpot,
  stairsTip,
  tagOf,
  WayChoice,
  waysFrom,
  waysOf,
  wayWord,
  withTag,
} from '../../board/stairs-ways';
import { BoardStore, SettledMove, UntaggedStairs } from '../../core/board.store';
import { objectCommand, ObjectCommands, StairsEnd } from '../../core/commands/object-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import { WallCommands } from '../../core/commands/wall-commands';
import { MapObject, StairsGoing, StairsTaken, Token } from '../../core/models';
import type { Point } from '../../core/point';
import { NoticeAction, NoticeService } from '../../ui/notices';
import { BoardSelection } from './board-selection';
import { BoardTokens } from './board-tokens';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/** PCs that take stairs the same way within this long of each other are told of together, to the GM. */
export const TOLD_TOGETHER_MS = 5_000;
/** How long stairs that come without their tags are waited for, so those of one import or paste are told of at once. */
export const UNTAGGED_WAIT_MS = 300;

/** The + Stairs tool in hand: the foot once clicked, and the middle of it on the board. */
export interface StairsInHand {
  foot: (StairsEnd & { at: Point }) | null;
}

/** The buttons beside a PC or NPC that stands on stairs. */
export interface StairsOffer {
  token: Token;
  ways: readonly WayChoice[];
}

/**
 * Stairs that lead to the other stairs of the map with the same tag: the buttons offered beside a PC or NPC let go of
 * on them, taking them and what is told of it, and the GM's + Stairs tool, which joins two places of the map. Where a
 * token arrives is the server's to say. Provided by the board page.
 */
@Injectable()
export class BoardStairs {
  private readonly store = inject(BoardStore);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly selection = inject(BoardSelection);
  private readonly tokens = inject(BoardTokens);
  private readonly undo = inject(BoardUndo);
  private readonly notices = inject(NoticeService);
  private readonly view = lazyBoardView();

  constructor() {
    this.store.settledMoves.pipe(takeUntilDestroyed()).subscribe((move) => this.settled(move));
    this.store.untaggedStairs.pipe(takeUntilDestroyed()).subscribe((stairs) => {
      this.untagged.push(stairs);
      this.untaggedTimer ??= setTimeout(() => this.tellUntagged(), UNTAGGED_WAIT_MS);
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.untaggedTimer ?? undefined));
    // Once the buttons have gone (the token moved, the stairs were hidden, the GM paused the moves) they stay away.
    effect(() => {
      if (!this.offer()) {
        untracked(() => this.offered.set(null));
      }
    });
    // The tool goes with the GM's own view, and a foot with the map it was clicked on.
    let mapId = this.store.activeMapId();
    effect(() => {
      const gm = this.store.seesAsGm();
      const shown = this.store.activeMapId();
      untracked(() => {
        if (!gm) {
          this.inHand.set(null);
        } else if (shown !== mapId && this.inHand()) {
          this.inHand.set({ foot: null });
        }
        mapId = shown;
      });
    });
    effect(() => {
      const objects = this.store.activeMap()?.objects ?? [];
      untracked(() => this.tellMade(objects));
    });
  }

  // ---- taking stairs ----

  /** The PC or NPC let go of here last, until the server has said where it landed. */
  private letGo: string | null = null;
  /** The PC or NPC the buttons are beside, and where it stood when they came. */
  private readonly offered = signal<{ tokenId: string; mapId: string; at: Point } | null>(null);
  /** The buttons beside a PC or NPC let go of on stairs, for as long as it is selected and stands there. */
  readonly offer = computed<StairsOffer | null>(() => {
    const offered = this.offered();
    const map = this.store.activeMap();
    if (!offered || map?.id !== offered.mapId || this.selection.selectedId() !== offered.tokenId) {
      return null;
    }
    const token = map.tokens.find((t) => t.id === offered.tokenId);
    if (!token || token.x !== offered.at.x || token.y !== offered.at.y) {
      return null;
    }
    const ways = this.waysOfToken(token);
    return ways.length ? { token, ways } : null;
  });

  /** The ways a PC or NPC on the shown map may take from where it stands; none that the viewer may not move. */
  waysOfToken(token: Token): readonly WayChoice[] {
    return this.tokens.mayMoveToken(token)
      ? waysFrom(token, this.store.activeMap()?.objects ?? [], this.store.seesAsGm())
      : [];
  }

  /** The viewer let go of a PC or NPC, dragged or just clicked. */
  released(tokenId: string): void {
    this.letGo = tokenId;
  }

  /** Takes the buttons away. Whether they were there. */
  close(): boolean {
    const shown = !!this.offer();
    this.offered.set(null);
    this.letGo = null;
    return shown;
  }

  /** What the viewer took and has not been told of yet: the undo id and the way to do it again, by token. */
  private readonly taking = new Map<string, { undoId: string; again: (undoId: string) => void }>();
  /** Where the PCs and NPCs that took stairs here stood before, to follow one put back by Undo. */
  private readonly before = new Map<string, Point>();

  /** Takes the PC or NPC up or down the stairs it stands on. */
  take(token: Token, choice: WayChoice): void {
    if (!choice.works) {
      return;
    }
    const again = (undoId: string) =>
      this.tokenCommands.takeStairs(token.id, choice.objectId, choice.way, undoId);
    const undoId = crypto.randomUUID();
    this.taking.set(token.id, { undoId, again });
    this.before.set(token.id, { x: token.x, y: token.y });
    this.close();
    again(undoId);
  }

  private settled({ mapId, token, stairs }: SettledMove): void {
    if (stairs) {
      this.taken(mapId, token, stairs);
      return;
    }
    const before = this.before.get(token.id);
    this.before.delete(token.id);
    if (before && before.x === token.x && before.y === token.y) {
      this.follow(mapId, token); // put back by Undo
    }
    if (this.letGo === token.id) {
      this.letGo = null;
      if (mapId === this.store.activeMapId() && this.waysOfToken(token).length) {
        this.offered.set({ tokenId: token.id, mapId, at: { x: token.x, y: token.y } });
      }
    }
  }

  /** Centers the view on the PC or NPC where it is now, if its map is shown and nothing is being dragged. */
  private follow(mapId: string, token: Token): void {
    if (mapId === this.store.activeMapId() && !this.view().busy()) {
      this.view().centerOn(token.x, token.y);
    }
  }

  private taken(mapId: string, token: Token, stairs: StairsTaken): void {
    const me = this.store.viewer()?.participantId;
    const went = `${token.label} went ${wayWord(stairs.way)} the stairs`;
    if (stairs.byParticipantId === me) {
      this.follow(mapId, token);
      const mine = this.taking.get(token.id);
      this.taking.delete(token.id);
      if (!mine) {
        return; // done again with Redo, which tells of it, or taken in another tab
      }
      const back = this.hiddenBack(mapId, token, stairs);
      if (back) {
        this.undo.done(mine.undoId, went, mine.again, mapId);
        this.notices.info(`${went}. The stairs back are hidden from the players.`, back);
      } else {
        const waits = !this.store.isGm() && this.fogWaits(mapId);
        const text = waits ? `${went}. The GM will show what is there.` : went;
        this.undo.deleted(mine.undoId, text, mine.again, mapId);
      }
    } else if (this.store.isGm()) {
      this.tellGm(mapId, token, stairs, went);
    } else if (token.ownerParticipantId === me) {
      this.follow(mapId, token);
      this.notices.info(`The GM took ${token.label} ${wayWord(stairs.way)} the stairs.`);
    }
  }

  /** Whether the map's fog waits for the GM's Update FoW, so that nothing new shows where a PC arrives. */
  private fogWaits(mapId: string): boolean {
    const map = this.mapOf(mapId);
    return !!map?.fogEnabled && !map.autoRecalculateFog;
  }

  private mapOf(mapId: string) {
    return this.store.board()?.maps.find((m) => m.id === mapId);
  }

  /** For the GM: showing the players the stairs a PC arrived on, which are hidden from them; null when they are not. */
  private hiddenBack(mapId: string, token: Token, stairs: StairsTaken): NoticeAction | null {
    const id = stairs.backHiddenId;
    return id && token.type === 'PC' && mapId === this.store.activeMapId()
      ? { label: 'Show them', run: () => this.reveal([id]) }
      : null;
  }

  /** The PCs told of to the GM in the notice still shown, which the next ones join. */
  private told: { names: Set<string>; key: string; id: number; at: number } | null = null;

  /** Somebody else took a PC or NPC up or down: the GM is told, of several within a few seconds together. */
  private tellGm(mapId: string, token: Token, stairs: StairsTaken, went: string): void {
    const now = Date.now();
    const key = `${mapId}:${stairs.way}`;
    const last = this.told?.key === key && now - this.told.at < TOLD_TOGETHER_MS ? this.told : null;
    const names = new Set(last?.names).add(token.id);
    if (last) {
      this.notices.dismiss(last.id);
    }
    const shown = mapId === this.store.activeMapId();
    const where = shown ? '' : ` on ${this.mapOf(mapId)?.name ?? 'another map'}`;
    const text =
      (names.size > 1 ? `${names.size} went ${wayWord(stairs.way)} the stairs` : went) + where;
    const back = this.hiddenBack(mapId, token, stairs);
    let id: number;
    if (back) {
      id = this.notices.info(`${text}. The stairs back are hidden from the players.`, back);
    } else if (token.type === 'PC' && shown && this.fogWaits(mapId)) {
      id = this.notices.info(`${text}. The players see nothing new there yet.`, {
        label: 'Update FoW',
        run: () => this.wallCommands.recalculateFog(),
      });
    } else {
      id = this.notices.info(text, {
        label: 'Show',
        run: () => this.view().showSpot(mapId, token.x, token.y),
      });
    }
    this.told = { names, key, id, at: now };
  }

  /** The tip of the stairs under the pointer: which ways they go; null for none that go anywhere. */
  tipOf(objectId: string | null): string | null {
    const objects = this.store.activeMap()?.objects ?? [];
    const object = objects.find((o) => o.id === objectId);
    const gm = this.store.seesAsGm();
    const ways = object ? waysOf(object, objects, gm).filter((w) => w.works) : [];
    return ways.length ? stairsTip(ways, gm) : null;
  }

  // ---- making stairs ----

  /** GM only: the + Stairs tool; null while it is not in hand. */
  readonly inHand = signal<StairsInHand | null>(null);
  /** The tag typed for the next stairs; null for the next free letter. */
  private readonly typed = signal<string | null>(null);
  /** The stairs sent and not told of yet. */
  private readonly making = signal<{
    mapId: string;
    foot: string;
    top: string;
    tag: string;
    undoId: string;
    again: (undoId: string) => void;
  } | null>(null);
  /** The tag the next stairs get: the one typed, or else the first letter free on the map. */
  readonly nextTag = computed(() => {
    const making = this.making();
    return (
      this.typed() ?? freeTag(this.store.activeMap()?.objects ?? [], making ? [making.tag] : [])
    );
  });

  /** Takes the tool in hand, or puts it away. */
  setInHand(on: boolean): void {
    this.inHand.set(on && this.store.seesAsGm() ? { foot: null } : null);
    if (on) {
      this.close();
    }
  }

  setNextTag(tag: string): void {
    this.typed.set(tag.trim().slice(0, MAX_STAIRS_TAG) || null);
  }

  /** Escape: lets go of the foot clicked, or else of the tool. Whether it was in hand. */
  escape(): boolean {
    const inHand = this.inHand();
    if (inHand) {
      this.inHand.set(inHand.foot ? { foot: null } : null);
    }
    return !!inHand;
  }

  /** A click with the tool: the foot of the stairs, then the top, each an object there or the bare map. */
  place(at: Point): void {
    const map = this.store.activeMap();
    const inHand = this.inHand();
    if (!map || !inHand) {
      return;
    }
    const object = stairsAt(map.objects, at);
    const spot = object ? { x: object.x, y: object.y } : stairsSpot(map.gridShape, at);
    const way: StairsGoing = inHand.foot ? 'DOWN' : 'UP';
    const used = object && tagOf(object, way);
    if (object && used !== undefined) {
      this.notices.info(`These stairs already go ${wayWord(way)}, with tag ${used}.`);
      return;
    }
    const end = { objectId: object?.id ?? crypto.randomUUID(), ...(object ? {} : spot) };
    const foot = inHand.foot;
    if (!foot) {
      this.inHand.set({ foot: { ...end, at: spot } });
      return;
    }
    if (foot.objectId === end.objectId || (foot.at.x === spot.x && foot.at.y === spot.y)) {
      this.notices.info('That is the foot of the stairs. Click where their top is.');
      return;
    }
    const tag = this.nextTag();
    const other = withTag(map.objects, tag, '');
    if (other) {
      this.notices.warning(`Tag ${tag} is on ${stairsName(other)} already. Use another tag.`);
      return;
    }
    const from: StairsEnd = { objectId: foot.objectId, ...('x' in foot ? foot.at : {}) };
    const again = (undoId: string) => this.objectCommands.makeStairs(from, end, tag, undoId);
    const undoId = crypto.randomUUID();
    this.making.set({
      mapId: map.id,
      foot: from.objectId,
      top: end.objectId,
      tag,
      undoId,
      again,
    });
    this.typed.set(null);
    this.inHand.set({ foot: null });
    again(undoId);
  }

  /** The stairs sent are on the map: the GM is told, and that the players do not see them yet. */
  private tellMade(objects: readonly MapObject[]): void {
    const made = this.making();
    if (!made || made.mapId !== this.store.activeMapId()) {
      return;
    }
    const has = (id: string, way: StairsGoing) =>
      objects.find((o) => o.id === id && stairsKey(tagOf(o, way) ?? '') === stairsKey(made.tag));
    const foot = has(made.foot, 'UP');
    const top = has(made.top, 'DOWN');
    if (!foot || !top) {
      return;
    }
    this.making.set(null);
    const text = `Stairs ${made.tag} made`;
    const hidden = [foot, top].filter((o) => !o.revealed).map((o) => o.id);
    if (!hidden.length) {
      this.undo.deleted(made.undoId, text, made.again, made.mapId);
      return;
    }
    this.undo.done(made.undoId, text, made.again, made.mapId);
    this.notices.info(`${text}. Players cannot use them while they are hidden.`, {
      label: hidden.length > 1 ? 'Show both' : 'Show them',
      run: () => this.reveal(hidden),
    });
  }

  /** Shows the objects of the shown map to the players. */
  private reveal(ids: readonly string[]): void {
    for (const object of this.store.activeMap()?.objects ?? []) {
      if (ids.includes(object.id) && !object.revealed) {
        this.objectCommands.updateObject(objectCommand(object, { revealed: true }));
      }
    }
  }

  private readonly untagged: UntaggedStairs[] = [];
  private untaggedTimer: ReturnType<typeof setTimeout> | null = null;

  /** Stairs came onto a map without tags that others there have: the GM is told which. */
  private tellUntagged(): void {
    this.untaggedTimer = null;
    const stairs = this.untagged.splice(0);
    const tags = [...new Set(stairs.flatMap((s) => s.tags))];
    const taken = `${tags.join(', ')} ${tags.length > 1 ? 'are' : 'is'} taken on this map.`;
    this.notices.warning(
      stairs.length > 1
        ? `${stairs.length} stairs came without their tags: ${taken}`
        : `${stairs[0].name} came without its ${tags.length > 1 ? 'tags' : 'tag'}: ${taken}`,
    );
  }
}
