import rough from 'roughjs';
import type { Op } from 'roughjs/bin/core';
import { between, random } from '../../objects/noise';
import { isHexes } from '../../core/hexes';
import type { GridShape } from '../../core/models';
import { hexGridEdges } from '../hex-grid';
import { GRID_SIZE } from './board-context';
import type { MapRect } from './pencil';

export type { MapRect };

/**
 * How Rough.js sketches a stroke (see https://shihn.ca/posts/2020/roughjs-algorithms/): its ends stray up to
 * {@code maxRandomnessOffset} map pixels (a square is 70) times {@code roughness}, and it bows a little; on a long
 * stroke Rough.js tones both down. One stroke, not Rough.js's quick back and forth: a grid line is drawn once.
 */
export const SKETCH = {
  roughness: 1,
  bowing: 1,
  maxRandomnessOffset: 2,
  disableMultiStroke: true,
} as const;

/** How many squares one stroke of a grid line spans, at least and at most, before the hand lifts the pencil. */
export const STROKE_SQUARES = [3, 8] as const;
/** How far a stroke starts back over the one before it, at most, in squares, so a line has no gap where it restarts. */
export const MAX_OVERLAP = 0.25;

/** Rough.js's random numbers; seeded per stroke, so this one generator always draws the same stroke alike. */
const generator = rough.generator();

/**
 * The grid lines of the board that cross {@code area} (or lie a square from it), each from one edge of the board to
 * the other as [x1, y1, x2, y2] in map pixels: the vertical ones left to right, then the horizontal ones top to bottom.
 * Whole lines, so a line is drawn alike whatever part of it is in sight.
 */
export function gridLines(board: MapRect, area: MapRect): number[][] {
  const columns = Math.round(board.width / GRID_SIZE);
  const rows = Math.round(board.height / GRID_SIZE);
  const right = board.x + board.width;
  const bottom = board.y + board.height;
  const lines: number[][] = [];
  for (let i = 0; i <= columns; i++) {
    const x = board.x + i * GRID_SIZE;
    if (x >= area.x - GRID_SIZE && x <= area.x + area.width + GRID_SIZE) {
      lines.push([x, board.y, x, bottom]);
    }
  }
  for (let j = 0; j <= rows; j++) {
    const y = board.y + j * GRID_SIZE;
    if (y >= area.y - GRID_SIZE && y <= area.y + area.height + GRID_SIZE) {
      lines.push([board.x, y, right, y]);
    }
  }
  return lines;
}

/**
 * The seed a line or stroke is drawn with, from where it is: the same one looks the same in every picture, and the
 * ones next to it differently. A whole number from 1 (0 would mean a new random one each time).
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
 * Where a hand lifts the pencil drawing {@code line} (x1, y1, x2, y2): strokes of {@link STROKE_SQUARES} squares,
 * each starting a little back over the one before ({@link MAX_OVERLAP}), as [x1, y1, x2, y2]. The first starts where
 * the line does and the last ends where it does; none is shorter than a square and a half, but on a shorter line.
 */
export function strokesAlong(line: readonly number[], seed: number): number[][] {
  const [x1, y1, x2, y2] = line;
  const length = Math.hypot(x2 - x1, y2 - y1);
  const at = (d: number) => [x1 + ((x2 - x1) * d) / length, y1 + ((y2 - y1) * d) / length];
  const rand = random(seed);
  const strokes: number[][] = [];
  let start = 0;
  let end = 0;
  while (end < length) {
    end = Math.min(length, end + between(rand, STROKE_SQUARES[0], STROKE_SQUARES[1]) * GRID_SIZE);
    if (length - end < 1.5 * GRID_SIZE) {
      end = length;
    }
    strokes.push([...at(start), ...at(end)]);
    start = Math.max(0, end - between(rand, 0.05, MAX_OVERLAP) * GRID_SIZE);
  }
  return strokes;
}

/** Whether the stroke [x1, y1, x2, y2] (along an axis) comes within a square of {@code area}. */
function near(stroke: readonly number[], area: MapRect): boolean {
  const [x1, y1, x2, y2] = stroke;
  return (
    Math.max(x1, x2) >= area.x - GRID_SIZE &&
    Math.min(x1, x2) <= area.x + area.width + GRID_SIZE &&
    Math.max(y1, y2) >= area.y - GRID_SIZE &&
    Math.min(y1, y2) <= area.y + area.height + GRID_SIZE
  );
}

/**
 * The hand-drawn strokes of the grid lines in {@code area}, as Rough.js's path steps (move, cubic Bézier) in map
 * pixels: each line in a few long strokes ({@link strokesAlong}), as a hand draws a grid, so the lines run on through
 * the crossings. Only the strokes in or near the area. A hex grid's sides are drawn one stroke each, as a hand draws
 * hexes.
 */
export function sketchedGrid(board: MapRect, area: MapRect, shape: GridShape = 'SQUARES'): Op[] {
  if (isHexes(shape)) {
    return hexGridEdges(shape, board, area).flatMap((side) => {
      const [x1, y1, x2, y2] = side;
      const drawable = generator.line(x1, y1, x2, y2, { ...SKETCH, seed: edgeSeed(side) });
      return drawable.sets.flatMap((set) => set.ops);
    });
  }
  return gridLines(board, area).flatMap((line) =>
    strokesAlong(line, edgeSeed(line))
      .filter((stroke) => near(stroke, area))
      .flatMap((stroke) => {
        const [x1, y1, x2, y2] = stroke;
        const drawable = generator.line(x1, y1, x2, y2, { ...SKETCH, seed: edgeSeed(stroke) });
        return drawable.sets.flatMap((set) => set.ops);
      }),
  );
}
