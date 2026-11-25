import type { Fog, Wall } from '../../core/models';

/** At most this many board pixels per pixel of the fog's picture near walls: under half a wall's width. */
const PIXEL = 2;
/** The longest side of the fog's picture, in pixels. */
const MAX_SIDE = 2048;

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Whether a wall blocks the view, as the server has it: open doors and windows do not. */
export function blocksView(wall: Wall): boolean {
  return wall.kind === 'WALL' || wall.kind === 'SECRET_DOOR' || !wall.doorOpen;
}

/**
 * The fog as a picture of several pixels per cell, each fog cell's shade ({@code alphas}, one per cell) blended into its
 * neighbours' to make a soft edge, as stretching a picture of a pixel per cell does, but never across a wall: a pixel only
 * takes from cells whose centres it can see. So the edge of what is explored stops at the walls rather than spilling half a
 * cell or more over them. Pixels that see no centre near them, as within a wall, take the nearest they see. Returns the
 * RGBA bytes, row by row, and how many pixels a cell is.
 */
export function fogPicture(
  fog: Fog,
  alphas: Uint8ClampedArray,
  color: number,
  walls: readonly Wall[],
): { data: Uint8ClampedArray; width: number; height: number; perCell: number } {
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
  const alphaAt = (col: number, row: number) =>
    alphas[Math.min(rows - 1, Math.max(0, row)) * cols + Math.min(cols - 1, Math.max(0, col))];
  const nearby = wallsNearCells(fog, walls.filter(blocksView));

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      // A cell whose neighbours all have its shade is that shade all over, walls or none.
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
            // Where the pixel is, in cells from the centre of the first cell.
            const fx = (px + 0.5) / perCell - 0.5;
            const fy = (py + 0.5) / perCell - 0.5;
            alpha = lines?.length ? seenBlend(fog, fx, fy, lines, alphaAt) : blend(fx, fy, alphaAt);
          }
          data[(py * width + px) * 4 + 3] = alpha;
        }
      }
    }
  }
  return { data, width, height, perCell };
}

/** The shades of the four cells around a point (in cells from the first centre), weighed by nearness. */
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

/** As {@link blend}, of the cells whose centres the point sees past the walls; else the nearest it sees. */
function seenBlend(
  fog: Fog,
  fx: number,
  fy: number,
  lines: readonly Line[],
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
 * Whether the line from (x, y) to a centre (cx, cy) crosses the wall or touches it: a centre on the wall, as under a wall on
 * a half square, is behind it from both sides.
 */
function crosses(x: number, y: number, cx: number, cy: number, l: Line): boolean {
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
): (col: number, row: number) => readonly Line[] {
  const { cols, rows, cellSize, originX, originY } = fog;
  const buckets = new Map<number, Line[]>();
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
