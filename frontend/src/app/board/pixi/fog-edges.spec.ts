import { describe, expect, it } from 'vitest';
import { wall } from '../../../testing/pixi-board';
import { Fog, Wall } from '../../core/models';
import { FogPainter, fogPicture, sameWalls } from './fog-edges';

/** Fog of 10 by 4 cells of 14 pixels; the cells left of column {@code edge} explored (60), the rest not (255). */
function fogOf(edge: number): { fog: Fog; alphas: Uint8ClampedArray } {
  const fog = { originX: 0, originY: 0, cellSize: 14, cols: 10, rows: 4 } as Fog;
  const alphas = new Uint8ClampedArray(40).map((_, i) => (i % 10 < edge ? 60 : 255));
  return { fog, alphas };
}

/** The alpha of the picture at a board point. */
function at(picture: ReturnType<typeof fogPicture>, fog: Fog, x: number, y: number): number {
  const px = Math.floor((x / fog.cellSize) * picture.perCell);
  const py = Math.floor((y / fog.cellSize) * picture.perCell);
  return picture.data[(py * picture.width + px) * 4 + 3];
}

describe('fogPicture', () => {
  it('is several pixels a cell, in the fog’s color, at most 2 board pixels each', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0x08080c, []);
    expect(picture.perCell).toBe(7);
    expect([picture.width, picture.height]).toEqual([70, 28]);
    expect([...picture.data.slice(0, 4)]).toEqual([8, 8, 12, 60]);
  });

  it('blends the edge of what is explored softly over a cell, as stretching a pixel a cell does', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0, []);
    expect(at(picture, fog, 50, 20)).toBe(60); // past the middle of the last explored cell
    const between = at(picture, fog, 70, 20); // between the centers
    expect(between).toBeGreaterThan(120);
    expect(between).toBeLessThan(200);
    expect(at(picture, fog, 80, 20)).toBeGreaterThan(200);
    expect(at(picture, fog, 90, 20)).toBe(255);
  });

  it('stops the edge at a wall between the cells', () => {
    const { fog, alphas } = fogOf(5);
    const picture = fogPicture(fog, alphas, 0, [
      wall({ id: 'w', x1: 70, y1: -14, x2: 70, y2: 70 }),
    ]);
    expect(at(picture, fog, 68, 20)).toBe(60);
    expect(at(picture, fog, 72, 20)).toBe(255);
  });

  /** A wall on a half square runs through the middle of a column of cells, explored from the side it was seen from. */
  it('keeps a column of cells under a wall from spilling over it', () => {
    const { fog, alphas } = fogOf(6); // column 5, under the wall at x = 77, counts as explored
    const picture = fogPicture(fog, alphas, 0, [
      wall({ id: 'w', x1: 77, y1: -14, x2: 77, y2: 70 }),
    ]);
    expect(at(picture, fog, 74, 20)).toBe(60);
    expect(at(picture, fog, 80, 20)).toBe(255);
    for (let y = 1; y < 56; y += 2) {
      expect(at(picture, fog, 79, y)).toBe(255);
    }
  });

  it('blends past the end of a wall, and past doors and windows that are open', () => {
    const { fog, alphas } = fogOf(5);
    const short = fogPicture(fog, alphas, 0, [wall({ id: 'w', x1: 70, y1: 0, x2: 70, y2: 28 })]);
    expect(at(short, fog, 72, 10)).toBe(255);
    expect(at(short, fog, 72, 50)).toBeLessThan(255);

    const open: Wall = wall({
      id: 'd',
      kind: 'DOOR',
      doorOpen: true,
      x1: 70,
      y1: -14,
      x2: 70,
      y2: 70,
    });
    expect(at(fogPicture(fog, alphas, 0, [open]), fog, 72, 20)).toBeLessThan(255);
  });

  it('keeps its size, and its pixels, within 2048 on a large board', () => {
    const fog = { originX: 0, originY: 0, cellSize: 64, cols: 313, rows: 313 } as Fog;
    const picture = fogPicture(fog, new Uint8ClampedArray(313 * 313).fill(255), 0, []);
    expect(picture.perCell).toBe(6);
    expect(picture.width).toBeLessThanOrEqual(2048);
  });

  it('is a shade a cell where a cell is a single pixel, or has more walls near it than are looked at', () => {
    const { fog, alphas } = fogOf(5);
    const shades = Array.from({ length: 10 }, (_, i) => (i < 5 ? 60 : 255));
    const row = (picture: ReturnType<typeof fogPicture>, y: number) =>
      shades.map((_, i) => at(picture, fog, i * 14 + 1, y));
    const coarse = fogPicture(fog, alphas, 0, [], { pixel: 14, maxSide: 512 });
    expect(coarse.perCell).toBe(1);
    expect(row(coarse, 20)).toEqual(shades);

    const walls = Array.from({ length: 65 }, (_, i) =>
      wall({ id: `${i}`, x1: 0, y1: 40 + i / 100, x2: 140, y2: 40 + i / 100 }),
    );
    expect(row(fogPicture(fog, alphas, 0, walls), 20)).toEqual(shades);
    expect(row(fogPicture(fog, alphas, 0, walls.slice(1)), 20)).not.toEqual(shades);
  });

  it('is quick among thousands of walls across the board', () => {
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 150, rows: 100 } as Fog;
    const alphas = new Uint8ClampedArray(150 * 100).map((_, i) => (i % 7 < 4 ? 60 : 255));
    const walls = Array.from({ length: 2000 }, (_, i) =>
      wall({ id: `${i}`, x1: 0, y1: i * 0.7, x2: 2100, y2: 1400 - i * 0.7 }),
    );
    const started = performance.now();
    fogPicture(fog, alphas, 0, walls);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('is quick among many walls', () => {
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 150, rows: 100 } as Fog;
    // A checkerboard of explored squares: an edge in every square.
    const alphas = new Uint8ClampedArray(150 * 100).map((_, i) =>
      (Math.floor((i % 150) / 5) + Math.floor(i / 750)) % 2 ? 60 : 255,
    );
    const walls = Array.from({ length: 2000 }, (_, i) =>
      wall({
        id: `${i}`,
        x1: (i % 50) * 42,
        y1: Math.floor(i / 50) * 35,
        x2: (i % 50) * 42 + 35,
        y2: Math.floor(i / 50) * 35,
      }),
    );
    const started = performance.now();
    fogPicture(fog, alphas, 0, walls);
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

/** Where two pictures first differ, in bytes; -1 when they are the same. */
function firstDifference(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  if (a.length !== b.length) {
    return Math.min(a.length, b.length);
  }
  return a.findIndex((byte, i) => byte !== b[i]);
}

describe('FogPainter', () => {
  const COLS = 40;
  const ROWS = 30;
  const board = { originX: 28, originY: -14, cellSize: 14, cols: COLS, rows: ROWS } as Fog;

  /** A random number generator that gives the same numbers for the same seed. */
  function randomOf(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
  }

  function wallsOf(random: () => number, count: number): Wall[] {
    return Array.from({ length: count }, (_, i) => {
      const x = 28 + random() * COLS * 14;
      const y = -14 + random() * ROWS * 14;
      const angle = random() * Math.PI;
      const length = 10 + random() * 120;
      return wall({
        id: `w${i}`,
        x1: x,
        y1: y,
        x2: x + Math.cos(angle) * length,
        y2: y + Math.sin(angle) * length,
        ...(i % 7 === 0 ? { kind: 'DOOR' as const, doorOpen: i % 14 === 0 } : {}),
      });
    });
  }

  /** Explores a room: a box of cells, as a PC that sees more does. */
  function explore(alphas: Uint8ClampedArray, random: () => number): void {
    const col = Math.floor(random() * COLS);
    const row = Math.floor(random() * ROWS);
    const wide = 1 + Math.floor(random() * 9);
    const high = 1 + Math.floor(random() * 9);
    for (let r = row; r < Math.min(ROWS, row + high); r++) {
      alphas.fill(60, r * COLS + col, r * COLS + Math.min(COLS, col + wide));
    }
  }

  it.each([1, 2, 3, 4, 5, 6])(
    'makes each picture as one made from nothing, as more is explored step by step (seed %i)',
    (seed) => {
      const random = randomOf(seed);
      const walls = wallsOf(random, 60);
      const painter = new FogPainter();
      const alphas = new Uint8ClampedArray(COLS * ROWS).fill(255);

      for (let step = 0; step < 12; step++) {
        const before = alphas.slice();
        explore(alphas, random);
        const { picture, changed } = painter.paint(board, alphas, 0x08080c, walls);

        const fresh = fogPicture(board, alphas, 0x08080c, walls);
        // The first picture is new; a later one unless the room was explored already.
        expect(changed).toBe(step === 0 || firstDifference(before, alphas) !== -1);
        expect([picture.width, picture.height, picture.perCell]).toEqual([
          fresh.width,
          fresh.height,
          fresh.perCell,
        ]);
        expect(firstDifference(picture.data, fresh.data)).toBe(-1);
      }
    },
  );

  it.each([7, 8, 9])(
    'makes each picture as one made from nothing when any cells change, at the edges too (seed %i)',
    (seed) => {
      const random = randomOf(seed);
      const walls = wallsOf(random, 40);
      const painter = new FogPainter();
      const alphas = new Uint8ClampedArray(COLS * ROWS).map(() => (random() < 0.5 ? 60 : 255));
      painter.paint(board, alphas, 0, walls);

      for (let step = 0; step < 10; step++) {
        // A few cells anywhere, to explored or back (exploration started over), the corners among them.
        for (let i = 0; i < 6; i++) {
          alphas[Math.floor(random() * alphas.length)] = random() < 0.5 ? 60 : 255;
        }
        alphas[step % 2 ? 0 : alphas.length - 1] = step % 3 ? 60 : 255;
        alphas[step % 2 ? COLS - 1 : (ROWS - 1) * COLS] = step % 3 ? 255 : 60;

        const { picture } = painter.paint(board, alphas, 0, walls);

        expect(firstDifference(picture.data, fogPicture(board, alphas, 0, walls).data)).toBe(-1);
      }
    },
  );

  /** A number that differs for pictures that differ, all but surely. */
  function checksum(data: Uint8ClampedArray): number {
    let sum = 0;
    for (const byte of data) {
      sum = (Math.imul(sum, 31) + byte) >>> 0;
    }
    return sum;
  }

  it.each([
    [11, 2981569267],
    [12, 381417794],
    [13, 714278810],
  ])('makes the pictures it always made, to the byte (seed %i)', (seed, expected) => {
    const random = randomOf(seed);
    // Walls from one random point to another near it: no sines, which may round otherwise elsewhere.
    const walls = Array.from({ length: 80 }, (_, i) => {
      const x = 28 + random() * COLS * 14;
      const y = -14 + random() * ROWS * 14;
      return wall({
        id: `w${i}`,
        x1: x,
        y1: y,
        x2: x + random() * 160 - 80,
        y2: y + random() * 160 - 80,
      });
    });
    const alphas = new Uint8ClampedArray(COLS * ROWS).fill(255);
    for (let room = 0; room < 14; room++) {
      explore(alphas, random);
    }

    expect(checksum(fogPicture(board, alphas, 0x08080c, walls).data)).toBe(expected);
  });

  it('says that nothing changed for the same shades, and gives the same picture', () => {
    const painter = new FogPainter();
    const { fog, alphas } = fogOf(5);
    const first = painter.paint(fog, alphas, 0, []);
    const bytes = first.picture.data.slice();

    const again = painter.paint(fog, alphas.slice(), 0, []);

    expect(first.changed).toBe(true);
    expect(again.changed).toBe(false);
    expect(again.picture).toBe(first.picture);
    expect(firstDifference(again.picture.data, bytes)).toBe(-1);
  });

  it('works out only the cells near those that changed', () => {
    const painter = new FogPainter();
    const fog = { originX: 0, originY: 0, cellSize: 14, cols: 60, rows: 60 } as Fog;
    const alphas = new Uint8ClampedArray(3600).fill(255);
    alphas.fill(60, 0, 1800);
    const { picture } = painter.paint(fog, alphas, 0, []);
    const before = picture.data.slice();

    alphas[50 * 60 + 50] = 60;
    const after = painter.paint(fog, alphas, 0, []).picture;

    // Other bytes only within two cells of the one explored, of seven pixels each.
    let first = Infinity;
    let last = -1;
    after.data.forEach((byte, i) => {
      if (byte !== before[i]) {
        first = Math.min(first, i);
        last = Math.max(last, i);
      }
    });
    const cellOf = (i: number) => [
      Math.floor(((i / 4) % after.width) / after.perCell),
      Math.floor(i / 4 / after.width / after.perCell),
    ];
    expect(cellOf(first)[1]).toBeGreaterThanOrEqual(48);
    expect(cellOf(last)[1]).toBeLessThanOrEqual(52);
    expect(firstDifference(after.data, fogPicture(fog, alphas, 0, []).data)).toBe(-1);
  });

  it.each([21, 22, 23, 24])(
    'makes each picture as one made from nothing as walls come and go, with what is explored (seed %i)',
    (seed) => {
      const random = randomOf(seed);
      const all = wallsOf(random, 90);
      // The players know some walls, and come to know more with what they explore.
      let known = all.slice(0, 30);
      const painter = new FogPainter();
      const alphas = new Uint8ClampedArray(COLS * ROWS).fill(255);
      explore(alphas, random);
      painter.paint(board, alphas, 0, known);

      for (let step = 0; step < 14; step++) {
        if (step % 3 !== 2) {
          explore(alphas, random);
        }
        if (step % 4 === 3) {
          // A wall deleted, a door opened (it no longer stops the view) and one closed again.
          known = known
            .filter((_, i) => i !== step)
            .map((w, i) =>
              i === 2 * step ? { ...w, kind: 'DOOR' as const, doorOpen: step % 8 === 3 } : w,
            );
        } else {
          known = [...known, ...all.slice(30 + 4 * step, 34 + 4 * step)];
        }

        const { picture } = painter.paint(board, alphas, 0, known);

        expect(firstDifference(picture.data, fogPicture(board, alphas, 0, known).data)).toBe(-1);
      }
    },
  );

  it('works out the cells near a wall that came or went, and nothing for one that is nowhere near', () => {
    const painter = new FogPainter();
    const { fog, alphas } = fogOf(5);
    const between = wall({ id: 'w', x1: 70, y1: -14, x2: 70, y2: 70 });
    const first = painter.paint(fog, alphas, 0, []).picture;
    expect(at(first, fog, 72, 20)).toBeLessThan(255);

    const walled = painter.paint(fog, alphas, 0, [between]);
    expect(walled.changed).toBe(true);
    expect(walled.picture).toBe(first); // the picture it had, with the cells by the wall done again
    expect(at(walled.picture, fog, 72, 20)).toBe(255);
    expect(firstDifference(walled.picture.data, fogPicture(fog, alphas, 0, [between]).data)).toBe(
      -1,
    );

    // The same wall as another object, a door that is open, and a wall far off the board change nothing.
    const open = wall({ id: 'd', kind: 'DOOR', doorOpen: true, x1: 0, y1: 0, x2: 140, y2: 56 });
    expect(painter.paint(fog, alphas, 0, [{ ...between }, open]).changed).toBe(false);
    const far = wall({ id: 'f', x1: 900, y1: 900, x2: 990, y2: 900 });
    expect(painter.paint(fog, alphas, 0, [between, far]).changed).toBe(false);
    expect(painter.paint(fog, alphas, 0, [between]).changed).toBe(false);

    const gone = painter.paint(fog, alphas, 0, []);
    expect(gone.changed).toBe(true);
    expect(firstDifference(gone.picture.data, fogPicture(fog, alphas, 0, []).data)).toBe(-1);
  });

  it('starts from nothing on another board and in another color', () => {
    const painter = new FogPainter();
    const { fog, alphas } = fogOf(5);
    const between = wall({ id: 'w', x1: 70, y1: -14, x2: 70, y2: 70 });
    const first = painter.paint(fog, alphas, 0, [between]).picture;

    const colored = painter.paint(fog, alphas, 0x08080c, [between]);
    expect(colored.changed).toBe(true);
    expect(colored.picture).not.toBe(first);
    expect([...colored.picture.data.slice(0, 4)]).toEqual([8, 8, 12, 60]);

    const moved = painter.paint({ ...fog, originX: 14 }, alphas, 0x08080c, [between]);
    expect(moved.changed).toBe(true);
    expect(
      firstDifference(
        moved.picture.data,
        fogPicture({ ...fog, originX: 14 }, alphas, 0x08080c, [between]).data,
      ),
    ).toBe(-1);

    const larger = { ...fog, rows: 5 };
    const more = new Uint8ClampedArray(50).fill(255);
    expect(painter.paint(larger, more, 0x08080c, [between]).picture.height).toBe(35);
  });

  it('forgets its picture when told to, and makes the next from nothing', () => {
    const painter = new FogPainter();
    const { fog, alphas } = fogOf(5);
    const first = painter.paint(fog, alphas, 0, []).picture;

    painter.forget();
    const next = painter.paint(fog, alphas, 0, []);

    expect(next.changed).toBe(true);
    expect(next.picture).not.toBe(first);
    expect(firstDifference(next.picture.data, first.data)).toBe(-1);
  });

  it('is not changed by shades changed after they were painted', () => {
    const painter = new FogPainter();
    const { fog, alphas } = fogOf(5);
    painter.paint(fog, alphas, 0, []);

    alphas.fill(60);

    const after = painter.paint(fog, alphas, 0, []);
    expect(after.changed).toBe(true);
    expect(at(after.picture, fog, 130, 20)).toBe(60);
  });
});

describe('sameWalls', () => {
  it('knows walls in the same places as the same, whatever else they are', () => {
    const a = wall({ id: 'a', x1: 0, y1: 0, x2: 70, y2: 0 });

    expect(sameWalls([a], [a])).toBe(true);
    expect(sameWalls([a], [{ ...a, id: 'b', color: '#ff0000' }])).toBe(true);
    expect(sameWalls([a], [{ ...a, x2: 71 }])).toBe(false);
    expect(sameWalls([a], [a, a])).toBe(false);
    expect(sameWalls([], [])).toBe(true);
  });
});

describe('a wall that bends, in the fog', () => {
  const bent = wall({ id: 'b', x1: 70, y1: 0, x2: 0, y2: 28, bends: [70, 28] });

  it('stops the edge as its lines drawn as walls of their own do', () => {
    const { fog, alphas } = fogOf(5);
    const apart = [
      wall({ id: '1', x1: 70, y1: 0, x2: 70, y2: 28 }),
      wall({ id: '2', x1: 70, y1: 28, x2: 0, y2: 28 }),
    ];
    expect(fogPicture(fog, alphas, 0, [bent]).data).toEqual(fogPicture(fog, alphas, 0, apart).data);
  });

  it('is another wall when only its bends or gaps are others', () => {
    expect(sameWalls([bent], [{ ...bent, bends: [70, 28] }])).toBe(true);
    expect(sameWalls([bent], [{ ...bent, bends: [70, 35] }])).toBe(false);
    expect(sameWalls([bent], [{ ...bent, gaps: [0] }])).toBe(false);
  });
});
