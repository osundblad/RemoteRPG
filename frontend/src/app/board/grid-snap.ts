import { HEX_RADIUS, hexAt, hexCenter, hexShift, hexSnapPoint, isHexes } from '../core/hexes';
import type { GridShape } from '../core/models';
import { GRID_SIZE } from './pixi/board-context';

/** A point on the board, in board pixels. */
interface Point {
  x: number;
  y: number;
}

/**
 * How walls, floors' corners and drawn lines keep to a map's grid: on squares their half squares; on hexes the hexes'
 * corners and side middles, moved by whole hex steps and turned a sixth round a hex's middle, which keep them there.
 */
export interface GridSnap {
  /** The nearest point lines go to. */
  point(x: number, y: number): Point;
  /** A move put on whole steps that keep those points on them. */
  shift(dx: number, dy: number): { dx: number; dy: number };
  /** The point nearest (x, y) a turn by {@link bigTurn} keeps those points on them round. */
  pivot(x: number, y: number): Point;
  /** The turn Shift takes, in degrees: a quarter on squares, a sixth on hexes. */
  bigTurn: number;
  /** How long the steps along a wall are that the part eraser takes with Alt, in board pixels. */
  step: number;
}

/** Half a square: the step of everything on a square grid. */
const HALF = GRID_SIZE / 2;

const SQUARES: GridSnap = {
  point: (x, y) => ({ x: Math.round(x / HALF) * HALF + 0, y: Math.round(y / HALF) * HALF + 0 }),
  shift: (dx, dy) => ({
    dx: Math.round(dx / HALF) * HALF + 0,
    dy: Math.round(dy / HALF) * HALF + 0,
  }),
  pivot: (x, y) => SQUARES.point(x, y),
  bigTurn: 90,
  step: HALF,
};

/** How the grid of a map of {@code shape} keeps walls, floors and lines to it. */
export function gridSnap(shape: GridShape | null | undefined): GridSnap {
  if (!isHexes(shape)) {
    return SQUARES;
  }
  return {
    point: (x, y) => hexSnapPoint(shape, x, y),
    shift: (dx, dy) => {
      const { x, y } = hexShift(shape, dx, dy);
      return { dx: x, dy: y };
    },
    pivot: (x, y) => hexCenter(shape, hexAt(shape, x, y)),
    bigTurn: 60,
    // A side of a hex is as long as its corner is far from its middle: half of it reaches its middle.
    step: HEX_RADIUS / 2,
  };
}
