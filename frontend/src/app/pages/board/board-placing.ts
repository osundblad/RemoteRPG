import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { Adding, AddedToMap, AddToMap, MadeText } from '../../board/add-to-map';
import { Spot } from '../../board/free-spots';
import { PlacementKind } from '../../board/placement-areas';
import { containsPoint } from '../../board/rect';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { MapState, PlacementArea } from '../../core/models';
import { NoticeService } from '../../ui/notices';
import { lazyBoardView } from './board-view';
import { BoardUndo } from './board-undo';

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
    counts: Record<PlacementKind, number>;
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
  announce(kind: PlacementKind, names: readonly (string | null)[], spots: readonly Spot[]): void {
    const rect = this.view().viewRect();
    if (!rect || !spots.length || !names.length) {
      return;
    }
    if (spots.some((p) => containsPoint(rect, p))) {
      return;
    }
    const shown = this.notices.notices().some((n) => n.id === this.placed?.id);
    const counts = { pc: 0, npc: 0, object: 0, ...(shown ? this.placed?.counts : {}) };
    counts[kind] += names.length;
    const total = counts.pc + counts.npc + counts.object;
    const name = total === 1 ? names[0] : null;
    const { x, y } = spots[0];
    this.dropPlaced();
    const id = this.notices.info(placedText(counts, name), {
      label: 'Show',
      run: () => this.view().centerOn(x, y),
    });
    this.placed = { id, counts, name };
  }

  /**
   * Adds what forms of table projects made to the shown map, with the hit location tables the NPCs name that the
   * campaign lacks (see {@link AddToMap.addBringing}; {@code projectId}: the project they were rolled from); null while
   * there is no map.
   */
  addMade(texts: readonly MadeText[], projectId?: string): Adding {
    const announce = (added: AddedToMap | null) => {
      added?.placed.forEach(({ kind, names, spots }) => this.announce(kind, names, spots));
      return added;
    };
    const adding = this.adder.addBringing(texts, projectId, (mapId) => this.undo.adding(mapId));
    return adding instanceof Promise ? adding.then(announce) : announce(adding);
  }
}
