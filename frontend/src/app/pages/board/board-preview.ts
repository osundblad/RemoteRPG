import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { areaSpots, placementAreas, tokenRect } from '../../board/placement-areas';
import { CampaignApiService } from '../../core/campaign-api.service';
import { BoardStore } from '../../core/board.store';
import { Floor, MapState, Token } from '../../core/models';
import { TokenMove } from '../../board/board-canvas';

/** The preview PC's id: never a real token's, whose ids are UUIDs. */
export const PREVIEW_PC_ID = 'preview-pc';

/** How long after the last change (a drag of the preview PC, a move on the board) the preview is asked for again. */
const REFETCH_MS = 150;

/** Where the preview PC stands, and on which map. */
export interface PreviewSpot {
  mapId: string;
  x: number;
  y: number;
}

/**
 * The GM's player view looks from a preview PC: a PC only the GM sees, put in the shown map's PC placement area and
 * dragged like the GM's own PC. The board then shows what the players would see if a PC stood there, the server
 * working it out from what they already know: nothing is saved, and the players get nothing new. The preview PC goes
 * when the GM goes back to the GM view, and starts again in the PC area of each map shown. Provided by the board page.
 */
@Injectable()
export class BoardPreview {
  private readonly store = inject(BoardStore);
  private readonly campaignApi = inject(CampaignApiService);

  /** Where the preview PC stands; null outside the GM's player view. */
  readonly spot = signal<PreviewSpot | null>(null);
  /** The shown map as the server worked it out with the preview PC; null until it has answered. */
  private readonly fetched = signal<MapState | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;

  /** Whether the GM looks as the players do, from the preview PC. */
  readonly active = computed(() => this.store.isGm() && this.store.viewAsPlayers());

  /**
   * The shown map as the board and the panels show it: in the player view, what the players have with what the preview
   * PC sees besides (its fog, and the tokens, objects, walls, drawings and floors it brings into view). What the players have
   * comes from the board as it is now, so moves show at once, not only once the preview is asked for again.
   */
  readonly shownMap = computed<MapState | null>(() => {
    const map = this.store.activeMap();
    const preview = this.fetched();
    if (!map || !preview || preview.id !== map.id || !this.active()) {
      return map;
    }
    return {
      ...map,
      fog: preview.fog,
      glows: preview.glows,
      tokens: withExtra(map.tokens, preview.tokens),
      objects: withExtra(map.objects, preview.objects),
      // The preview PC may look at more of a wall than the PCs have: its walls go first.
      walls: withExtra(preview.walls, map.walls),
      strokes: withExtra(map.strokes, preview.strokes),
      floors: inStack(withExtra(map.floors ?? [], preview.floors ?? [])),
    };
  });

  /** The preview PC as the board draws it: a PC of the GM's, so it is dragged like one. */
  readonly token = computed<Token | null>(() => {
    const spot = this.spot();
    const map = this.store.activeMap();
    const me = this.store.me();
    if (!spot || !map || spot.mapId !== map.id || !me) {
      return null;
    }
    return {
      id: PREVIEW_PC_ID,
      type: 'PC',
      label: 'Preview PC',
      description: 'Only you see this PC. Drag it to see what the players would see from there.',
      x: spot.x,
      y: spot.y,
      color: '#e0b050',
      ownerParticipantId: me.participantId,
      imageId: null,
      visionRadius: map.defaultVisionRadius,
      revealed: true,
      characterId: null,
      rotation: 0,
      acted: false,
      states: [],
      wounds: [],
    };
  });

  /** The map the board draws: the shown map with the preview PC on it. */
  readonly canvasMap = computed<MapState | null>(() => {
    const map = this.shownMap();
    const token = this.token();
    return map && token ? { ...map, tokens: [...map.tokens, token] } : map;
  });

  constructor() {
    // The preview PC starts on a free square of the PC placement area, as a new PC would, of each map shown.
    effect(() => {
      const map = this.store.activeMap();
      if (!this.active() || !map) {
        untracked(() => this.stop());
        return;
      }
      if (untracked(() => this.spot())?.mapId === map.id) {
        return;
      }
      const [start] = areaSpots(
        placementAreas(map).pc,
        map,
        [{ width: 1, height: 1 }],
        map.tokens.map(tokenRect),
      );
      untracked(() => {
        this.fetched.set(null);
        this.spot.set({ mapId: map.id, x: start.x, y: start.y });
      });
    });
    // Asked for again when the preview PC moves, or anything on the board changes what it could see.
    effect(() => {
      const spot = this.spot();
      this.store.activeMap();
      if (spot) {
        untracked(() => this.schedule(spot));
      }
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** Whether a move is the preview PC's, which never goes to the server. */
  isPreview(move: TokenMove): boolean {
    return move.tokenId === PREVIEW_PC_ID;
  }

  /** The GM dragged the preview PC. */
  move(move: TokenMove): void {
    const spot = this.spot();
    if (spot) {
      this.spot.set({ ...spot, x: move.x, y: move.y });
    }
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.generation++;
    this.spot.set(null);
    this.fetched.set(null);
  }

  private schedule(spot: PreviewSpot): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(spot), REFETCH_MS);
  }

  private async load(spot: PreviewSpot): Promise<void> {
    const sessionId = this.store.me()?.sessionId;
    if (!sessionId) {
      return;
    }
    const generation = ++this.generation;
    try {
      const map = await firstValueFrom(
        this.campaignApi.previewMap(sessionId, spot.mapId, spot.x, spot.y),
      );
      if (generation === this.generation) {
        this.fetched.set(map);
      }
    } catch {
      // The last preview stays; the players' own view shows until the next one arrives.
    }
  }
}

/** Floors bottom first, as the board draws them. */
function inStack(floors: Floor[]): Floor[] {
  return floors.sort((a, b) => a.stackOrder - b.stackOrder);
}

/** The things as they are now, and those only the preview brings into view. */
function withExtra<T extends { id: string }>(now: readonly T[], preview: readonly T[]): T[] {
  const known = new Set(now.map((t) => t.id));
  return [...now, ...preview.filter((t) => !known.has(t.id))];
}
