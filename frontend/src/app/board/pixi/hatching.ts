import type { Floor, Wall } from '../../core/models';
import { between, perlin, random } from '../../objects/noise';
import { boundsOf, inPolygon, pointsOf } from '../floor-geometry';
import type { Point2 } from '../pinch';
import { GRID_SIZE } from './board-context';
import type { MapRect } from './pencil';

/**
 * Hatching in the rock outside a dungeon's walls, as on Dyson Logos's maps: a band along the outside of the walls that
 * bound a room, filled with small clusters of short parallel strokes, each cluster at its own angle, the band's outer
 * edge ragged. A room is what lies under the map's floors; only thin walls are hatched (medium and thick walls are
 * walls with a room on either side or between rooms), and only where one side of the wall is floor and the other is
 * not: that other side is the rock.
 */

/** How far the band reaches from a wall into the rock, about, in squares; its edge wanders from 0.7 to 1.3 times it. */
export const BAND_SQUARES = 0.55;
/** How far the band's edge wanders, as a share of its reach. */
const BAND_RAGGEDNESS = 0.3;
/** How large a cluster of strokes is, in squares: one cell of the band. */
export const CELL_SQUARES = 0.28;
/**
 * How many strokes a cluster has, at least and at most: packed close, about 2.5 to 3.5 map pixels apart, so the band
 * reads as dark rock with a grain, as Dyson's does, rather than as scattered strokes.
 */
export const CLUSTER_STROKES = [6, 9] as const;
/** How wide a hatching stroke is at full pressure, in map pixels: fine, so strokes packed close stay apart. */
export const HATCH_WIDTH = 1.1;
/** A wall is judged a piece at a time, as long as this at most: which side is room may change along a wall. */
const PIECE = GRID_SIZE / 2;
/** How far to each side of a wall to look for floor, in map pixels: floors are drawn up to walls, not always onto them. */
const SIDE_PROBES = [6, 18];
/** The steps a stroke is cut short in where it would leave the band, in map pixels. */
const CLIP_STEP = 1.5;
/** The shortest stroke kept, in map pixels. */
const MIN_STROKE = 4;

/** A piece of a thin wall with a room on one side: its ends, the way out into the rock, and its color. */
interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The unit normal pointing away from the room, into the rock. */
  nx: number;
  ny: number;
  color: number;
}

/** The hatching strokes in one color, each [x1, y1, x2, y2] in map pixels. */
export interface Hatching {
  color: number;
  strokes: number[][];
}

/** Whether the wall is drawn as a thin line: a thin plain wall, or a hidden secret door, which looks like one. */
export function isThinWall(wall: Wall): boolean {
  const thin = !wall.thickness || wall.thickness === 'THIN';
  return thin && (wall.kind === 'WALL' || (wall.kind === 'SECRET_DOOR' && !wall.revealed));
}

/** What is room: whether a point lies under one of the floors. */
function roomTest(floors: readonly Floor[]): (p: Point2) => boolean {
  const shapes = floors.map((f) => {
    const polygon = pointsOf(f.points);
    return { polygon, bounds: boundsOf(polygon) };
  });
  return (p) =>
    shapes.some(
      ({ polygon, bounds: b }) =>
        p.x >= b.left &&
        p.x <= b.left + b.width &&
        p.y >= b.top &&
        p.y <= b.top + b.height &&
        inPolygon(polygon, p),
    );
}

/**
 * The pieces of the thin walls that have a room on exactly one side, each with the way out into the rock: a wall is
 * looked at piece by piece, a little to either side of its middle, for floor.
 */
function edgesOf(
  walls: readonly Wall[],
  isRoom: (p: Point2) => boolean,
  colorOf: (wall: Wall) => number,
): Edge[] {
  const edges: Edge[] = [];
  for (const wall of walls) {
    if (!isThinWall(wall)) {
      continue;
    }
    const length = Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1);
    if (length === 0) {
      continue;
    }
    const [ux, uy] = [(wall.x2 - wall.x1) / length, (wall.y2 - wall.y1) / length];
    const [nx, ny] = [-uy, ux];
    const pieces = Math.max(1, Math.ceil(length / PIECE));
    const color = colorOf(wall);
    for (let k = 0; k < pieces; k++) {
      const [from, to] = [(k * length) / pieces, ((k + 1) * length) / pieces];
      const mid = { x: wall.x1 + ux * ((from + to) / 2), y: wall.y1 + uy * ((from + to) / 2) };
      const roomOn = (side: number) =>
        SIDE_PROBES.some((d) => isRoom({ x: mid.x + nx * d * side, y: mid.y + ny * d * side }));
      const [left, right] = [roomOn(1), roomOn(-1)];
      if (left === right) {
        continue; // rooms on both sides (a wall between rooms) or on neither: no rock to hatch
      }
      const out = left ? -1 : 1;
      edges.push({
        x1: wall.x1 + ux * from,
        y1: wall.y1 + uy * from,
        x2: wall.x1 + ux * to,
        y2: wall.y1 + uy * to,
        nx: nx * out,
        ny: ny * out,
        color,
      });
    }
  }
  return edges;
}

/** The distance from p to the segment of the edge, and whether p lies on its rock side (or on its line). */
function toEdge(e: Edge, p: Point2): { distance: number; outside: boolean } {
  const dx = e.x2 - e.x1;
  const dy = e.y2 - e.y1;
  const t = Math.max(0, Math.min(1, ((p.x - e.x1) * dx + (p.y - e.y1) * dy) / (dx * dx + dy * dy)));
  const distance = Math.hypot(p.x - (e.x1 + t * dx), p.y - (e.y1 + t * dy));
  const side = (p.x - e.x1) * e.nx + (p.y - e.y1) * e.ny;
  return { distance, outside: side >= -0.5 };
}

/** A whole number from the cell (i, j) and the seed, for the cell's own random numbers. */
function cellSeed(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
}

/** The side of a cell of the hatching, in map pixels: one cluster of strokes at most in each. */
export const HATCH_CELL = CELL_SQUARES * GRID_SIZE;
/** How far the band reaches from a wall at most, its ragged edge and all, in map pixels. */
const FARTHEST = BAND_SQUARES * GRID_SIZE * (1 + BAND_RAGGEDNESS);
/**
 * How far around some cells the walls and floors lie that shape their hatching, in map pixels: the band's reach, a
 * stroke's from its cell, and how far to the side of a wall floors are looked for.
 */
export const HATCH_MARGIN = FARTHEST + 2 * HATCH_CELL + Math.max(...SIDE_PROBES);

/** A range of cells of the hatching, both ends included: columns i0 to i1, rows j0 to j1. */
export interface CellRange {
  i0: number;
  i1: number;
  j0: number;
  j1: number;
}

/** What the hatching of some walls and floors needs, worked out once: where the band is, and how a stroke is cut to it. */
interface Prepared {
  bandAt: (p: Point2) => Edge | null;
  clipped: (ax: number, ay: number, bx: number, by: number) => number[] | null;
  seed: number;
}

/** The band along the walls' rock side, by the floors; null when there is nothing to hatch. */
function prepare(
  walls: readonly Wall[],
  floors: readonly Floor[],
  colorOf: (wall: Wall) => number,
  seed: number,
): Prepared | null {
  if (floors.length === 0) {
    return null;
  }
  const isRoom = roomTest(floors);
  const edges = edgesOf(walls, isRoom, colorOf);
  if (edges.length === 0) {
    return null;
  }
  const cell = HATCH_CELL;
  const reach = BAND_SQUARES * GRID_SIZE;

  // The edges by the buckets of the map they come near, so a point looks only at the edges around it.
  const bucket = FARTHEST + cell;
  const buckets = new Map<string, Edge[]>();
  for (const e of edges) {
    for (
      let bx = Math.floor((Math.min(e.x1, e.x2) - FARTHEST) / bucket);
      bx <= Math.floor((Math.max(e.x1, e.x2) + FARTHEST) / bucket);
      bx++
    ) {
      for (
        let by = Math.floor((Math.min(e.y1, e.y2) - FARTHEST) / bucket);
        by <= Math.floor((Math.max(e.y1, e.y2) + FARTHEST) / bucket);
        by++
      ) {
        const key = `${bx},${by}`;
        buckets.set(key, [...(buckets.get(key) ?? []), e]);
      }
    }
  }

  /** The edge whose band p lies in (the nearest), or null: p in the rock, no farther from the wall than the band. */
  const bandAt = (p: Point2): Edge | null => {
    if (isRoom(p)) {
      return null;
    }
    const near = buckets.get(`${Math.floor(p.x / bucket)},${Math.floor(p.y / bucket)}`);
    if (!near) {
      return null;
    }
    const limit = reach * (1 + BAND_RAGGEDNESS * perlin(p.x, p.y, GRID_SIZE * 0.8, seed));
    let best: Edge | null = null;
    let bestDistance = Infinity;
    for (const e of near) {
      const { distance, outside } = toEdge(e, p);
      if (outside && distance <= limit && distance < bestDistance) {
        best = e;
        bestDistance = distance;
      }
    }
    return best;
  };

  /** The longest part of the stroke from a to b, through its middle, that stays in the band; null when too short. */
  const clipped = (ax: number, ay: number, bx: number, by: number): number[] | null => {
    const length = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
    if (!bandAt({ x: mx, y: my })) {
      return null; // shifted off the band (into a room, say): not drawn
    }
    const reachTo = (sign: number): number => {
      let d = 0;
      while (
        d + CLIP_STEP <= length / 2 &&
        bandAt({ x: mx + ux * (d + CLIP_STEP) * sign, y: my + uy * (d + CLIP_STEP) * sign })
      ) {
        d += CLIP_STEP;
      }
      return d;
    };
    const [back, forth] = [reachTo(-1), reachTo(1)];
    if (back + forth < MIN_STROKE) {
      return null;
    }
    return [mx - ux * back, my - uy * back, mx + ux * forth, my + uy * forth];
  };

  return { bandAt, clipped, seed };
}

/** The clusters of the cells in {@code cells}, column by column, by color (the color of the wall each lies along). */
function clustersIn(prepared: Prepared, cells: CellRange): Hatching[] {
  const { bandAt, clipped, seed } = prepared;
  const cell = HATCH_CELL;
  const byColor = new Map<number, number[][]>();
  for (let i = cells.i0; i <= cells.i1; i++) {
    for (let j = cells.j0; j <= cells.j1; j++) {
      const rand = random(cellSeed(i, j, seed));
      const centre = {
        x: (i + between(rand, 0.2, 0.8)) * cell,
        y: (j + between(rand, 0.2, 0.8)) * cell,
      };
      const edge = bandAt(centre);
      if (!edge) {
        continue;
      }
      // One angle for the cluster; strokes side by side across it, each a little longer or shorter.
      const angle = rand() * Math.PI;
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      const count =
        CLUSTER_STROKES[0] + Math.floor(rand() * (CLUSTER_STROKES[1] - CLUSTER_STROKES[0] + 1));
      // Spread over the whole cell, and a little longer than it, so the clusters meet and leave no gaps between them.
      const spacing = cell / count;
      const strokes = byColor.get(edge.color) ?? [];
      for (let k = 0; k < count; k++) {
        const across = (k - (count - 1) / 2) * spacing + between(rand, -0.15, 0.15) * spacing;
        const half = cell * between(rand, 0.5, 0.7);
        const shift = between(rand, -0.1, 0.1) * cell;
        const cx = centre.x - dy * across + dx * shift;
        const cy = centre.y + dx * across + dy * shift;
        const stroke = clipped(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
        if (stroke) {
          strokes.push(stroke);
        }
      }
      byColor.set(edge.color, strokes);
    }
  }
  return [...byColor]
    .filter(([, strokes]) => strokes.length > 0)
    .map(([color, strokes]) => ({ color, strokes }));
}

/**
 * The hatching in the rock outside the walls near {@code area}, by color (the color of the wall a cluster lies along):
 * see the top of this file. Cells are fixed to the map, so a cluster is drawn alike in every picture of that part of it.
 */
export function hatching(
  walls: readonly Wall[],
  floors: readonly Floor[],
  area: MapRect,
  colorOf: (wall: Wall) => number,
  seed = 1947,
): Hatching[] {
  const prepared = prepare(walls, floors, colorOf, seed);
  if (!prepared) {
    return [];
  }
  const margin = FARTHEST + HATCH_CELL;
  return clustersIn(prepared, {
    i0: Math.floor((area.x - margin) / HATCH_CELL),
    i1: Math.ceil((area.x + area.width + margin) / HATCH_CELL),
    j0: Math.floor((area.y - margin) / HATCH_CELL),
    j1: Math.ceil((area.y + area.height + margin) / HATCH_CELL),
  });
}

/**
 * The hatching of just the cells in {@code cells}, as {@link hatching} draws it there: the board draws its hatching a
 * part at a time, each part from the walls and floors within {@link HATCH_MARGIN} of it, which are all that shape it.
 */
export function hatchingInCells(
  walls: readonly Wall[],
  floors: readonly Floor[],
  cells: CellRange,
  colorOf: (wall: Wall) => number,
  seed = 1947,
): Hatching[] {
  const prepared = prepare(walls, floors, colorOf, seed);
  return prepared ? clustersIn(prepared, cells) : [];
}
