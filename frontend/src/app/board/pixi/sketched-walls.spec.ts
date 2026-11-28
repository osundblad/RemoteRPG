import { describe, expect, it } from 'vitest';
import type { Floor, Wall, WallKind } from '../../core/models';
import { HATCH_WIDTH } from './hatching';
import type { PencilLine } from './pencil';
import { sketchedWalls, wallChains, wallOpenings } from './sketched-walls';
import { contrastTone, SECRET_COLOR, THIN_WALL_WIDTH } from './wall-shapes';

const AREA = { x: -1000, y: -1000, width: 3000, height: 3000 };

let ids = 0;
function wall(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fields: Partial<Wall> & { kind?: WallKind } = {},
): Wall {
  return {
    id: `w${++ids}`,
    x1,
    y1,
    x2,
    y2,
    kind: 'WALL',
    doorOpen: false,
    revealed: false,
    color: '#333333',
    ...fields,
  };
}

/** The lines drawn in a color, and the widths they are drawn at. */
function inColor(walls: Wall[], color: number, isGm = true): PencilLine[] {
  return sketchedWalls(walls, 12, isGm, AREA).find((c) => c.color === color)?.lines ?? [];
}

/** Whether the line passes (within a few pixels) through (x, y). */
const through = (line: readonly number[], x: number, y: number) =>
  line.some((_, k) => k % 2 === 0 && Math.hypot(line[k] - x, line[k + 1] - y) < 0.01);

describe('wallChains', () => {
  it('joins walls meeting two by two at their ends into one run, around its corners', () => {
    expect(
      wallChains([
        [0, 0, 70, 0],
        [70, 0, 70, 70],
        [70, 70, 140, 70],
      ]),
    ).toEqual([[0, 0, 70, 0, 70, 70, 140, 70]]);
  });

  it('draws a closed room in one run that ends where it starts', () => {
    const [room] = wallChains([
      [0, 0, 70, 0],
      [70, 0, 70, 70],
      [70, 70, 0, 70],
      [0, 70, 0, 0],
    ]);
    expect(room).toHaveLength(10);
    expect(room.slice(0, 2)).toEqual(room.slice(-2));
  });

  it('starts and ends runs where three walls meet, and keeps a wall by itself as it is', () => {
    const chains = wallChains([
      [0, 0, 70, 0],
      [70, 0, 140, 0],
      [70, 0, 70, 70],
      [500, 500, 600, 500],
    ]);
    expect(chains).toHaveLength(4);
    expect(chains).toContainEqual([500, 500, 600, 500]);
    expect(chains.filter((c) => c.length === 4)).toHaveLength(4);
  });
});

describe('sketchedWalls', () => {
  it('draws a room of walls in its color as one wall-wide line through its corners', () => {
    const room = [
      wall(0, 0, 140, 0),
      wall(140, 0, 140, 140),
      wall(140, 140, 0, 140),
      wall(0, 140, 0, 0),
    ];
    const lines = inColor(room, 0x333333);
    expect(lines).toHaveLength(1);
    expect(lines[0].width).toBe(THIN_WALL_WIDTH);
    for (const [x, y] of [
      [0, 0],
      [140, 0],
      [140, 140],
      [0, 140],
    ]) {
      expect(through(lines[0].points, x, y)).toBe(true);
    }
  });

  it('hatches the rock outside thin walls, in their color, once floors tell the room from the rock', () => {
    const room = [
      wall(0, 0, 140, 0),
      wall(140, 0, 140, 140),
      wall(140, 140, 0, 140),
      wall(0, 140, 0, 0),
    ];
    const stone: Floor = {
      id: 'f',
      name: 'Stone',
      points: [0, 0, 140, 0, 140, 140, 0, 140],
      imageId: 'img',
      tileSquares: 1,
      rotation: 0,
      offsetX: 0,
      offsetY: 0,
      softEdge: 0,
      opacity: 1,
      stackOrder: 1,
    };
    const hatched = (floors: Floor[]) =>
      (
        sketchedWalls(room, 12, true, AREA, undefined, floors).find((c) => c.color === 0x333333)
          ?.lines ?? []
      ).filter((l) => l.width === HATCH_WIDTH);
    expect(hatched([])).toEqual([]);
    expect(hatched([stone]).length).toBeGreaterThan(10);
    expect(hatched([stone]).every((l) => !l.firm && l.cap === undefined)).toBe(true);
  });

  it('draws walls, doors and windows with a firm hand, the walls ending as asked, the hatching in quick strokes', () => {
    const walls = [
      wall(0, 0, 140, 0),
      wall(0, 70, 70, 70, { kind: 'SECRET_DOOR' }),
      wall(140, 0, 210, 0, { kind: 'DOOR' }),
    ];
    const lines = sketchedWalls(walls, 12, true, AREA, undefined, [], 'butt').flatMap(
      (c) => c.lines,
    );
    expect(lines.every((l) => l.firm)).toBe(true);
    // The plain wall and the secret door's dashes end as asked; the door's outline is not a wall's end.
    expect(lines.filter((l) => l.width === THIN_WALL_WIDTH).every((l) => l.cap === 'butt')).toBe(
      true,
    );
    expect(lines.filter((l) => l.width === 2).every((l) => l.cap === undefined)).toBe(true);
    // Round when nothing is said.
    expect(
      sketchedWalls([wall(0, 0, 140, 0)], 12, true, AREA)
        .flatMap((c) => c.lines)
        .every((l) => l.cap === 'round'),
    ).toBe(true);
  });

  it('draws each wall as thick as the board does, and joins only walls alike into one run', () => {
    const widths = { medium: 18, thick: 44 };
    // Three walls end to end: thin, thin, thick.
    const walls = [
      wall(0, 0, 70, 0),
      wall(70, 0, 140, 0),
      wall(140, 0, 210, 0, { thickness: 'THICK' }),
      wall(0, 70, 70, 70, { thickness: 'MEDIUM' }),
      wall(0, 140, 70, 140, { kind: 'SECRET_DOOR', thickness: 'THICK' }),
    ];
    const lines = sketchedWalls(walls, 12, true, AREA, widths).find(
      (c) => c.color === 0x333333,
    )!.lines;
    const thin = lines.filter((l) => l.width === THIN_WALL_WIDTH);
    expect(thin).toHaveLength(1);
    expect(through(thin[0].points, 140, 0)).toBe(true);
    expect(lines.filter((l) => l.width === 18)).toHaveLength(1);
    // The thick wall by itself, and the secret door's dashes as thick as it.
    expect(lines.filter((l) => l.width === 44).length).toBeGreaterThan(1);
  });

  it('keeps the colors apart, walls drawn before colors red for the GM and brown for players', () => {
    const walls = [wall(0, 0, 70, 0), wall(0, 70, 70, 70, { color: null })];
    expect(sketchedWalls(walls, 12, true, AREA).map((c) => c.color)).toEqual(
      expect.arrayContaining([0x333333, 0xff4d4d]),
    );
    expect(sketchedWalls(walls, 12, false, AREA).map((c) => c.color)).toContain(0x8b5a2b);
  });

  it('draws a hidden secret door as dashes, wall-wide, and leaves out what is far from the area', () => {
    const secret = wall(0, 0, 70, 0, { kind: 'SECRET_DOOR', color: null });
    const dashes = inColor([secret], SECRET_COLOR);
    // Dashes of 12 with gaps of 9 along 70: at 0, 21, 42 and 63.
    expect(dashes).toHaveLength(4);
    expect(dashes.every((l) => l.width === THIN_WALL_WIDTH)).toBe(true);

    const far = wall(10_000, 10_000, 10_070, 10_000);
    expect(sketchedWalls([far], 12, true, AREA)).toEqual([]);
  });

  it('outlines a door, hatched when closed, only outlined when open', () => {
    const closed = inColor([wall(0, 0, 70, 0, { kind: 'DOOR' })], 0x333333);
    const outline = closed.filter((l) => l.width === 2);
    const hatching = closed.filter((l) => l.width === 1.2);
    expect(outline).toHaveLength(4);
    expect(hatching.length).toBeGreaterThanOrEqual(3);

    const open = inColor([wall(0, 0, 70, 0, { kind: 'DOOR', doorOpen: true })], 0x333333);
    expect(open).toHaveLength(4);
    expect(open.every((l) => l.width === 2)).toBe(true);
  });

  it('marks a revealed secret door in purple: its outline and a diamond in the middle', () => {
    const door = wall(0, 0, 70, 0, { kind: 'SECRET_DOOR', revealed: true });
    const purple = inColor([door], SECRET_COLOR);
    // The door's four sides and the diamond's four.
    expect(purple).toHaveLength(8);
    // The diamond: four lines wholly near the door's centre (35, 0); the outline's long sides reach its ends.
    const nearCentre = (l: PencilLine) =>
      l.points.every((v, k) => Math.abs(v - (k % 2 === 0 ? 35 : 0)) < 8);
    expect(purple.filter(nearCentre)).toHaveLength(4);
    // Closed: hatched in the door's own color.
    expect(inColor([door], 0x333333).length).toBeGreaterThan(0);
  });

  it('draws a window as a thin outline, with a pane line when open and slats when closed', () => {
    const open = inColor([wall(0, 0, 70, 0, { kind: 'WINDOW', doorOpen: true })], 0x333333);
    expect(open.filter((l) => l.width === 2)).toHaveLength(4);
    expect(open.filter((l) => l.width === 1.2)).toHaveLength(1);

    const closed = wall(0, 0, 70, 0, { kind: 'WINDOW' });
    expect(inColor([closed], 0x333333)).toHaveLength(4);
    // Slats every 8 pixels or so along the window's 70, in a tone that shows on its color.
    expect(inColor([closed], contrastTone(0x333333)).length).toBeGreaterThanOrEqual(5);
  });

  it('tells where the doors and windows are, for the grid to be rubbed out there; not walls or hidden secret doors', () => {
    const openings = wallOpenings(
      [
        wall(0, 0, 70, 0),
        wall(0, 70, 70, 70, { kind: 'DOOR' }),
        wall(0, 140, 70, 140, { kind: 'WINDOW' }),
        wall(0, 210, 70, 210, { kind: 'SECRET_DOOR' }),
        wall(0, 280, 70, 280, { kind: 'SECRET_DOOR', revealed: true }),
      ],
      12,
    );
    // As long as the opening, as thick as the door (12) or half of it for the window.
    expect(openings).toEqual([
      [0, 76, 70, 76, 70, 64, 0, 64],
      [0, 143, 70, 143, 70, 137, 0, 137],
      [0, 286, 70, 286, 70, 274, 0, 274],
    ]);
  });

  it('draws a door as long as its opening, so a wall ending flat meets it', () => {
    // A wall up to x = 140, and a door on from there: the door's outline starts where the wall ends, not trimmed short.
    const lines = sketchedWalls(
      [wall(0, 0, 140, 0), wall(140, 0, 210, 0, { kind: 'DOOR' })],
      12,
      true,
      AREA,
      undefined,
      [],
      'butt',
    ).flatMap((c) => c.lines);
    // The door's outline, 2 wide (the wall is 5).
    const outline = lines.filter((l) => l.width === 2);
    const xs = outline.flatMap((l) => l.points.filter((_, k) => k % 2 === 0));
    expect(Math.min(...xs)).toBeGreaterThan(137);
    expect(Math.min(...xs)).toBeLessThan(143);
    expect(Math.max(...xs)).toBeGreaterThan(207);
  });

  it('draws the same walls alike every time', () => {
    const walls = [
      wall(0, 0, 140, 0),
      wall(140, 0, 140, 140),
      wall(0, 70, 70, 70, { kind: 'DOOR' }),
    ];
    expect(sketchedWalls(walls, 12, true, AREA)).toEqual(sketchedWalls(walls, 12, true, AREA));
  });
});
