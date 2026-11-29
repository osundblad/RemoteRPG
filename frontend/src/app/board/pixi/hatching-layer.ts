import { Container, Graphics } from 'pixi.js';
import type { Floor, Wall } from '../../core/models';
import type { RenderState } from './board-api';
import { BoardContext, GRID_SIZE } from './board-context';
import {
  CellRange,
  HATCH_CELL,
  HATCH_MARGIN,
  HATCH_WIDTH,
  Hatching,
  hatchingInCells,
  isThinWall,
} from './hatching';
import { colorNumber, wallColor } from './wall-shapes';

/** How many cells of the hatching wide and high a part of the board drawn on its own is: about nine squares. */
export const CHUNK_CELLS = 32;
/** The side of such a part, in map pixels. */
const CHUNK = CHUNK_CELLS * HATCH_CELL;
/** How far the hatching reaches from a wall at most, in map pixels: the band and a stroke's length past it. */
const REACH = HATCH_MARGIN;
/** How long the board works on its hatching at a time before it lets the browser draw, in milliseconds. */
const SLICE_MS = 8;

/** Computes the hatching of some cells from the walls and floors near them (see {@link hatchingInCells}). */
export type HatchCells = (
  walls: readonly Wall[],
  floors: readonly Floor[],
  cells: CellRange,
  colorOf: (wall: Wall) => number,
) => Hatching[];

/** A part of the board, drawn on its own from the walls and floors near it. */
interface Chunk {
  ci: number;
  cj: number;
  graphics: Graphics;
  /** The thin walls and the floors within reach of it, as it was last drawn from (or is waiting to be). */
  walls: readonly Wall[];
  floors: readonly Floor[];
  isGm: boolean;
  /** The map's hatching color, #rrggbb; null for the walls' colors. */
  color: string | null;
}

/**
 * The map's Dyson hatching on the board, when the GM has turned it on: the rock outside the thin walls that bound a
 * room hatched, as {@link hatchingInCells} draws it for the hand-drawn picture, in crisp lines of the map's hatching
 * color, or of the walls' colors when it has none.
 * Each browser draws it from the walls and floors it has: the players only get those they have explored (secret doors
 * as plain walls), so their hatching shows nothing they do not know, and it lies over the fog, as the walls do.
 *
 * The board is drawn in parts about nine squares across, only those near a thin wall. A part is drawn again only when
 * the thin walls or floors near it change (opening a door or moving a token changes none), a few at a time, those in
 * sight first, so a large map never holds the board up; until then it shows what it showed. Zoomed far out it fades
 * away, as the grid does.
 */
export class HatchingLayer {
  readonly layer = new Container();
  private readonly chunks = new Map<string, Chunk>();
  private readonly waiting = new Set<string>();
  private mapId: string | null = null;
  private lastWalls: readonly Wall[] | null = null;
  private lastFloors: readonly Floor[] | null = null;
  private lastIsGm = false;
  private lastColor: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly hatch: HatchCells = hatchingInCells,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.layer.eventMode = 'none';
    this.fitToZoom();
  }

  /** Follows the state: the map's hatching when it is on, nothing when it is off or there is no map. */
  sync(state: RenderState | null): void {
    if (!state?.hatching) {
      this.clear();
      return;
    }
    if (state.mapId !== this.mapId) {
      this.clear();
      this.mapId = state.mapId;
    }
    const floors = state.floors ?? [];
    if (
      state.walls === this.lastWalls &&
      floors === this.lastFloors &&
      state.isGm === this.lastIsGm &&
      state.hatchingColor === this.lastColor
    ) {
      return;
    }
    this.lastWalls = state.walls;
    this.lastFloors = floors;
    this.lastIsGm = state.isGm;
    this.lastColor = state.hatchingColor;
    const thin = state.walls.filter(isThinWall);
    const wanted = floors.length > 0 ? this.chunksNear(thin) : new Map<string, [number, number]>();
    for (const [key, chunk] of this.chunks) {
      if (!wanted.has(key)) {
        chunk.graphics.destroy();
        this.chunks.delete(key);
        this.waiting.delete(key);
      }
    }
    const floorBoxes = floors.map((f) => ({ floor: f, box: boxOf(f.points) }));
    for (const [key, [ci, cj]] of wanted) {
      const area = grown(chunkRect(ci, cj), REACH);
      const near = thin.filter((w) => meets(area, wallBox(w)));
      const nearFloors = floorBoxes.filter(({ box }) => meets(area, box)).map(({ floor }) => floor);
      let chunk = this.chunks.get(key);
      if (!chunk) {
        const graphics = new Graphics();
        this.layer.addChild(graphics);
        chunk = {
          ci,
          cj,
          graphics,
          walls: near,
          floors: nearFloors,
          isGm: state.isGm,
          color: state.hatchingColor,
        };
        this.chunks.set(key, chunk);
        this.waiting.add(key);
      } else if (
        chunk.isGm !== state.isGm ||
        chunk.color !== state.hatchingColor ||
        !sameAll(chunk.walls, near, sameWall) ||
        !sameAll(chunk.floors, nearFloors, sameFloor)
      ) {
        chunk.walls = near;
        chunk.floors = nearFloors;
        chunk.isGm = state.isGm;
        chunk.color = state.hatchingColor;
        this.waiting.add(key);
      }
    }
    this.schedule();
  }

  /** Fades the hatching away as the squares get small on the screen, as the grid does: from 32 down to 6 pixels. */
  fitToZoom(): void {
    const squareOnScreen = GRID_SIZE * this.board.view.scale;
    this.layer.alpha = Math.max(0, Math.min(1, (squareOnScreen - 6) / 26));
  }

  /** Lets go of all it draws, and of the work still waiting. */
  destroy(): void {
    this.clear();
    this.layer.destroy({ children: true });
  }

  /** Nothing drawn and nothing waiting: no map, or one without hatching. */
  private clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (const chunk of this.chunks.values()) {
      chunk.graphics.destroy();
    }
    this.chunks.clear();
    this.waiting.clear();
    this.mapId = null;
    this.lastWalls = null;
    this.lastFloors = null;
    this.lastColor = null;
  }

  /** The parts of the board within reach of a thin wall, by key, each as its column and row. */
  private chunksNear(walls: readonly Wall[]): Map<string, [number, number]> {
    const { x, y, width, height } = this.board.view.board;
    const [maxI, maxJ] = [Math.floor((x + width) / CHUNK), Math.floor((y + height) / CHUNK)];
    const [minI, minJ] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK)];
    const out = new Map<string, [number, number]>();
    for (const wall of walls) {
      const box = grown(wallBox(wall), REACH);
      for (
        let ci = Math.max(minI, Math.floor(box.left / CHUNK));
        ci <= Math.min(maxI, Math.floor(box.right / CHUNK));
        ci++
      ) {
        for (
          let cj = Math.max(minJ, Math.floor(box.top / CHUNK));
          cj <= Math.min(maxJ, Math.floor(box.bottom / CHUNK));
          cj++
        ) {
          out.set(`${ci},${cj}`, [ci, cj]);
        }
      }
    }
    return out;
  }

  /** Draws the parts waiting, a slice of time at a time, those nearest the middle of the view first. */
  private schedule(): void {
    if (this.timer !== null || this.waiting.size === 0) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.work();
    }, 0);
  }

  private work(): void {
    const start = this.now();
    const view = this.board.view.viewRect();
    const [mx, my] = [view.x + view.width / 2, view.y + view.height / 2];
    const order = [...this.waiting]
      .map((key) => this.chunks.get(key)!)
      .sort((a, b) => distance(a, mx, my) - distance(b, mx, my));
    for (const chunk of order) {
      this.draw(chunk);
      this.waiting.delete(`${chunk.ci},${chunk.cj}`);
      if (this.now() - start >= SLICE_MS) {
        break;
      }
    }
    this.board.requestRender();
    this.schedule();
  }

  /** Draws a part of the board anew, its strokes in the map's hatching color, or the colors of the walls they lie along. */
  private draw(chunk: Chunk): void {
    const isGm = chunk.isGm;
    const chosen = chunk.color === null ? null : colorNumber(chunk.color);
    const cells: CellRange = {
      i0: chunk.ci * CHUNK_CELLS,
      i1: (chunk.ci + 1) * CHUNK_CELLS - 1,
      j0: chunk.cj * CHUNK_CELLS,
      j1: (chunk.cj + 1) * CHUNK_CELLS - 1,
    };
    const g = chunk.graphics;
    g.clear();
    for (const { color, strokes } of this.hatch(
      chunk.walls,
      chunk.floors,
      cells,
      (w) => chosen ?? wallColor(w, isGm).color,
    )) {
      for (const [x1, y1, x2, y2] of strokes) {
        g.moveTo(x1, y1).lineTo(x2, y2);
      }
      g.stroke({ width: HATCH_WIDTH, color, cap: 'round' });
    }
  }
}

/** A box in map pixels: its left, top, right and bottom. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function chunkRect(ci: number, cj: number): Box {
  return { left: ci * CHUNK, top: cj * CHUNK, right: (ci + 1) * CHUNK, bottom: (cj + 1) * CHUNK };
}

function wallBox(w: Wall): Box {
  return {
    left: Math.min(w.x1, w.x2),
    top: Math.min(w.y1, w.y2),
    right: Math.max(w.x1, w.x2),
    bottom: Math.max(w.y1, w.y2),
  };
}

function boxOf(points: readonly number[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let k = 0; k + 1 < points.length; k += 2) {
    box.left = Math.min(box.left, points[k]);
    box.right = Math.max(box.right, points[k]);
    box.top = Math.min(box.top, points[k + 1]);
    box.bottom = Math.max(box.bottom, points[k + 1]);
  }
  return box;
}

function grown(b: Box, by: number): Box {
  return { left: b.left - by, top: b.top - by, right: b.right + by, bottom: b.bottom + by };
}

function meets(a: Box, b: Box): boolean {
  return a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
}

/** How far the middle of a part of the board is from (x, y), in map pixels. */
function distance(chunk: Chunk, x: number, y: number): number {
  return Math.hypot((chunk.ci + 0.5) * CHUNK - x, (chunk.cj + 0.5) * CHUNK - y);
}

/** Whether the two lists hold the same things, in the same order. */
function sameAll<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
  return a.length === b.length && a.every((x, k) => x === b[k] || same(x, b[k]));
}

/** Whether the walls are hatched alike: where they are, what they are, and how they look. */
function sameWall(a: Wall, b: Wall): boolean {
  return (
    a.id === b.id &&
    a.x1 === b.x1 &&
    a.y1 === b.y1 &&
    a.x2 === b.x2 &&
    a.y2 === b.y2 &&
    a.kind === b.kind &&
    a.revealed === b.revealed &&
    a.thickness === b.thickness &&
    a.color === b.color
  );
}

/** Whether the floors tell room from rock alike: the same floor, with the same corners. */
function sameFloor(a: Floor, b: Floor): boolean {
  return (
    a.id === b.id &&
    a.points.length === b.points.length &&
    a.points.every((v, k) => v === b.points[k])
  );
}
