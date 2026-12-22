import { describe, expect, it } from 'vitest';
import { hexSpot } from '../core/hexes';
import type { Wall } from '../core/models';
import type { BoardPoint } from './distances';
import { pathSquares } from './distances';
import { tokenDrop } from './geometry';
import type { Segment } from './geometry';
import {
  findWay,
  firstWallOnWay,
  isClosedDoor,
  MAX_CUT_CHECKS,
  MinHeap,
  simplified,
  wallGridOf,
  type WayOptions,
} from './path-finder';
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
function center(column: number, row: number): BoardPoint {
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
    expect(firstWallOnWay(center(0, 3), center(5, 3), [far, near])).toBe(near);
    expect(firstWallOnWay(center(0, 3), center(1, 3), [far, near])).toBeNull();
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
    const way = findWay(center(1, 1), center(6, 4), [], options());
    expect(way).toEqual({ via: [], end: center(6, 4), reached: true });
  });

  it('goes round a wall by a spot past its end, every leg clear', () => {
    // A wall across the way from column 3 to 4, from row 1 to row 6.
    const walls = [wall(280, 70, 280, 420)];
    const from = center(1, 3);
    const to = center(6, 3);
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
    const way = findWay(center(1, 1), center(2, 2), walls, options());
    expect(way.reached).toBe(true);
    expect(way.via.length).toBeGreaterThan(0);
    expectClear(center(1, 1), way.via, way.end, walls);
  });

  it('goes as near as it can get when the goal is shut in, and says it did not get there', () => {
    // A closed room around square (8, 8).
    const walls = [
      wall(560, 560, 630, 560),
      wall(630, 560, 630, 630),
      wall(630, 630, 560, 630),
      wall(560, 630, 560, 560),
    ];
    const from = center(2, 8);
    const way = findWay(from, center(8, 8), walls, options());
    expect(way.reached).toBe(false);
    expect(way.end).toEqual(center(7, 8));
    expectClear(from, way.via, way.end, walls);
  });

  it('gives up after the spots it may look at, as near as it got', () => {
    const walls = [
      wall(560, 560, 630, 560),
      wall(630, 560, 630, 630),
      wall(630, 630, 560, 630),
      wall(560, 630, 560, 560),
    ];
    const way = findWay(center(0, 0), center(8, 8), walls, options({ maxSpots: 5 }));
    expect(way.reached).toBe(false);
    expect(way.end).not.toEqual(center(0, 0));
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
    const from = center(5, 2);
    const to = center(5, 6);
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
    const from = center(0, 10);
    const to = center(18, 10);
    const free = findWay(from, to, walls, options());
    expect(free.reached).toBe(true);
    expect(free.via.length).toBeGreaterThan(3);
    const limited = findWay(from, to, walls, options({ maxVia: 3 }));
    expect(limited.via.length).toBeLessThanOrEqual(3);
    expect(limited.reached).toBe(false);
    expectClear(from, limited.via, limited.end, walls);
  });
});

/**
 * The quickest of five runs, after one more to warm up, in milliseconds: the quickest, so a pause of the test machine
 * (another test file, the garbage collector) does not count, as it would not be the way finder's doing.
 */
function quickest(run: () => void): number {
  run();
  let best = Infinity;
  for (let k = 0; k < 5; k++) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

/**
 * How long a way may take to find, in milliseconds: a frame at 60 frames a second, as a drag calls it on a move of the
 * pointer. The ways past huge walls below take about a millisecond on a laptop, where a wall in every cell of its
 * bounding box took close to a second for one and over a second for the 50, so a test machine ten times slower still
 * passes, and one with the old grid fails by far. The maze takes about 15 ms on that laptop (1.8 s with the old grid
 * and straightening, even with its walls reaching only a little off the board), but about three times as long while
 * coverage is measured and about four times that again on the CI's machine (170 ms), so it may take 40 frames: the
 * old grid still fails on the laptop, and the counted checks bound the straightening's work on any machine.
 */
const FRAME = 16;

/**
 * A serpent of {@code count} walls two squares apart, every other one from far above the board down to two squares
 * short of its bottom, the others from far below up to two squares short of its top: the way across goes up and down
 * between them.
 */
function serpent(count: number, height: number): Wall[] {
  return Array.from({ length: count }, (_, k) => {
    const x = (k + 1) * 2 * SQUARE;
    return k % 2 === 0 ? wall(x, -100000, x, height - 2 * SQUARE) : wall(x, 100000, x, 2 * SQUARE);
  });
}

describe('findWay on huge walls and in mazes', () => {
  /** The wall the server takes that reaches farthest: from one corner of what it takes to the other. */
  const longest = wall(-100000, -100000, 100000, 100000);

  it('puts a wall only into the cells it comes near, as far as the board goes', () => {
    const cell = 2 * SQUARE;
    // The board and a cell round it are 12 cells across: the diagonal is in those it crosses and those it comes within
    // a pixel of, not the 2 million of its bounding box.
    expect(wallGridOf([longest], cell, BOUNDS).entries).toBeLessThanOrEqual(12 * 3);
    expect(wallGridOf([wall(0, 0, 1400, 0)], cell, BOUNDS).entries).toBeLessThanOrEqual(13 * 3);
    // Off the board altogether: in no cell.
    expect(wallGridOf([wall(-100000, -5000, 100000, -5000)], cell, BOUNDS).entries).toBe(0);
  });

  it('gives each way the walls it meets, whether near a cell edge, along it, or off the board', () => {
    const cell = 2 * SQUARE;
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Ends on the edges of cells and squares half the time, so ways and walls run along those edges and touch there.
    const coordinate = (from: number, span: number) =>
      random() < 0.5
        ? from + Math.round(random() * (span / (SQUARE / 2))) * (SQUARE / 2)
        : from + random() * span;
    const walls: Wall[] = Array.from({ length: 300 }, () => {
      const x = coordinate(-200, 1800);
      const y = coordinate(-200, 1800);
      const long = random() < 0.1 ? 100000 : 300;
      return wall(x, y, x + (random() - 0.5) * long, y + (random() - 0.5) * long);
    });
    walls.push(longest, wall(140, 0, 140, 1400), wall(0, 280, 1400, 280));
    const grid = wallGridOf(walls, cell, BOUNDS);
    for (let k = 0; k < 3000; k++) {
      const a = { x: coordinate(-300, 2000), y: coordinate(-300, 2000) };
      const far = random() < 0.2 ? 1500 : 2 * SQUARE;
      const b = {
        x: random() < 0.3 ? a.x : a.x + (random() - 0.5) * far,
        y: random() < 0.3 ? a.y : a.y + (random() - 0.5) * far,
      };
      expect(firstWallHit(a, b, grid.near(a, b)), `${a.x},${a.y} to ${b.x},${b.y}`).toBe(
        firstWallHit(a, b, walls),
      );
    }
  });

  it('makes the grid of an array of walls once, for the same cells and board', () => {
    const walls = [wall(280, 70, 280, 420)];
    const grid = wallGridOf(walls, 2 * SQUARE, BOUNDS);
    findWay(center(1, 3), center(6, 3), walls, options());
    expect(wallGridOf(walls, 2 * SQUARE, { ...BOUNDS })).toBe(grid);
    expect(wallGridOf([...walls], 2 * SQUARE, BOUNDS)).not.toBe(grid);
    expect(wallGridOf(walls, 2 * SQUARE, { ...BOUNDS, width: 2800 })).not.toBe(grid);
    expect(wallGridOf(walls, SQUARE, BOUNDS)).not.toBe(grid);
  });

  it('finds a way past the longest wall, within a frame', () => {
    // Across the board from corner to corner: from below it there is no way to above it.
    const shut = { from: center(1, 6), to: center(6, 1) };
    let way = findWay(shut.from, shut.to, [longest], options());
    expect(way.reached).toBe(false);
    expect(way.end.y).toBeGreaterThan(way.end.x);
    expectClear(shut.from, way.via, way.end, [longest]);
    // Ending in the middle of the board: round its end.
    const ending = wall(-100000, -100000, 700, 700);
    way = findWay(shut.from, shut.to, [ending], options());
    expect(way.reached).toBe(true);
    expect(way.via.length).toBeGreaterThan(0);
    expectClear(shut.from, way.via, way.end, [ending]);

    // A new array each time, as the first move of a drag has: the grid is made anew.
    expect(quickest(() => findWay(shut.from, shut.to, [longest], options()))).toBeLessThan(FRAME);
    expect(quickest(() => findWay(shut.from, shut.to, [ending], options()))).toBeLessThan(FRAME);
  });

  it('finds a way past 50 walls reaching far off the board, within a frame', () => {
    // Spokes of a wheel: from nearly as far off the board as the server takes to 500 pixels from its middle.
    const side = 60 * SQUARE;
    const bounds = { x: 0, y: 0, width: side, height: side };
    const middle = side / 2;
    const spoke = (angle: number, from: number, to: number) =>
      wall(
        middle + from * Math.cos(angle),
        middle + from * Math.sin(angle),
        middle + to * Math.cos(angle),
        middle + to * Math.sin(angle),
      );
    const turn = (2 * Math.PI) / 50;
    const walls = Array.from({ length: 50 }, (_, k) => spoke(k * turn, 500, 97000));
    const spot = (angle: number) => {
      const at = spoke(angle, middle - 2 * SQUARE, 0);
      return tokenDrop(at.x1, at.y1, 'GRID', false, SQUARE, 1, 'SQUARES');
    };
    // From between the first two spokes to between the next two: in to the hub and out again.
    const from = spot(turn / 2);
    const to = spot(turn * 1.5);
    const way = findWay(from, to, walls, options({ bounds }));
    expect(way.reached).toBe(true);
    expect(way.via.length).toBeGreaterThan(0);
    expect(Math.min(...way.via.map((p) => Math.hypot(p.x - middle, p.y - middle)))).toBeLessThan(
      600,
    );
    expectClear(from, way.via, way.end, walls);

    expect(quickest(() => findWay(from, to, [...walls], options({ bounds })))).toBeLessThan(FRAME);
  });

  it('straightens a way through a maze of hundreds of bends with a bounded number of checks', () => {
    // 200 walls: the way found goes by about 400 bends, each pair of which straightening could try to join.
    const bounds = { x: 0, y: 0, width: 201 * 2 * SQUARE, height: 10 * SQUARE };
    const walls = serpent(200, bounds.height);
    const from = center(0, 5);
    const to = center(401, 5);
    const way = findWay(from, to, walls, options({ bounds }));
    expect(way.reached).toBe(true);
    expect(way.via.length).toBeGreaterThanOrEqual(200);
    expectClear(from, way.via, way.end, walls);

    // The same straightening on the way's every spot, counting how often it asks for the walls near a shortcut.
    const grid = wallGridOf(walls, 2 * SQUARE, bounds);
    let asked = 0;
    const counting = {
      near: (a: BoardPoint, b: BoardPoint) => {
        asked++;
        return grid.near(a, b);
      },
    };
    const spots = [from, ...way.via, to];
    const again = simplified(spots, true, counting, options({ bounds }));
    expect(again.reached).toBe(true);
    expectClear(from, again.via, again.end, walls);
    expect(asked).toBeLessThanOrEqual(MAX_CUT_CHECKS);
    asked = 0;
    const limited = simplified(spots, true, counting, options({ bounds, maxVia: 30 }));
    expect(limited.via.length).toBeLessThanOrEqual(30);
    expect(asked).toBeLessThanOrEqual(2 * MAX_CUT_CHECKS);
    expect(spots.length * (spots.length - 1)).toBeGreaterThan(20 * MAX_CUT_CHECKS); // far fewer than all pairs

    expect(quickest(() => findWay(from, to, [...walls], options({ bounds })))).toBeLessThan(
      40 * FRAME,
    );
  });
});
