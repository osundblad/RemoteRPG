import type { Fog, Wall } from '../../core/models';
import { blocksView } from '../../core/walls';
import type { Segment } from '../geometry';

/** At most this many board pixels per pixel of the fog's picture near walls: under half a wall's width. */
const PIXEL = 2;
/** The longest side of the fog's picture, in pixels. */
const MAX_SIDE = 2048;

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
  fog: Fog,
  alphas: Uint8ClampedArray,
  color: number,
  walls: readonly Wall[],
): FogPicture {
  const picture = blankPicture(fog, color);
  paintCells(picture, fog, alphas, wallsNearCells(fog, walls.filter(blocksView)), null);
  return picture;
}

/**
 * Makes the fog's pictures (see {@link fogPicture}) one after the other, each from the one before it: what is explored
 * changes little from one step of a PC to the next, and often not at all, while a picture from nothing asks every
 * pixel near an edge what it sees past the walls. The pictures are the same, byte for byte, as {@link fogPicture}'s.
 */
export class FogPainter {
  private last: {
    fog: Fog;
    color: number;
    walls: readonly Wall[];
    alphas: Uint8ClampedArray;
    nearby: (col: number, row: number) => readonly Segment[];
    picture: FogPicture;
  } | null = null;

  /**
   * The picture for these shades, and whether it is another than the one before. On the same board, in the same color
   * and among the same walls, only the cells near one whose shade changed are worked out again (see {@link REACH}),
   * and nothing when none did. The picture's bytes are the painter's own, written over by the next picture: they are
   * copied (onto a canvas) before that.
   */
  paint(
    fog: Fog,
    alphas: Uint8ClampedArray,
    color: number,
    walls: readonly Wall[],
  ): { picture: FogPicture; changed: boolean } {
    const blocking = walls.filter(blocksView);
    const last = this.last;
    if (
      !last ||
      !sameCells(last.fog, fog) ||
      last.color !== color ||
      !sameWalls(last.walls, blocking)
    ) {
      const picture = blankPicture(fog, color);
      const nearby = wallsNearCells(fog, blocking);
      paintCells(picture, fog, alphas, nearby, null);
      this.last = { fog, color, walls: blocking, alphas: alphas.slice(), nearby, picture };
      return { picture, changed: true };
    }
    const changed = cellsNearChanges(last.alphas, alphas, fog.cols, fog.rows);
    if (changed) {
      paintCells(last.picture, fog, alphas, last.nearby, changed);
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
      return w === v || (w.x1 === v.x1 && w.y1 === v.y1 && w.x2 === v.x2 && w.y2 === v.y2);
    })
  );
}

/** Whether two fogs have the same cells: as many, as large, from the same corner. */
function sameCells(a: Fog, b: Fog): boolean {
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

/** A picture of the fog's size in the color, with no shade yet. */
function blankPicture(fog: Fog, color: number): FogPicture {
  const { cols, rows, cellSize } = fog;
  const perCell = Math.max(
    1,
    Math.min(Math.ceil(cellSize / PIXEL), Math.floor(MAX_SIDE / Math.max(cols, rows))),
  );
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

/** Sets the shade of the pixels of the cells that {@code only} marks, or of every cell without it. */
function paintCells(
  picture: FogPicture,
  fog: Fog,
  alphas: Uint8ClampedArray,
  nearby: (col: number, row: number) => readonly Segment[],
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
      // A cell whose neighbors all have its shade is that shade all over, walls or none.
      let uniform = true;
      const own = alphaAt(col, row);
      for (let dr = -1; dr <= 1 && uniform; dr++) {
        for (let dc = -1; dc <= 1 && uniform; dc++) {
          uniform = alphaAt(col + dc, row + dr) === own;
        }
      }
      const lines = uniform ? null : nearby(col, row);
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

/** As {@link blend}, of the cells whose centers the point sees past the walls; else the nearest it sees. */
function seenBlend(
  fog: Fog,
  fx: number,
  fy: number,
  lines: readonly Segment[],
  alphaAt: (col: number, row: number) => number,
): number {
  const { cellSize, originX, originY } = fog;
  const x = originX + (fx + 0.5) * cellSize;
  const y = originY + (fy + 0.5) * cellSize;
  const sees = (col: number, row: number) => {
    const cx = originX + (col + 0.5) * cellSize;
    const cy = originY + (row + 0.5) * cellSize;
    return lines.every((l) => !crosses(x, y, cx, cy, l));
  };
  const c = Math.floor(fx);
  const r = Math.floor(fy);
  const tx = fx - c;
  const ty = fy - r;
  let sum = 0;
  let weight = 0;
  for (const [dc, dr, w] of [
    [0, 0, (1 - tx) * (1 - ty)],
    [1, 0, tx * (1 - ty)],
    [0, 1, (1 - tx) * ty],
    [1, 1, tx * ty],
  ]) {
    if (w > 0 && sees(c + dc, r + dr)) {
      sum += alphaAt(c + dc, r + dr) * w;
      weight += w;
    }
  }
  if (weight > 1e-6) {
    return sum / weight;
  }
  let nearest = Infinity;
  let alpha = alphaAt(Math.round(fx), Math.round(fy));
  for (let dr = -1; dr <= 2; dr++) {
    for (let dc = -1; dc <= 2; dc++) {
      const distance = (c + dc - fx) ** 2 + (r + dr - fy) ** 2;
      if (distance < nearest && sees(c + dc, r + dr)) {
        nearest = distance;
        alpha = alphaAt(c + dc, r + dr);
      }
    }
  }
  return alpha;
}

/**
 * Whether the line from (x, y) to a center (cx, cy) crosses the wall or touches it: a center on the wall, as under a wall on
 * a half square, is behind it from both sides.
 */
function crosses(x: number, y: number, cx: number, cy: number, l: Segment): boolean {
  const ex = l.x2 - l.x1;
  const ey = l.y2 - l.y1;
  const side = (px: number, py: number) => ex * (py - l.y1) - ey * (px - l.x1);
  const a = side(x, y);
  const b = side(cx, cy);
  if ((a > 0 && b > 0) || (a < 0 && b < 0)) {
    return false;
  }
  const dx = cx - x;
  const dy = cy - y;
  const c = dx * (l.y1 - y) - dy * (l.x1 - x);
  const d = dx * (l.y2 - y) - dy * (l.x2 - x);
  return !((c > 0 && d > 0) || (c < 0 && d < 0));
}

/** The walls near each cell, within the two cells a pixel there may take from. */
function wallsNearCells(
  fog: Fog,
  walls: readonly Wall[],
): (col: number, row: number) => readonly Segment[] {
  const { cols, rows, cellSize, originX, originY } = fog;
  const buckets = new Map<number, Segment[]>();
  for (const wall of walls) {
    const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
    const steps = Math.max(1, Math.ceil((2 * length) / cellSize));
    const marked = new Set<number>();
    for (let i = 0; i <= steps; i++) {
      const col = Math.floor((wall.x1 + ((wall.x2 - wall.x1) * i) / steps - originX) / cellSize);
      const row = Math.floor((wall.y1 + ((wall.y2 - wall.y1) * i) / steps - originY) / cellSize);
      for (let r = row - 2; r <= row + 2; r++) {
        for (let c = col - 2; c <= col + 2; c++) {
          if (r < 0 || r >= rows || c < 0 || c >= cols) {
            continue;
          }
          const key = r * cols + c;
          if (!marked.has(key)) {
            marked.add(key);
            const list = buckets.get(key);
            if (list) {
              list.push(wall);
            } else {
              buckets.set(key, [wall]);
            }
          }
        }
      }
    }
  }
  return (col, row) => buckets.get(row * cols + col) ?? [];
}
