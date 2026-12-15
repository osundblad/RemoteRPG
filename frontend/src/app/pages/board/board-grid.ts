import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { BoardStore } from '../../core/board.store';
import { MapCommands } from '../../core/commands/map-commands';
import { isHexes } from '../../core/hexes';
import type { GridShape, MapState } from '../../core/models';
import { NoticeService } from '../../ui/notices';

/** Where a PC/NPC was, by its id. */
type Places = Map<string, { x: number; y: number }>;

/**
 * The shape of the shown map's grid, squares or hexes, and the GM's change of it. The server moves the PCs/NPCs into
 * the new grid (when tokens may not land anywhere) and sends their moves before the map's, so once the map shows the
 * new shape every move is in: then the GM is told what moved, with Undo, which puts back the grid and those tokens.
 * Changes made one after another while the notice shows are taken back together. Provided by the board page.
 */
@Injectable()
export class BoardGrid {
  private readonly store = inject(BoardStore);
  private readonly mapCommands = inject(MapCommands);
  private readonly notices = inject(NoticeService);

  /** A change sent and not seen back yet: its map, the shape it was and is to be, and where each PC/NPC was. */
  private pending: { mapId: string; from: GridShape; to: GridShape; places: Places } | null = null;
  /** The notice of what the last change moved, while it shows: what Undo puts back. */
  private told: { id: number; mapId: string; from: GridShape; places: Places } | null = null;

  /** The shown map's grid. */
  readonly shape = computed<GridShape>(() => this.store.activeMap()?.gridShape ?? 'SQUARES');

  constructor() {
    effect(() => {
      const maps = this.store.board()?.maps;
      untracked(() => this.seen(maps ?? []));
    });
  }

  /** GM: makes the shown map's grid squares or hexes; nothing when it already is. */
  setShape(shape: GridShape): void {
    const map = this.store.activeMap();
    const from = map?.gridShape ?? 'SQUARES';
    if (!map || from === shape) {
      return;
    }
    const earlier = this.stillTold(map.id);
    this.pending = {
      mapId: map.id,
      from: earlier?.from ?? from,
      to: shape,
      places: new Map([...placesOf(map), ...(earlier?.places ?? [])]),
    };
    this.mapCommands.setGridShape(shape, null, map.id);
  }

  /** Tells what a change moved once its map shows the new shape. */
  private seen(maps: readonly MapState[]): void {
    const pending = this.pending;
    const map = pending && maps.find((m) => m.id === pending.mapId);
    if (!pending || !map || (map.gridShape ?? 'SQUARES') !== pending.to) {
      return;
    }
    this.pending = null;
    const earlier = this.stillTold(map.id);
    if (earlier) {
      this.notices.dismiss(earlier.id);
      this.told = null;
    }
    const moved: Places = new Map();
    for (const token of map.tokens) {
      const was = pending.places.get(token.id);
      if (was && (was.x !== token.x || was.y !== token.y)) {
        moved.set(token.id, was);
      }
    }
    if (moved.size === 0) {
      return;
    }
    const one = moved.size === 1 ? map.tokens.find((t) => moved.has(t.id))?.label : null;
    const cells = isHexes(pending.to) ? 'hexes' : 'squares';
    const into = one
      ? `the nearest ${isHexes(pending.to) ? 'hex' : 'square'}`
      : `the nearest ${cells}`;
    const id = this.notices.info(
      `${map.name} has ${shapeWords(pending.from, pending.to)} now. ${one ?? `${moved.size} PCs and NPCs`} moved into ${into}.`,
      { label: 'Undo', run: () => this.undo(map.id, pending.from, moved) },
    );
    this.told = { id, mapId: map.id, from: pending.from, places: moved };
  }

  /** Puts back a map's grid and the PCs/NPCs a change moved, exactly where they were. */
  private undo(mapId: string, from: GridShape, places: Places): void {
    this.told = null;
    this.mapCommands.setGridShape(
      from,
      [...places].map(([tokenId, at]) => ({ tokenId, x: at.x, y: at.y })),
      mapId,
    );
  }

  /** The notice of an earlier change of this map, while it still shows. */
  private stillTold(mapId: string): BoardGrid['told'] {
    const told = this.told;
    return told?.mapId === mapId && this.notices.notices().some((n) => n.id === told.id)
      ? told
      : null;
  }
}

/** Where each PC/NPC on a map is. */
function placesOf(map: MapState): Places {
  return new Map(map.tokens.map((t) => [t.id, { x: t.x, y: t.y }]));
}

/** What a map's grid became, in the notice: "hexes", "squares", or which hexes when it had hexes before. */
function shapeWords(from: GridShape, to: GridShape): string {
  if (to === 'SQUARES') {
    return 'squares';
  }
  if (from === 'SQUARES') {
    return 'hexes';
  }
  return to === 'HEX_FLAT' ? 'flat-top hexes' : 'pointy-top hexes';
}
