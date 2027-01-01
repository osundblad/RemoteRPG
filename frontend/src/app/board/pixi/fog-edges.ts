import type { Fog, Wall } from '../../core/models';
import { blocksView, straightWalls } from '../../core/walls';
import type { Segment } from '../geometry';

/** The cells a picture is of: how many, how large, and from which corner. */
export type CellGrid = Pick<Fog, 'originX' | 'originY' | 'cellSize' | 'cols' | 'rows'>;

/** How fine a picture is: at most so many board pixels per pixel, unless its longest side gets more pixels than that. */
export interface Fineness {
  pixel: number;
  maxSide: number;
}

/** The fog's: a pixel is under half a wall's width. */
const FOG_FINENESS: Fineness = { pixel: 2, maxSide: 2048 };

/** A picture of the fog: its RGBA bytes row by row, its size in pixels, and how many pixels a cell is. */
export interface FogPicture {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  perCell: number;
}

/**
 * How far, in cells, the shade of a cell reaches into the picture: a pixel takes from the four cells around it, and
 * one that sees none of their centers from the nearest it sees, of the cells at most two from its own (see
 * {@link seenBlend}). So a cell whose shade changed changes the pixels of the cells this near, and no others.
 */
const REACH = 2;

/**
 * The fog as a picture of several pixels per cell, each fog cell's shade ({@code alphas}, one per cell) blended into its
 * neighbors' to make a soft edge, as stretching a picture of a pixel per cell does, but never across a wall: a pixel only
 * takes from cells whose centers it can see. So the edge of what is explored stops at the walls rather than spilling half a
 * cell or more over them. Pixels that see no center near them, as within a wall, take the nearest they see. Returns the
 * RGBA bytes, row by row, and how many pixels a cell is.
 */
export function fogPicture(
  fog: CellGrid,
  alphas: Uint8ClampedArray,
  color: number,
  walls: readonly Wall[],
  fineness = FOG_FINENESS,
): FogPicture {
  const nearby = wallsNearCells(fog, straightWalls(walls).filter(blocksView));
  return fogPictureAmong(fog, alphas, color, { grid: fog, nearby }, fineness);
}

/** The walls near the cells of a grid (see {@link wallsAmong}), for the pictures of any number of parts of it. */
export interface WallsAmong {
  grid: CellGrid;
  nearby: WallsNearCells;
}

/** The walls near each of the grid's cells that stop the view. */
export function wallsAmong(grid: CellGrid, walls: readonly Wall[]): WallsAmong {
  return { grid, nearby: wallsNearCells(grid, straightWalls(walls).filter(blocksView)) };
}

/**
 * As {@link fogPicture}, of cells that are a part of the grid that {@code among} has the walls of: as large, and a whole
 * number of cells from its corner.
 */
export function fogPictureAmong(
  part: CellGrid,
  alphas: Uint8ClampedArray,
  color: number,
  among: WallsAmong,
  fineness: Fineness,
): FogPicture {
  const { grid, nearby } = among;
  const right = Math.round((part.originX - grid.originX) / grid.cellSize);
  const down = Math.round((part.originY - grid.originY) / grid.cellSize);
  const picture = blankPicture(part, color, fineness);
  const near = (col: number, row: number) => nearby.get((row + down) * grid.cols + col + right);
  paintCells(picture, part, alphas, near, null);
  return picture;
}

/**
 * Makes the fog's pictures (see {@link fogPicture}) one after the other, each from the one before it: what is explored
 * changes little from one step of a PC to the next, and often not at all, while a picture from nothing asks every
 * pixel near an edge what it sees past the walls. The pictures are the same, byte for byte, as {@link fogPicture}'s.
 */
export class FogPainter {
  private last: {
    fog: CellGrid;
    color: number;
    walls: readonly Wall[];
    alphas: Uint8ClampedArray;
    nearby: WallsNearCells;
    picture: FogPicture;
  } | null = null;

  /**
   * The picture for these shades, and whether it is another than the one before. On the same board and in the same
   * color, only the cells near one whose shade changed (see {@link REACH}) and those with other walls near them are
   * worked out again, as when players explore and come to know more walls; nothing when there are none. The picture's
   * bytes are the painter's own, written over by the next picture: they are copied (onto a canvas) before that.
   */
  paint(
    fog: CellGrid,
    alphas: Uint8ClampedArray,
    color: number,
    walls: readonly Wall[],
  ): { picture: FogPicture; changed: boolean } {
    const blocking = straightWalls(walls).filter(blocksView);
    const last = this.last;
    if (!last || !sameCells(last.fog, fog) || last.color !== color) {
      const picture = blankPicture(fog, color, FOG_FINENESS);
      const nearby = wallsNearCells(fog, blocking);
      paintCells(picture, fog, alphas, (col, row) => nearby.get(row * fog.cols + col), null);
      this.last = { fog, color, walls: blocking, alphas: alphas.slice(), nearby, picture };
      return { picture, changed: true };
    }
    let changed = cellsNearChanges(last.alphas, alphas, fog.cols, fog.rows);
    if (!sameWalls(last.walls, blocking)) {
      const nearby = wallsNearCells(fog, blocking);
      changed = cellsWithOtherWalls(last.nearby, nearby, changed, alphas.length);
      last.walls = blocking;
      last.nearby = nearby;
    }
    if (changed) {
      const { nearby } = last;
      const near = (col: number, row: number) => nearby.get(row * fog.cols + col);
      paintCells(last.picture, fog, alphas, near, changed);
      last.alphas.set(alphas);
    }
    return { picture: last.picture, changed: !!changed };
  }

  /** Lets go of the picture made last, which is as large as the board's fog: the next is made from nothing. */
  forget(): void {
    this.last = null;
  }
}

/** Whether two lists of walls are the same walls, in the same places: then the fog along them is too. */
export function sameWalls(a: readonly Wall[], b: readonly Wall[]): boolean {
  return (
    a.length === b.length &&
    a.every((w, i) => {
      const v = b[i];
      return (
        w === v ||
        (w.x1 === v.x1 &&
          w.y1 === v.y1 &&
          w.x2 === v.x2 &&
          w.y2 === v.y2 &&
          sameNumbers(w.bends, v.bends) &&
          sameNumbers(w.gaps, v.gaps))
      );
    })
  );
}

function sameNumbers(
  a: readonly number[] | null | undefined,
  b: readonly number[] | null | undefined,
): boolean {
  return (
    a === b || ((a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((n, i) => n === b![i]))
  );
}

/** The picture on a canvas of its own; null without one. */
export function canvasOf(picture: FogPicture): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext('2d');
  if (!context) {
    return null;
  }
  const image = context.createImageData(picture.width, picture.height);
  image.data.set(picture.data);
  context.putImageData(image, 0, 0);
  return canvas;
}

/** Whether two fogs have the same cells: as many, as large, from the same corner. */
export function sameCells(a: CellGrid, b: CellGrid): boolean {
  return (
    a.cols === b.cols &&
    a.rows === b.rows &&
    a.cellSize === b.cellSize &&
    a.originX === b.originX &&
    a.originY === b.originY
  );
}

/**
 * The cells whose pixels differ between two pictures of the same board: those within {@link REACH} of a cell whose
 * shade changed, marked 1, one per cell row by row; null when no shade changed.
 */
function cellsNearChanges(
  before: Uint8ClampedArray,
  after: Uint8ClampedArray,
  cols: number,
  rows: number,
): Uint8Array | null {
  let near: Uint8Array | null = null;
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) {
      continue;
    }
    near ??= new Uint8Array(after.length);
    const col = i % cols;
    const row = (i - col) / cols;
    const lastRow = Math.min(rows - 1, row + REACH);
    const lastCol = Math.min(cols - 1, col + REACH);
    for (let r = Math.max(0, row - REACH); r <= lastRow; r++) {
      near.fill(1, r * cols + Math.max(0, col - REACH), r * cols + lastCol + 1);
    }
  }
  return near;
}

/**
 * {@code marked} (see {@link cellsNearChanges}) with the cells that have other walls near them after than before,
 * whose pixels may see other cells; null when there are none and nothing was marked.
 */
function cellsWithOtherWalls(
  before: WallsNearCells,
  after: WallsNearCells,
  marked: Uint8Array | null,
  cells: number,
): Uint8Array | null {
  let near = marked;
  const mark = (cell: number) => {
    near ??= new Uint8Array(cells);
    near[cell] = 1;
  };
  for (const [cell, lines] of after) {
    if (!sameWalls(lines, before.get(cell) ?? NO_WALLS)) {
      mark(cell);
    }
  }
  for (const cell of before.keys()) {
    if (!after.has(cell)) {
      mark(cell);
    }
  }
  return near;
}

/** How many pixels a cell is in a picture as fine as that, each way. */
export function pixelsPerCell(fog: CellGrid, fineness: Fineness): number {
  return Math.max(
    1,
    Math.min(
      Math.ceil(fog.cellSize / fineness.pixel),
      Math.floor(fineness.maxSide / Math.max(fog.cols, fog.rows)),
    ),
  );
}

/** A picture of the fog's size in the color, with no shade yet. */
function blankPicture(fog: CellGrid, color: number, fineness: Fineness): FogPicture {
  const { cols, rows } = fog;
  const perCell = pixelsPerCell(fog, fineness);
  const width = cols * perCell;
  const height = rows * perCell;
  const data = new Uint8ClampedArray(width * height * 4);
  const [r, g, b] = [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
  return { data, width, height, perCell };
}

/**
 * Sets the shade of the pixels of the cells that {@code only} marks, or of every cell without it; {@code near} has the
 * walls near a cell. A cell of a single pixel has its own shade, and so has one with more walls near it than
 * {@link MOST_WALLS}.
 */
function paintCells(
  picture: FogPicture,
  fog: CellGrid,
  alphas: Uint8ClampedArray,
  near: (col: number, row: number) => readonly Wall[] | undefined,
  only: Uint8Array | null,
): void {
  const { cols, rows } = fog;
  const { data, width, perCell } = picture;
  const alphaAt = (col: number, row: number) =>
    alphas[Math.min(rows - 1, Math.max(0, row)) * cols + Math.min(cols - 1, Math.max(0, col))];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (only && !only[row * cols + col]) {
        continue;
      }
      const own = alphas[row * cols + col];
      if (perCell === 1) {
        data[(row * width + col) * 4 + 3] = own;
        continue;
      }
      // A cell whose neighbors all have its shade is that shade all over, walls or none.
      let uniform = true;
      for (let dr = -1; dr <= 1 && uniform; dr++) {
        for (let dc = -1; dc <= 1 && uniform; dc++) {
          uniform = alphaAt(col + dc, row + dr) === own;
        }
      }
      const lines = uniform ? null : near(col, row);
      uniform ||= !!lines && lines.length > MOST_WALLS;
      for (let sy = 0; sy < perCell; sy++) {
        for (let sx = 0; sx < perCell; sx++) {
          const px = col * perCell + sx;
          const py = row * perCell + sy;
          let alpha = own;
          if (!uniform) {
            // Where the pixel is, in cells from the center of the first cell.
            const fx = (px + 0.5) / perCell - 0.5;
            const fy = (py + 0.5) / perCell - 0.5;
            alpha = lines?.length ? seenBlend(fog, fx, fy, lines, alphaAt) : blend(fx, fy, alphaAt);
          }
          data[(py * width + px) * 4 + 3] = alpha;
        }
      }
    }
  }
}

/** The shades of the four cells around a point (in cells from the first center), weighed by nearness. */
function blend(fx: number, fy: number, alphaAt: (col: number, row: number) => number): number {
  const c = Math.floor(fx);
  const r = Math.floor(fy);
  const tx = fx - c;
  const ty = fy - r;
  return (
    alphaAt(c, r) * (1 - tx) * (1 - ty) +
    alphaAt(c + 1, r) * tx * (1 - ty) +
    alphaAt(c, r + 1) * (1 - tx) * ty +
    alphaAt(c + 1, r + 1) * tx * ty
  );
}

/**
 * As {@link blend}, of the cells whose centers the point sees past the walls; else the nearest it sees. It runs for
 * every pixel of every cell at an edge near a wall, so it makes no lists or functions of its own.
 */
function seenBlend(
  fog: CellGrid,
  fx: number,
  fy: number,
  lines: readonly Wall[],
  alphaAt: (col: number, row: number) => number,
): number {
  const { cellSize, originX, originY } = fog;
  const x = originX + (fx + 0.5) * cellSize;
  const y = originY + (fy + 0.5) * cellSize;
  const c = Math.floor(fx);
  const r = Math.floor(fy);
  const tx = fx - c;
  const ty = fy - r;
  let sum = 0;
  let weight = 0;
  // The four cells around the point, each weighed by its nearness, in this order (the sums round by it).
  let w = (1 - tx) * (1 - ty);
  if (w > 0 && sees(fog, x, y, c, r, lines)) {
    sum += alphaAt(c, r) * w;
    weight += w;
  }
  w = tx * (1 - ty);
  if (w > 0 && sees(fog, x, y, c + 1, r, lines)) {
    sum += alphaAt(c + 1, r) * w;
    weight += w;
  }
  w = (1 - tx) * ty;
  if (w > 0 && sees(fog, x, y, c, r + 1, lines)) {
    sum += alphaAt(c, r + 1) * w;
    weight += w;
  }
  w = tx * ty;
  if (w > 0 && sees(fog, x, y, c + 1, r + 1, lines)) {
    sum += alphaAt(c + 1, r + 1) * w;
    weight += w;
  }
  if (weight > 1e-6) {
    return sum / weight;
  }
  let nearest = Infinity;
  let alpha = alphaAt(Math.round(fx), Math.round(fy));
  for (let dr = -1; dr <= 2; dr++) {
    for (let dc = -1; dc <= 2; dc++) {
      const distance = (c + dc - fx) ** 2 + (r + dr - fy) ** 2;
      if (distance < nearest && sees(fog, x, y, c + dc, r + dr, lines)) {
        nearest = distance;
        alpha = alphaAt(c + dc, r + dr);
      }
    }
  }
  return alpha;
}

/** Whether the point (x, y) sees the center of a cell past the walls. */
function sees(
  fog: CellGrid,
  x: number,
  y: number,
  col: number,
  row: number,
  lines: readonly Wall[],
): boolean {
  const cx = fog.originX + (col + 0.5) * fog.cellSize;
  const cy = fog.originY + (row + 0.5) * fog.cellSize;
  for (const line of lines) {
    if (crosses(x, y, cx, cy, line)) {
      return false;
    }
  }
  return true;
}

/**
 * Whether the line from (x, y) to a center (cx, cy) crosses the wall or touches it: a center on the wall, as under a wall on
 * a half square, is behind it from both sides.
 */
function crosses(x: number, y: number, cx: number, cy: number, l: Segment): boolean {
  const ex = l.x2 - l.x1;
  const ey = l.y2 - l.y1;
  // Which side of the wall each end of the line is on.
  const a = ex * (y - l.y1) - ey * (x - l.x1);
  const b = ex * (cy - l.y1) - ey * (cx - l.x1);
  if ((a > 0 && b > 0) || (a < 0 && b < 0)) {
    return false;
  }
  const dx = cx - x;
  const dy = cy - y;
  const c = dx * (l.y1 - y) - dy * (l.x1 - x);
  const d = dx * (l.y2 - y) - dy * (l.x2 - x);
  return !((c > 0 && d > 0) || (c < 0 && d < 0));
}

/** The walls near each cell that has any, by the cell's place in the rows ({@code row * cols + col}). */
type WallsNearCells = ReadonlyMap<number, readonly Wall[]>;

const NO_WALLS: readonly Wall[] = [];

/**
 * Among how many walls near a cell its pixels are still asked what they see. A map has a few near any cell; one made with
 * thousands of walls across the board would keep the browser busy for minutes.
 */
const MOST_WALLS = 64;

/**
 * The walls near each cell, within the two cells a pixel there may take from, in the walls' order: no more of them than
 * tell that there are more than {@link MOST_WALLS}.
 */
function wallsNearCells(fog: CellGrid, walls: readonly Wall[]): WallsNearCells {
  const { cols, rows, cellSize, originX, originY } = fog;
  const buckets = new Map<number, Wall[]>();
  for (const wall of walls) {
    const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
    const steps = Math.max(1, Math.ceil((2 * length) / cellSize));
    let lastCol = NaN;
    let lastRow = NaN;
    for (let i = 0; i <= steps; i++) {
      const col = Math.floor((wall.x1 + ((wall.x2 - wall.x1) * i) / steps - originX) / cellSize);
      const row = Math.floor((wall.y1 + ((wall.y2 - wall.y1) * i) / steps - originY) / cellSize);
      if (col === lastCol && row === lastRow) {
        continue;
      }
      lastCol = col;
      lastRow = row;
      for (let r = Math.max(0, row - 2); r <= Math.min(rows - 1, row + 2); r++) {
        for (let c = Math.max(0, col - 2); c <= Math.min(cols - 1, col + 2); c++) {
          const list = buckets.get(r * cols + c);
          if (!list) {
            buckets.set(r * cols + c, [wall]);
          } else if (list.length <= MOST_WALLS && list[list.length - 1] !== wall) {
            list.push(wall); // the walls come one at a time, so one that is there already is the last
          }
        }
      }
    }
  }
  return buckets;
}
