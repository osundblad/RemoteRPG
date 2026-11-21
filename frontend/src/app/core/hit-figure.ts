import { HIT_FIGURE_COLUMNS, HIT_FIGURE_ROWS, HitLocationBox } from './models';

/** Something that may have a box in the figure: a hit location, or Total HP. */
export interface Placed {
  box: HitLocationBox | null;
}

/** Boxes snap to this fraction of a cell. */
export const SNAP = 0.5;

/** The value snapped to the nearest half cell. */
export function snap(value: number): number {
  return Math.round(value / SNAP) * SNAP;
}

function onHalfCells(value: number): boolean {
  return Number.isFinite(value) && snap(value) === value;
}

/** Whether two boxes share some area. */
export function overlap(a: HitLocationBox, b: HitLocationBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Inside the grid, at least a cell wide and high, and snapped to half cells. */
export function inGrid(box: HitLocationBox): boolean {
  return (
    [box.x, box.y, box.w, box.h].every(onHalfCells) &&
    box.x >= 0 &&
    box.y >= 0 &&
    box.w >= 1 &&
    box.h >= 1 &&
    box.x + box.w <= HIT_FIGURE_COLUMNS &&
    box.y + box.h <= HIT_FIGURE_ROWS
  );
}

/** Whether {@code box} fits in the grid without covering another one's box (the one at {@code index} aside). */
export function fits(box: HitLocationBox, placed: readonly Placed[], index: number): boolean {
  return inGrid(box) && placed.every((l, i) => i === index || !l.box || !overlap(l.box, box));
}

/**
 * The boxes of a humanoid facing the viewer (its right side on the left), for locations listed as the defaults are:
 * right leg, left leg, abdomen, chest, right arm, left arm, head.
 */
export const HUMANOID: readonly HitLocationBox[] = [
  { x: 2, y: 6, w: 2, h: 3 },
  { x: 4, y: 6, w: 2, h: 3 },
  { x: 2, y: 4, w: 4, h: 2 },
  { x: 2, y: 2, w: 4, h: 2 },
  { x: 0, y: 2, w: 2, h: 4 },
  { x: 6, y: 2, w: 2, h: 4 },
  { x: 3, y: 0, w: 2, h: 2 },
];

/** Where Total HP goes beside the humanoid: the top left corner, clear of the head and the arm. */
export const HUMANOID_TOTAL: HitLocationBox = { x: 0, y: 0, w: 2, h: 2 };

/** Where the roll button goes beside the humanoid: the top right corner, across the head from Total HP. */
export const HUMANOID_ROLL: HitLocationBox = { x: 6, y: 0, w: 2, h: 2 };

/** The first place, row by row in half cells, where a box of this size fits, or null when there is none. */
export function freeSpot(w: number, h: number, placed: readonly Placed[]): HitLocationBox | null {
  for (let y = 0; y + h <= HIT_FIGURE_ROWS; y += SNAP) {
    for (let x = 0; x + w <= HIT_FIGURE_COLUMNS; x += SNAP) {
      if (fits({ x, y, w, h }, placed, -1)) {
        return { x, y, w, h };
      }
    }
  }
  return null;
}

/**
 * The area the placed boxes cover together, in cells (at least one by one), so a figure is drawn without the empty
 * grid around it.
 */
export function usedArea(placed: readonly Placed[]): HitLocationBox {
  const boxes = placed.flatMap((l) => (l.box ? [l.box] : []));
  if (!boxes.length) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(1, ...boxes.map((b) => b.x + b.w - x)),
    h: Math.max(1, ...boxes.map((b) => b.y + b.h - y)),
  };
}
