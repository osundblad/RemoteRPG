import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { AddedToMap, AddToMap, MadeText } from '../../board/add-to-map';
import { Spot } from '../../board/free-spots';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../../board/notice-time';
import { PlacementKind } from '../../board/placement-areas';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { MapState, PlacementArea } from '../../core/models';
import { lazyBoardView } from './board-view';

/** What a placement area is called in the notice, for one thing and for several. */
const AREA_WORDS: Record<PlacementKind, { one: string; many: string }> = {
  pc: { one: 'PC', many: 'PCs' },
  npc: { one: 'NPC', many: 'NPCs' },
  object: { one: 'object', many: 'objects' },
};

/**
 * The notice's words for what was added out of view: by name for one thing, else how many of each kind, and in which
 * area.
 */
export function placedText(counts: Record<PlacementKind, number>, name: string | null): string {
  const kinds = (['pc', 'npc', 'object'] as const).filter((kind) => counts[kind] > 0);
  const total = kinds.reduce((sum, kind) => sum + counts[kind], 0);
  if (kinds.length === 1) {
    const words = AREA_WORDS[kinds[0]];
    if (total === 1) {
      return `${name ?? `A new ${words.one}`} is in the ${words.one} area.`;
    }
    return `${total} new ${words.many} are in the ${words.one} area.`;
  }
  const parts = kinds.map((kind) => {
    const n = counts[kind];
    return `${n} new ${n === 1 ? AREA_WORDS[kind].one : AREA_WORDS[kind].many}`;
  });
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} are in their placement areas.`;
}

/** The field of a map that holds each kind's own placement area. */
const AREA_FIELDS = {
  pc: 'pcArea',
  npc: 'npcArea',
  object: 'objectArea',
} as const satisfies Record<PlacementKind, keyof MapState>;

/** Where new things went, when that is outside the view: the notice offers to show them. */
export interface PlacedNotice {
  text: string;
  x: number;
  y: number;
}

/**
 * Where new PCs, NPCs and objects go: the shown map's placement areas, which the GM may edit on the board, and the
 * notice that tells where new things went when that is out of view. Provided by the board page.
 */
@Injectable()
export class BoardPlacing {
  private readonly store = inject(BoardStore);
  private readonly adder = inject(AddToMap);
  private readonly mapCommands = inject(MapCommands);
  private readonly view = lazyBoardView();

  /**
   * Says where new PCs, NPCs or objects went when it is out of view, with a button to show them; fades away after a
   * while ({@link NOTICE_SHOWN_MS}).
   */
  readonly placedNotice = signal<PlacedNotice | null>(null);
  /** The notice is in the last part of its time, fading away. */
  readonly placedFading = signal(false);
  private placedNoticeTimer: ReturnType<typeof setTimeout> | undefined;
  private placedFadeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // The notice's timers would otherwise run on after the board is left.
    inject(DestroyRef).onDestroy(() => this.stopPlacedTimers());
  }

  /** The GM is editing the shown map's placement areas: they show on the board, to drag and resize. */
  readonly editingAreas = signal(false);

  /** Shows the placement areas on the board for the GM to move and resize, or hides them. */
  setEditingAreas(on: boolean): void {
    this.editingAreas.set(on);
  }

  /**
   * Stores where the shown map puts new PCs, NPCs or objects; null goes back to the default area. The other areas stay
   * as they are: a map's own, or the default.
   */
  setPlacementArea(kind: PlacementKind, area: PlacementArea | null): void {
    const map = this.store.activeMap();
    if (!map) {
      return;
    }
    const areas = {
      pcArea: map.pcArea ?? null,
      npcArea: map.npcArea ?? null,
      objectArea: map.objectArea ?? null,
    };
    areas[AREA_FIELDS[kind]] = area;
    this.mapCommands.setPlacementAreas(areas);
  }

  /** The notice's Show button: centres the view on where the new things went. */
  showPlaced(): void {
    const notice = this.placedNotice();
    if (notice) {
      this.view().centerOn(notice.x, notice.y);
      this.dismissPlaced();
    }
  }

  dismissPlaced(): void {
    this.stopPlacedTimers();
    this.placedNotice.set(null);
  }

  private stopPlacedTimers(): void {
    clearTimeout(this.placedNoticeTimer);
    clearTimeout(this.placedFadeTimer);
    this.placedFading.set(false);
  }

  /** What the notice showing now counts, per kind, and the name of what it is about while that is one thing. */
  private placed: { counts: Record<PlacementKind, number>; name: string | null } | null = null;

  /**
   * Tells where new things went when none of them is in view, so that adding one off screen does not look like nothing
   * happened. {@code names} are what was added, of one kind (null for things without one). While the notice shows, more
   * added out of view join it, so adding several one after the other gives one notice that counts them all; its Show
   * button goes to the latest.
   */
  announce(kind: PlacementKind, names: readonly (string | null)[], spots: readonly Spot[]): void {
    const rect = this.view().viewRect();
    if (!rect || !spots.length || !names.length) {
      return;
    }
    const inView = (p: Spot) =>
      p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
    if (spots.some(inView)) {
      return;
    }
    const before = this.placedNotice() ? this.placed : null;
    const counts = { pc: 0, npc: 0, object: 0, ...before?.counts };
    counts[kind] += names.length;
    const total = counts.pc + counts.npc + counts.object;
    this.placed = { counts, name: total === 1 ? names[0] : null };
    this.stopPlacedTimers();
    this.placedNotice.set({
      text: placedText(counts, this.placed.name),
      x: spots[0].x,
      y: spots[0].y,
    });
    this.placedFadeTimer = setTimeout(
      () => this.placedFading.set(true),
      NOTICE_SHOWN_MS - NOTICE_FADE_MS,
    );
    this.placedNoticeTimer = setTimeout(() => this.dismissPlaced(), NOTICE_SHOWN_MS);
  }

  /** Adds what forms of table projects made to the shown map; null while there is none. */
  addMade(texts: readonly MadeText[]): AddedToMap | null {
    const added = this.adder.add(texts);
    added?.placed.forEach(({ kind, names, spots }) => this.announce(kind, names, spots));
    return added;
  }
}
