import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Adding, AddedToMap, AddToMap, MadeText } from '../../board/add-to-map';
import { Spot } from '../../board/free-spots';
import { Arrival } from '../../board/pc-arrival';
import { PlacementKind, tokenKind } from '../../board/placement-areas';
import { containsPoint } from '../../board/rect';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { MapState, PlacementArea, TokenType } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { lazyBoardView } from './board-view';
import { BoardUndo } from './board-undo';

/** Where new things went: a placement area, or for PCs beside the party (see arrivals). */
export type PlacedKind = PlacementKind | 'party';

const NOTHING_PLACED: Record<PlacedKind, number> = { party: 0, pc: 0, npc: 0, object: 0 };

/** What is put in each place is called in the notice, for one thing and for several. */
const AREA_WORDS: Record<PlacedKind, { one: string; many: string }> = {
  party: { one: 'PC', many: 'PCs' },
  pc: { one: 'PC', many: 'PCs' },
  npc: { one: 'NPC', many: 'NPCs' },
  object: { one: 'object', many: 'objects' },
};

/**
 * The notice's words for what was added out of view: by name for one thing, else how many of each kind, and in which
 * area, or that they are beside the party.
 */
export function placedText(
  placed: Partial<Record<PlacedKind, number>>,
  name: string | null,
): string {
  const counts = { ...NOTHING_PLACED, ...placed };
  const kinds = (['party', 'pc', 'npc', 'object'] as const).filter((kind) => counts[kind] > 0);
  const total = kinds.reduce((sum, kind) => sum + counts[kind], 0);
  if (kinds.length === 1) {
    const words = AREA_WORDS[kinds[0]];
    const where = kinds[0] === 'party' ? 'beside the party' : `in the ${words.one} area`;
    if (total === 1) {
      return `${name ?? `A new ${words.one}`} is ${where}.`;
    }
    return `${total} new ${words.many} are ${where}.`;
  }
  const parts = kinds.map((kind) => {
    const n = counts[kind];
    const things = `${n} new ${n === 1 ? AREA_WORDS[kind].one : AREA_WORDS[kind].many}`;
    return kind === 'party' ? `${things} beside the party` : things;
  });
  const where = counts.party ? 'on the map' : 'in their placement areas';
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} are ${where}.`;
}

/** The field of a map that holds each kind's own placement area. */
const AREA_FIELDS = {
  pc: 'pcArea',
  npc: 'npcArea',
  object: 'objectArea',
} as const satisfies Record<PlacementKind, keyof MapState>;

/**
 * Where new PCs, NPCs and objects go: the shown map's placement areas, which the GM may edit on the board, and the
 * notice that tells where new things went when that is out of view. Provided by the board page.
 */
@Injectable()
export class BoardPlacing {
  private readonly store = inject(BoardStore);
  private readonly adder = inject(AddToMap);
  private readonly undo = inject(BoardUndo);
  private readonly mapCommands = inject(MapCommands);
  private readonly view = lazyBoardView();
  private readonly notices = inject(NoticeService);

  constructor() {
    // Its Show button works on this board only.
    inject(DestroyRef).onDestroy(() => this.dropPlaced());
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

  /**
   * The notice saying where new things went, while it shows: what it counts, per kind, and the name of what it is
   * about while that is one thing.
   */
  private placed: {
    id: number;
    counts: Record<PlacedKind, number>;
    name: string | null;
  } | null = null;

  private dropPlaced(): void {
    if (this.placed) {
      this.notices.dismiss(this.placed.id);
      this.placed = null;
    }
  }

  /**
   * Tells where new things went when none of them is in view, so that adding one off screen does not look like nothing
   * happened. {@code names} are what was added, of one kind (null for things without one). While the notice shows, more
   * added out of view join it, so adding several one after the other gives one notice that counts them all; its Show
   * button goes to the latest.
   */
  announce(kind: PlacedKind, names: readonly (string | null)[], spots: readonly Spot[]): void {
    const rect = this.view().viewRect();
    if (!rect || !spots.length || !names.length) {
      return;
    }
    if (spots.some((p) => containsPoint(rect, p))) {
      return;
    }
    const shown = this.notices.notices().some((n) => n.id === this.placed?.id);
    const counts = { ...NOTHING_PLACED, ...(shown ? this.placed?.counts : {}) };
    counts[kind] += names.length;
    const total = counts.party + counts.pc + counts.npc + counts.object;
    const name = total === 1 ? names[0] : null;
    const { x, y } = spots[0];
    this.dropPlaced();
    const id = this.notices.info(placedText(counts, name), {
      label: 'Show',
      run: () => this.view().centerOn(x, y),
    });
    this.placed = { id, counts, name };
  }

  /** Tells of new PCs or NPCs, as {@link announce}: those beside the party, and those in their area. */
  announceArrivals(type: TokenType, names: readonly string[], spots: readonly Arrival[]): void {
    for (const beside of [true, false]) {
      const chosen = spots.flatMap((spot, i) => (spot.beside === beside ? [i] : []));
      this.announce(
        beside ? 'party' : tokenKind(type),
        chosen.map((i) => names[i]),
        chosen.map((i) => spots[i]),
      );
    }
  }

  /**
   * Adds what forms of table projects made to the shown map, with the hit location tables the NPCs name that the
   * campaign lacks (see {@link AddToMap.addBringing}; {@code projectId}: the project they were rolled from); null while
   * there is no map.
   */
  addMade(texts: readonly MadeText[], projectId?: string): Adding {
    const announce = (added: AddedToMap | null) => {
      added?.placed.forEach((placed) =>
        placed.kind === 'object'
          ? this.announce('object', placed.names, placed.spots)
          : this.announceArrivals(placed.type, placed.names, placed.spots),
      );
      return added;
    };
    const adding = this.adder.addBringing(texts, projectId, (mapId) => this.undo.adding(mapId));
    return adding instanceof Promise ? adding.then(announce) : announce(adding);
  }
}
