import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SQUARE_PX } from '../../board/board-growth';
import { Spot } from '../../board/free-spots';
import {
  areaHexSpots,
  areaSpots,
  overlaps,
  placementAreas,
  Rect,
  tokenRect,
} from '../../board/placement-areas';
import { CampaignApiService } from '../../core/campaign-api.service';
import { BoardStore } from '../../core/board.store';
import { hexAt, hexCentre, hexesWithin, hexFootprint, isHexes } from '../../core/hexes';
import { Floor, MapState, Token } from '../../core/models';
import { sizeOf } from '../../core/token-size';
import { TokenMove } from '../../board/board-canvas';
import { lazyBoardView } from './board-view';

/** The preview PC's id: never a real token's, whose ids are UUIDs. */
export const PREVIEW_PC_ID = 'preview-pc';

/** How long after the last change (a drag of the preview PC, a move on the board) the preview is asked for again. */
const REFETCH_MS = 150;

/** How far from the middle of the view the search for a free square or hex goes, in steps. */
const MAX_RINGS = 30;

/** Where the preview PC stands, and on which map. */
export interface PreviewSpot {
  mapId: string;
  x: number;
  y: number;
}

/**
 * The GM's player view looks from a preview PC: a PC only the GM sees, dragged like the GM's own PC. It starts where the
 * GM can see it without panning (see {@link previewStart}). The board then shows what the players would see if a PC
 * stood there, the server working it out from what they already know: nothing is saved, and the players get nothing
 * new. The preview PC goes when the GM goes back to the GM view, and starts again on each map shown. Provided by the
 * board page.
 */
@Injectable()
export class BoardPreview {
  private readonly store = inject(BoardStore);
  private readonly campaignApi = inject(CampaignApiService);
  private readonly view = lazyBoardView();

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
    // The preview PC starts on each map shown where the GM sees it: in the PC area if that is in view.
    effect(() => {
      const map = this.store.activeMap();
      if (!this.active() || !map) {
        untracked(() => this.stop());
        return;
      }
      if (untracked(() => this.spot())?.mapId === map.id) {
        return;
      }
      untracked(() => {
        const start = previewStart(map, this.view().viewRect());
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

/**
 * Where the preview PC starts on a map, given the part of it the GM sees ({@code view}, null before the board is
 * drawn): on the free square (or hex) of the PC placement area where a new PC would go, when that is wholly in view,
 * so that it shows what arriving PCs see; else on the free one nearest the middle of the view, so that the GM need not
 * pan to find it.
 */
export function previewStart(map: MapState, view: Rect | null): Spot {
  const shape = map.gridShape;
  const area = placementAreas(map).pc;
  const [inArea] = isHexes(shape)
    ? areaHexSpots(area, map, [1], map.tokens, shape)
    : areaSpots(area, map, [{ width: 1, height: 1 }], map.tokens.map(tokenRect));
  if (!view || inside(squareAt(inArea), view)) {
    return inArea;
  }
  const middle = {
    x: clamp(view.x + view.width / 2, map.originX, map.originX + map.worldWidth),
    y: clamp(view.y + view.height / 2, map.originY, map.originY + map.worldHeight),
  };
  const near = (a: Spot, b: Spot) =>
    Math.hypot(a.x - middle.x, a.y - middle.y) - Math.hypot(b.x - middle.x, b.y - middle.y) ||
    a.y - b.y ||
    a.x - b.x;
  return candidates(map, middle).sort(near)[0] ?? inArea;
}

/** The free places for a token of one square around a point on the board, as far as the search goes. */
function candidates(map: MapState, middle: Spot): Spot[] {
  const onBoard = (p: Spot) =>
    p.x >= map.originX &&
    p.x <= map.originX + map.worldWidth &&
    p.y >= map.originY &&
    p.y <= map.originY + map.worldHeight;
  const shape = map.gridShape;
  if (isHexes(shape)) {
    const key = (q: number, r: number) => `${q},${r}`;
    const taken = new Set(
      map.tokens.flatMap((t) =>
        hexFootprint(shape, t.x, t.y, sizeOf(t)).map((hex) => key(hex.q, hex.r)),
      ),
    );
    return hexesWithin(hexAt(shape, middle.x, middle.y), MAX_RINGS)
      .filter((hex) => !taken.has(key(hex.q, hex.r)))
      .map((hex) => hexCentre(shape, hex))
      .filter(onBoard);
  }
  const occupied = map.tokens.map(tokenRect);
  const col = Math.floor((middle.x - map.originX) / SQUARE_PX);
  const row = Math.floor((middle.y - map.originY) / SQUARE_PX);
  const spots: Spot[] = [];
  for (let dy = -MAX_RINGS; dy <= MAX_RINGS; dy++) {
    for (let dx = -MAX_RINGS; dx <= MAX_RINGS; dx++) {
      const square = {
        x: map.originX + (col + dx) * SQUARE_PX,
        y: map.originY + (row + dy) * SQUARE_PX,
        width: SQUARE_PX,
        height: SQUARE_PX,
      };
      const inBoard =
        onBoard(square) && onBoard({ x: square.x + SQUARE_PX, y: square.y + SQUARE_PX });
      if (inBoard && occupied.every((t) => !overlaps(t, square))) {
        spots.push({ x: square.x + SQUARE_PX / 2, y: square.y + SQUARE_PX / 2 });
      }
    }
  }
  return spots;
}

/** The square a token of one square standing at a point covers. */
function squareAt(p: Spot): Rect {
  return { x: p.x - SQUARE_PX / 2, y: p.y - SQUARE_PX / 2, width: SQUARE_PX, height: SQUARE_PX };
}

/** Whether a rectangle lies wholly inside another. */
function inside(a: Rect, b: Rect): boolean {
  return (
    a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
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
