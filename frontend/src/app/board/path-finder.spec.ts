import { describe, expect, it } from 'vitest';
import { hexSpot } from '../core/hexes';
import type { Wall } from '../core/models';
import type { BoardPoint } from './distances';
import { pathSquares } from './distances';
import { tokenDrop } from './geometry';
import type { Segment } from './geometry';
import { findWay, firstWallOnWay, isClosedDoor, MinHeap, type WayOptions } from './path-finder';
import { firstWallHit } from './wall-stop';

const SQUARE = 70;
const BOUNDS = { x: 0, y: 0, width: 1400, height: 1400 };

/** The options for a token of one square snapped to square centers, with "each diagonal counts one". */
function options(more: Partial<WayOptions> = {}): WayOptions {
  const shape = more.shape ?? 'SQUARES';
  const size = more.size ?? 1;
  return {
    shape,
    diagonals: 'EACH_COUNTS_ONE',
    square: SQUARE,
    size,
    bounds: BOUNDS,
    place: (x, y) => tokenDrop(x, y, 'GRID', false, SQUARE, size, shape),
    ...more,
  };
}

/** The center of square (column, row). */
function centre(column: number, row: number): BoardPoint {
  return { x: column * SQUARE + SQUARE / 2, y: row * SQUARE + SQUARE / 2 };
}

function wall(x1: number, y1: number, x2: number, y2: number, more: Partial<Wall> = {}): Wall {
  return {
    id: `${x1},${y1},${x2},${y2}`,
    x1,
    y1,
    x2,
    y2,
    kind: 'WALL',
    doorOpen: false,
    revealed: false,
    color: null,
    ...more,
  };
}

/** Every leg of the way from {@code from} by {@code via} to {@code end} meets none of the walls, by the server's rule. */
function expectClear(
  from: BoardPoint,
  via: BoardPoint[],
  end: BoardPoint,
  walls: readonly Segment[],
): void {
  const points = [from, ...via, end];
  for (let i = 1; i < points.length; i++) {
    expect(firstWallHit(points[i - 1], points[i], walls), `leg ${i}`).toBe(-1);
  }
}

describe('MinHeap', () => {
  it('gives the items back lowest priority first', () => {
    const heap = new MinHeap<string>();
    const priorities = [5, 1, 9, 3, 3, 7, 0, 8, 2, 6, 4];
    priorities.forEach((p) => heap.push(`p${p}`, p));
    const out: string[] = [];
    while (heap.size) {
      out.push(heap.pop()!);
    }
    expect(out.map((s) => Number(s.slice(1)))).toEqual([...priorities].sort((a, b) => a - b));
    expect(heap.pop()).toBeUndefined();
  });
});

describe('firstWallOnWay and isClosedDoor', () => {
  it('finds the nearest wall on the way, and none past the end', () => {
    const near = wall(140, 0, 140, 700);
    const far = wall(280, 0, 280, 700);
    expect(firstWallOnWay(centre(0, 3), centre(5, 3), [far, near])).toBe(near);
    expect(firstWallOnWay(centre(0, 3), centre(1, 3), [far, near])).toBeNull();
  });

  it('tells closed doors (and found secret doors) from walls and open doors', () => {
    expect(isClosedDoor(wall(0, 0, 70, 0, { kind: 'DOOR' }))).toBe(true);
    expect(isClosedDoor(wall(0, 0, 70, 0, { kind: 'DOOR', doorOpen: true }))).toBe(false);
    expect(isClosedDoor(wall(0, 0, 70, 0, { kind: 'SECRET_DOOR', revealed: true }))).toBe(true);
    expect(isClosedDoor(wall(0, 0, 70, 0, { kind: 'SECRET_DOOR' }))).toBe(false);
    expect(isClosedDoor(wall(0, 0, 70, 0, { kind: 'WINDOW' }))).toBe(false);
    expect(isClosedDoor(wall(0, 0, 70, 0))).toBe(false);
  });
});

describe('findWay', () => {
  it('goes straight when nothing is in the way', () => {
    const way = findWay(centre(1, 1), centre(6, 4), [], options());
    expect(way).toEqual({ via: [], end: centre(6, 4), reached: true });
  });

  it('goes round a wall by a spot past its end, every leg clear', () => {
    // A wall across the way from column 3 to 4, from row 1 to row 6.
    const walls = [wall(280, 70, 280, 420)];
    const from = centre(1, 3);
    const to = centre(6, 3);
    const way = findWay(from, to, walls, options());
    expect(way.reached).toBe(true);
    expect(way.end).toEqual(to);
    expect(way.via.length).toBeGreaterThan(0);
    expectClear(from, way.via, way.end, walls);
    // As short as going round can be under 1-1: 3 rows to pass an end and 3 back, 5 columns to cover meanwhile.
    const total = pathSquares([from, ...way.via, to], 'EACH_COUNTS_ONE', SQUARE).at(-1);
    expect(total).toBe(7);
  });

  it('does not squeeze between two walls that meet at a corner of the grid', () => {
    // An L of walls meeting at (140, 140): the diagonal from square (1,1) to (2,2) goes through that corner.
    const walls = [wall(140, 0, 140, 140), wall(140, 140, 280, 140)];
    const way = findWay(centre(1, 1), centre(2, 2), walls, options());
    expect(way.reached).toBe(true);
    expect(way.via.length).toBeGreaterThan(0);
    expectClear(centre(1, 1), way.via, way.end, walls);
  });

  it('goes as near as it can get when the goal is shut in, and says it did not get there', () => {
    // A closed room around square (8, 8).
    const walls = [
      wall(560, 560, 630, 560),
      wall(630, 560, 630, 630),
      wall(630, 630, 560, 630),
      wall(560, 630, 560, 560),
    ];
    const from = centre(2, 8);
    const way = findWay(from, centre(8, 8), walls, options());
    expect(way.reached).toBe(false);
    expect(way.end).toEqual(centre(7, 8));
    expectClear(from, way.via, way.end, walls);
  });

  it('gives up after the spots it may look at, as near as it got', () => {
    const walls = [
      wall(560, 560, 630, 560),
      wall(630, 560, 630, 630),
      wall(630, 630, 560, 630),
      wall(560, 630, 560, 560),
    ];
    const way = findWay(centre(0, 0), centre(8, 8), walls, options({ maxSpots: 5 }));
    expect(way.reached).toBe(false);
    expect(way.end).not.toEqual(centre(0, 0));
  });

  it('keeps a token of two squares on the corners of the grid', () => {
    const walls = [wall(280, 70, 280, 490)];
    const from = { x: 140, y: 280 };
    const to = { x: 490, y: 280 };
    const way = findWay(from, to, walls, options({ size: 2 }));
    expect(way.reached).toBe(true);
    for (const p of way.via) {
      expect(p.x % SQUARE).toBe(0);
      expect(p.y % SQUARE).toBe(0);
    }
    expectClear(from, way.via, way.end, walls);
  });

  it('goes by half squares where tokens land anywhere, the bits at both ends straight', () => {
    // A gap of a square between two walls, which the token starting off the grid must go through.
    const walls = [wall(280, 0, 280, 300), wall(280, 370, 280, 1400)];
    const from = { x: 101, y: 517 };
    const to = { x: 463, y: 523 };
    const place = (x: number, y: number) => ({ x: Math.round(x), y: Math.round(y) });
    const way = findWay(from, to, walls, options({ place, halfSteps: true }));
    expect(way.reached).toBe(true);
    expect(way.end).toEqual(to);
    expectClear(from, way.via, way.end, walls);
    for (const p of way.via) {
      expect(p.x % (SQUARE / 2)).toBe(0);
      expect(p.y % (SQUARE / 2)).toBe(0);
    }
  });

  it.each(['HEX_POINTY', 'HEX_FLAT'] as const)(
    'goes round a wall on hexes (%s), by middles of hexes',
    (shape) => {
      const place = (x: number, y: number) => hexSpot(shape, x, y, 1);
      const from = place(150, 300);
      const to = place(600, 300);
      const across = shape === 'HEX_FLAT';
      const walls = [across ? wall(100, 380, 700, 380) : wall(380, 100, 380, 700)];
      const goal = across ? place(300, 600) : to;
      const way = findWay(from, goal, walls, options({ shape, place }));
      expect(way.reached).toBe(true);
      expectClear(from, way.via, way.end, walls);
      for (const p of way.via) {
        expect(place(p.x, p.y)).toEqual(p);
      }
    },
  );

  it('goes by half hexes from where it starts where tokens land anywhere on hexes', () => {
    const walls = [wall(380, 100, 380, 700)];
    const from = { x: 151.5, y: 302.25 };
    const to = { x: 597.25, y: 311.5 };
    const way = findWay(
      from,
      to,
      walls,
      options({ shape: 'HEX_POINTY', place: (x, y) => ({ x, y }), halfSteps: true }),
    );
    expect(way.reached).toBe(true);
    expect(way.end).toEqual(to);
    expectClear(from, way.via, way.end, walls);
  });

  it('takes diagonals as the campaign counts them', () => {
    // A long wall below the start leaves only a way round its left end.
    const walls = [wall(70, 280, 1400, 280)];
    const from = centre(5, 2);
    const to = centre(5, 6);
    const lengths = (['EACH_COUNTS_ONE', 'ALTERNATE', 'TRUE_DISTANCE'] as const).map(
      (diagonals) => {
        const way = findWay(from, to, walls, options({ diagonals }));
        expect(way.reached).toBe(true);
        expectClear(from, way.via, way.end, walls);
        return pathSquares([from, ...way.via, to], diagonals, SQUARE).at(-1)!;
      },
    );
    // Each straight move is 1; going round counts its diagonals as 1, 1.5 on average, and as far as they are.
    expect(lengths[0]).toBeLessThanOrEqual(lengths[1]);
    expect(lengths[1]).toBeLessThanOrEqual(lengths[2] + 1);
  });

  it('keeps to the most spots it may go by, ending short when it must', () => {
    // A zigzag corridor needs many corners.
    const walls: Wall[] = [];
    for (let k = 0; k < 8; k++) {
      const x = 140 + k * 140;
      walls.push(k % 2 === 0 ? wall(x, 0, x, 1260) : wall(x, 140, x, 1400));
    }
    const from = centre(0, 10);
    const to = centre(18, 10);
    const free = findWay(from, to, walls, options());
    expect(free.reached).toBe(true);
    expect(free.via.length).toBeGreaterThan(3);
    const limited = findWay(from, to, walls, options({ maxVia: 3 }));
    expect(limited.via.length).toBeLessThanOrEqual(3);
    expect(limited.reached).toBe(false);
    expectClear(from, limited.via, limited.end, walls);
  });
});
