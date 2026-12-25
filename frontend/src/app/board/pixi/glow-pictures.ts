import type { Glow, Wall } from '../../core/models';
import { decodeCells, decodeRuns } from '../fog-mask';
import {
  canvasOf,
  CellGrid,
  Fineness,
  fogPictureAmong,
  pixelsPerCell,
  sameCells,
  sameWalls,
  WallsAmong,
  wallsAmong,
} from './fog-edges';

/** A picture and where on the board it goes, in board pixels. */
export interface Placed {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Light is soft, and there may be many lamps: a coarser picture than the fog's will do, and a still coarser one when the
 * pictures of all of them would be more than are kept.
 */
const FINENESS: Fineness = { pixel: 4, maxSide: 512 };

/** How many pixels the pictures kept have together at most, 64 MB of them: some hundreds of torches. */
const MOST_KEPT = 1 << 24;

/** A board (its place and size in board pixels) with the walls known and the lamps, whose cells are all of its fog. */
export interface LitBoard {
  originX: number;
  originY: number;
  width: number;
  height: number;
  walls: readonly Wall[];
  glows: readonly Glow[];
}

/**
 * Pictures of the cells each lamp lights, soft at the edges but stopping at the walls known, as the fog's (see
 * `fogPicture`). Those of the lamps that light the same cells as last time, among the same walls, are kept: most
 * lamps stand still while the PCs move about.
 */
export class GlowPictures {
  private kept = new Map<string, Placed | null>();
  /** Those kept for the picture before, while the next is made. */
  private before = new Map<string, Placed | null>();
  private walls: readonly Wall[] = [];
  private fineness = FINENESS;
  /** The cells of the board's fog. */
  private grid: CellGrid | null = null;
  /** The walls near them, once a picture needs them: kept while both are the same, as when a torch is carried about. */
  private among: WallsAmong | null = null;
  /** How many pixels those kept have together. */
  private pixels = 0;

  /** Starts on the pictures of the lamps on a board. */
  begin(board: LitBoard): void {
    const fineness = finenessFor(board.glows);
    const grid = cellsOf(board);
    const same =
      !!grid && !!this.grid && sameCells(grid, this.grid) && sameWalls(board.walls, this.walls);
    if (!same) {
      this.among = null;
    }
    this.before = same && fineness.pixel === this.fineness.pixel ? this.kept : new Map();
    this.fineness = fineness;
    this.grid = grid;
    this.kept = new Map();
    this.pixels = 0;
    this.walls = board.walls;
  }

  /** The picture of the cells the lamp lights; null without a canvas. One at a time, as all may not fit in memory. */
  of(glow: Glow): Placed | null {
    if (!glow.runs && !glow.cells) {
      return null; // from a server gone back to an older version, until this tab is loaded again
    }
    const key = [
      glow.left,
      glow.top,
      glow.cellSize,
      glow.cols,
      glow.rows,
      glow.runs,
      glow.cells,
    ].join();
    const kept = this.kept.get(key);
    if (kept !== undefined) {
      return kept;
    }
    const picture = this.before.get(key) ?? this.pictureOf(glow);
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
    this.before = new Map();
    this.kept = new Map();
    this.pixels = 0;
    this.walls = [];
    this.among = null;
  }

  private pictureOf(glow: Glow): Placed | null {
    const grid = gridOf(glow);
    const count = glow.cols * glow.rows;
    const lit = glow.runs
      ? decodeRuns(glow.runs, count, 255)
      : decodeCells(glow.cells ?? '', count, 255);
    const alphas = new Uint8ClampedArray(grid.cols * grid.rows);
    for (let row = 0; row < glow.rows; row++) {
      const cells = lit.subarray(row * glow.cols, (row + 1) * glow.cols);
      alphas.set(cells, (row + 1) * grid.cols + 1);
    }
    this.among ??= wallsAmong(this.grid ?? grid, this.walls);
    const canvas = canvasOf(fogPictureAmong(grid, alphas, 0xffffff, this.among, this.fineness));
    const width = grid.cols * grid.cellSize;
    const height = grid.rows * grid.cellSize;
    return canvas && { canvas, left: grid.originX, top: grid.originY, width, height };
  }
}

/** The cells of a lamp's picture: a cell wider on every side than those that are lit, for the light to fade out in. */
function gridOf(glow: Glow): CellGrid {
  return {
    originX: glow.left - glow.cellSize,
    originY: glow.top - glow.cellSize,
    cellSize: glow.cellSize,
    cols: glow.cols + 2,
    rows: glow.rows + 2,
  };
}

/** The cells of the fog on the board that the lamps shine on, and one more on every side; null without lamps. */
function cellsOf({ originX, originY, width, height, glows }: LitBoard): CellGrid | null {
  if (!glows.length) {
    return null;
  }
  const { cellSize } = glows[0];
  return {
    originX: originX - cellSize,
    originY: originY - cellSize,
    cellSize,
    cols: Math.ceil(width / cellSize) + 2,
    rows: Math.ceil(height / cellSize) + 2,
  };
}

/** The finest that the pictures of all the lamps can be kept in, or a pixel a cell when they cannot in any. */
function finenessFor(glows: readonly Glow[]): Fineness {
  let fineness = FINENESS;
  const coarsest = glows.length ? glows[0].cellSize : 0;
  while (fineness.pixel < coarsest && pixelsOf(glows, fineness) > MOST_KEPT) {
    fineness = { ...fineness, pixel: 2 * fineness.pixel };
  }
  return fineness;
}

/** How many pixels the pictures of the lamps have together. */
function pixelsOf(glows: readonly Glow[], fineness: Fineness): number {
  return glows.reduce((sum, glow) => {
    const grid = gridOf(glow);
    return sum + grid.cols * grid.rows * pixelsPerCell(grid, fineness) ** 2;
  }, 0);
}
