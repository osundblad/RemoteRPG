import type { Glow, Wall } from '../../core/models';
import { bitAt, decodeBits } from '../fog-mask';
import { canvasOf, CellGrid, Fineness, fogPicture, sameWalls } from './fog-edges';

/** A picture and where on the board it goes, in board pixels. */
export interface Placed {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Light is soft, and there may be many lamps: a coarser picture than the fog's will do. */
const FINENESS: Fineness = { pixel: 4, maxSide: 512 };

/** How many pixels the pictures kept have together at most, 64 MB of them: some hundreds of torches. */
const MOST_KEPT = 1 << 24;

/**
 * Pictures of the cells each lamp lights, soft at the edges but stopping at the walls known, as the fog's (see
 * {@link fogPicture}). Those of the lamps that light the same cells as last time, among the same walls, are kept: most
 * lamps stand still while the PCs move about.
 */
export class GlowPictures {
  private kept = new Map<string, Placed | null>();
  /** Those kept for the picture before, while the next is made. */
  private before = new Map<string, Placed | null>();
  private walls: readonly Wall[] = [];
  /** How many pixels those kept have together. */
  private pixels = 0;

  /** Starts on the pictures of a map with these walls. */
  begin(walls: readonly Wall[]): void {
    this.before = sameWalls(walls, this.walls) ? this.kept : new Map();
    this.kept = new Map();
    this.pixels = 0;
    this.walls = walls;
  }

  /** The picture of the cells the lamp lights; null without a canvas. One at a time, as all may not fit in memory. */
  of(glow: Glow): Placed | null {
    if (!glow.cells) {
      return null; // from a server gone back to an older version, until this tab is loaded again
    }
    const key = [glow.left, glow.top, glow.cellSize, glow.cols, glow.rows, glow.cells].join();
    const kept = this.kept.get(key);
    if (kept !== undefined) {
      return kept;
    }
    const picture = this.before.get(key) ?? pictureOf(glow, this.walls);
    const pixels = picture ? picture.canvas.width * picture.canvas.height : 0;
    if (this.pixels + pixels <= MOST_KEPT) {
      this.pixels += pixels;
      this.kept.set(key, picture);
    }
    return picture;
  }

  /** Lets go of the pictures of lamps not asked for since {@link begin}. */
  end(): void {
    this.before = new Map();
  }

  /** Lets go of all pictures. */
  forget(): void {
    this.begin([]);
    this.end();
  }
}

function pictureOf(glow: Glow, walls: readonly Wall[]): Placed | null {
  // A cell wider on every side than those that are lit, for the light to fade out in.
  const grid: CellGrid = {
    originX: glow.left - glow.cellSize,
    originY: glow.top - glow.cellSize,
    cellSize: glow.cellSize,
    cols: glow.cols + 2,
    rows: glow.rows + 2,
  };
  const bits = decodeBits(glow.cells);
  const alphas = new Uint8ClampedArray(grid.cols * grid.rows);
  for (let row = 0; row < glow.rows; row++) {
    for (let col = 0; col < glow.cols; col++) {
      if (bitAt(bits, row * glow.cols + col)) {
        alphas[(row + 1) * grid.cols + col + 1] = 255;
      }
    }
  }
  const width = grid.cols * grid.cellSize;
  const height = grid.rows * grid.cellSize;
  // A wall as near as two cells may stop some of it (see fogPicture).
  const margin = 2 * grid.cellSize;
  const near = walls.filter(
    (w) =>
      Math.max(w.x1, w.x2) >= grid.originX - margin &&
      Math.min(w.x1, w.x2) <= grid.originX + width + margin &&
      Math.max(w.y1, w.y2) >= grid.originY - margin &&
      Math.min(w.y1, w.y2) <= grid.originY + height + margin,
  );
  const canvas = canvasOf(fogPicture(grid, alphas, 0xffffff, near, FINENESS));
  return canvas && { canvas, left: grid.originX, top: grid.originY, width, height };
}
