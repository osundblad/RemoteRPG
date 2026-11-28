import rough from 'roughjs';
import type { Op } from 'roughjs/bin/core';
import { GRID_SIZE } from './board-context';

/** A rectangle in map pixels. */
export interface MapRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How Rough.js sketches the grid (see https://shihn.ca/posts/2020/roughjs-algorithms/): each edge of a square is a
 * line whose ends stray up to {@code maxRandomnessOffset} map pixels (a square is 70) times {@code roughness}, bowed a
 * little in the middle, and drawn twice, as a quick stroke back and forth.
 */
export const SKETCH = { roughness: 1, bowing: 1, maxRandomnessOffset: 2 } as const;

/** Rough.js's random numbers; seeded per edge, so this one generator always draws the same edge alike. */
const generator = rough.generator();

/**
 * The edges of the board's squares that lie in {@code area} (or touch it), each as [x1, y1, x2, y2] in map pixels: the
 * vertical ones, left to right and top to bottom, then the horizontal ones. Whole edges, one square long, so an edge
 * is the same whatever part of it is in sight; none outside the board.
 */
export function gridEdges(board: MapRect, area: MapRect): number[][] {
  const columns = Math.round(board.width / GRID_SIZE);
  const rows = Math.round(board.height / GRID_SIZE);
  const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
  const firstColumn = clamp(Math.floor((area.x - board.x) / GRID_SIZE), columns);
  const lastColumn = clamp(Math.ceil((area.x + area.width - board.x) / GRID_SIZE), columns);
  const firstRow = clamp(Math.floor((area.y - board.y) / GRID_SIZE), rows);
  const lastRow = clamp(Math.ceil((area.y + area.height - board.y) / GRID_SIZE), rows);
  const x = (i: number) => board.x + i * GRID_SIZE;
  const y = (j: number) => board.y + j * GRID_SIZE;
  const edges: number[][] = [];
  for (let i = firstColumn; i <= lastColumn; i++) {
    for (let j = firstRow; j < lastRow; j++) {
      edges.push([x(i), y(j), x(i), y(j + 1)]);
    }
  }
  for (let j = firstRow; j <= lastRow; j++) {
    for (let i = firstColumn; i < lastColumn; i++) {
      edges.push([x(i), y(j), x(i + 1), y(j)]);
    }
  }
  return edges;
}

/**
 * The seed Rough.js draws an edge with, from where the edge is: the same edge looks the same in every picture, and
 * the edges next to it differently. A whole number from 1 (0 would mean a new random one each time).
 */
export function edgeSeed(edge: readonly number[]): number {
  let hash = 0x811c9dc5;
  for (const n of edge) {
    hash = Math.imul(hash ^ Math.round(n), 0x01000193);
    hash ^= hash >>> 15;
  }
  return (hash >>> 1) % 0x7ffffffe || 1;
}

/**
 * The hand-drawn strokes of the grid's edges in {@code area}, as Rough.js's path steps (move, line, cubic Bézier) in
 * map pixels, ready to replay on a canvas or a Pixi graphic.
 */
export function sketchedGrid(board: MapRect, area: MapRect): Op[] {
  return gridEdges(board, area).flatMap((edge) => {
    const [x1, y1, x2, y2] = edge;
    const drawable = generator.line(x1, y1, x2, y2, { ...SKETCH, seed: edgeSeed(edge) });
    return drawable.sets.flatMap((set) => set.ops);
  });
}
