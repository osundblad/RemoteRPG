import { describe, expect, it } from 'vitest';
import { MapInfo } from '../core/models';
import { hexCenter, hexFootprint } from '../core/hexes';
import {
  areaHexSpots,
  areaSpots,
  blockSize,
  blockSpot,
  defaultAreas,
  objectRect,
  onBoard,
  placementAreas,
  tokenFootprint,
  tokenKind,
  tokenRect,
} from './placement-areas';

const S = 70;
/** A board of the given size in squares, from (0, 0). */
const board = (cols: number, rows: number, originX = 0, originY = 0) => ({
  originX,
  originY,
  worldWidth: cols * S,
  worldHeight: rows * S,
});

describe('defaultAreas', () => {
  it('puts PCs top left (8 by 2), NPCs bottom left and objects bottom right (half the width each)', () => {
    expect(defaultAreas(board(30, 20))).toEqual({
      pc: { x: 0, y: 0, width: 8 * S, height: 2 * S },
      npc: { x: 0, y: 18 * S, width: 15 * S, height: 2 * S },
      object: { x: 15 * S, y: 18 * S, width: 15 * S, height: 2 * S },
    });
  });

  it('gives an odd square across to the objects', () => {
    const areas = defaultAreas(board(17, 10));
    expect(areas.npc.width).toBe(8 * S);
    expect(areas.object).toEqual({ x: 8 * S, y: 8 * S, width: 9 * S, height: 2 * S });
  });

  it('lets NPCs and objects each take the whole width of a board under 16 squares across', () => {
    const areas = defaultAreas(board(15, 10));
    expect(areas.npc).toEqual({ x: 0, y: 8 * S, width: 15 * S, height: 2 * S });
    expect(areas.object).toEqual(areas.npc);
  });

  it('fits a tiny board, and follows a board that has grown up and left', () => {
    expect(defaultAreas(board(5, 1)).pc).toEqual({ x: 0, y: 0, width: 5 * S, height: S });
    const grown = defaultAreas(board(20, 10, -2 * S, -3 * S));
    expect(grown.pc).toMatchObject({ x: -2 * S, y: -3 * S });
    expect(grown.npc).toMatchObject({ x: -2 * S, y: 5 * S });
  });
});

describe('placementAreas', () => {
  const map = (areas: Partial<MapInfo>) => ({ ...board(30, 20), ...areas }) as MapInfo;

  it("uses the map's own areas where it has them and the defaults elsewhere", () => {
    const pc = { x: 5 * S, y: 5 * S, width: 4 * S, height: S };
    const areas = placementAreas(map({ pcArea: pc, npcArea: null }));
    expect(areas.pc).toEqual(pc);
    expect(areas.npc).toEqual(defaultAreas(board(30, 20)).npc);
    expect(areas.object).toEqual(defaultAreas(board(30, 20)).object);
  });

  it('keeps an area on the board once the board has shrunk', () => {
    const areas = placementAreas(map({ pcArea: { x: 28 * S, y: 0, width: 8 * S, height: 2 * S } }));
    expect(areas.pc).toEqual({ x: 22 * S, y: 0, width: 8 * S, height: 2 * S });
    expect(onBoard({ x: 0, y: 0, width: 40 * S, height: S }, board(30, 20)).width).toBe(30 * S);
  });
});

describe('areaSpots', () => {
  const pcArea = { x: 0, y: 0, width: 3 * S, height: 2 * S };
  const one = { width: 1, height: 1 };

  it('fills the rows from the top, left to right, a square each', () => {
    expect(areaSpots(pcArea, board(20, 20), [one, one, one, one], [])).toEqual([
      { x: 35, y: 35 },
      { x: 105, y: 35 },
      { x: 175, y: 35 },
      { x: 35, y: 105 },
    ]);
  });

  it('leaves out the squares something already stands on', () => {
    const occupied = [tokenRect({ x: 35, y: 35 }), tokenRect({ x: 175, y: 35 })];
    expect(areaSpots(pcArea, board(20, 20), [one, one], occupied)).toEqual([
      { x: 105, y: 35 },
      { x: 35, y: 105 },
    ]);
  });

  it('spills over below a full area in the top half, and above one in the bottom half', () => {
    const top = areaSpots({ x: 0, y: 0, width: S, height: S }, board(20, 20), [one, one], []);
    expect(top[1]).toEqual({ x: 35, y: 105 });
    const bottom = areaSpots(
      { x: 0, y: 19 * S, width: S, height: S },
      board(20, 20),
      [one, one],
      [],
    );
    expect(bottom[1]).toEqual({ x: 35, y: 18 * S + 35 });
  });

  it('stacks what is left in the corner once the board is full', () => {
    const tiny = board(1, 1);
    expect(areaSpots({ x: 0, y: 0, width: S, height: S }, tiny, [one, one], [])).toEqual([
      { x: 35, y: 35 },
      { x: 35, y: 35 },
    ]);
  });

  it('packs objects by their size, without overlapping the ones there', () => {
    const area = { x: 0, y: 0, width: 6 * S, height: 2 * S };
    const table = objectRect({ x: S, y: S, width: 2, height: 2, rotation: 0 });
    const spots = areaSpots(
      area,
      board(20, 20),
      [
        { width: 3, height: 1 },
        { width: 1.5, height: 1 },
      ],
      [table],
    );
    expect(spots).toEqual([
      { x: 2 * S + 1.5 * S, y: S / 2 }, // right of the table
      { x: 2 * S + 0.75 * S, y: 1.5 * S }, // too wide for the last square of the row: the next row
    ]);
  });

  it('puts an object wider than the area at its left edge', () => {
    const spots = areaSpots(
      { x: 0, y: 0, width: 2 * S, height: S },
      board(20, 20),
      [{ width: 4, height: 1 }],
      [],
    );
    expect(spots).toEqual([{ x: 2 * S, y: S / 2 }]);
  });
});

describe('areaHexSpots', () => {
  const key = (h: { q: number; r: number }) => `${h.q},${h.r}`;

  it('puts new tokens in the middles of free hexes in the area, from its top row, never on one taken', () => {
    const area = { x: 0, y: 0, width: 4 * S, height: 2 * S };
    const pip = hexCenter('HEX_POINTY', { q: 0, r: 0 });
    const spots = areaHexSpots(area, board(20, 20), [1, 1, 1], [{ ...pip, size: 1 }], 'HEX_POINTY');
    expect(spots).toEqual([
      hexCenter('HEX_POINTY', { q: 1, r: 0 }),
      hexCenter('HEX_POINTY', { q: 2, r: 0 }),
      hexCenter('HEX_POINTY', { q: 3, r: 0 }),
    ]);
  });

  it('puts a token of 2 where three free hexes meet, whole on the board, its hexes taken then', () => {
    const area = { x: 0, y: 0, width: 6 * S, height: 3 * S };
    const spots = areaHexSpots(area, board(20, 20), [2, 2, 1], [], 'HEX_FLAT');
    const hexes = spots.map((spot, i) => hexFootprint('HEX_FLAT', spot.x, spot.y, [2, 2, 1][i]));
    expect(hexes.map((h) => h.length)).toEqual([3, 3, 1]);
    const all = hexes.flat().map(key);
    expect(new Set(all).size).toBe(all.length);
    for (const hex of hexes.flat()) {
      const c = hexCenter('HEX_FLAT', hex);
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('spills over toward the middle of the board once the area is full', () => {
    // An area of one hex along the bottom of the board: the next token goes in the row above it.
    const area = { x: 0, y: 9 * S, width: S, height: S };
    const spots = areaHexSpots(area, board(10, 10), [1, 1], [], 'HEX_POINTY');
    expect(spots[0].y).toBeGreaterThanOrEqual(9 * S);
    expect(spots[1].y).toBeLessThan(spots[0].y);
  });
});

describe('objectRect', () => {
  it('is the box the object covers, turned', () => {
    expect(objectRect({ x: 0, y: 0, width: 2, height: 1, rotation: 0 })).toEqual({
      x: -S,
      y: -S / 2,
      width: 2 * S,
      height: S,
    });
    const turned = objectRect({ x: 0, y: 0, width: 2, height: 1, rotation: 90 });
    expect(turned.width).toBeCloseTo(S);
    expect(turned.height).toBeCloseTo(2 * S);
  });
});

describe('tokenRect and tokenFootprint', () => {
  it('are the squares a token takes, a ½ token still its one', () => {
    expect(tokenRect({ x: 35, y: 35 })).toEqual({ x: 0, y: 0, width: S, height: S });
    expect(tokenRect({ x: 35, y: 35, size: 0.5 })).toEqual({ x: 0, y: 0, width: S, height: S });
    expect(tokenRect({ x: 140, y: 140, size: 2 })).toEqual({
      x: 70,
      y: 70,
      width: 2 * S,
      height: 2 * S,
    });
    expect(tokenFootprint(undefined)).toEqual({ width: 1, height: 1 });
    expect(tokenFootprint(0.5)).toEqual({ width: 1, height: 1 });
    expect(tokenFootprint(3)).toEqual({ width: 3, height: 3 });
  });

  it('put a big token down on whole squares, beside what is there', () => {
    const area = { x: 0, y: 0, width: 4 * S, height: 2 * S };
    const occupied = [tokenRect({ x: 35, y: 35 })];
    expect(areaSpots(area, board(20, 20), [tokenFootprint(2)], occupied)).toEqual([
      { x: 140, y: 70 },
    ]);
  });
});

describe('tokenKind', () => {
  it('puts PCs in the PC area and NPCs in the NPC area', () => {
    expect(tokenKind('PC')).toBe('pc');
    expect(tokenKind('NPC')).toBe('npc');
  });
});

/** Objects laid out by the server in ObjectImportTests.laysOutABlockAsLargeAsThePageReckons, too. */
const MIXED = [
  { width: 5, height: 2 },
  { width: 6.5, height: 3 },
  { width: 1, height: 1 },
  { width: 14, height: 1.5 },
  { width: 2, height: 4 },
];

describe('blockSize', () => {
  it('is that of the rows the server lays objects out in, half a square apart', () => {
    expect(blockSize([{ width: 3, height: 2 }])).toEqual({ width: 3, height: 2 });
    // 5 + 6.5 and a gap just fill a row; the 14 wide one has a row of its own.
    expect(blockSize(MIXED)).toEqual({ width: 14, height: 3 + 1 + 1.5 + 4 + 3 * 0.5 });
    expect(blockSize([])).toEqual({ width: 0, height: 0 });
  });
});

describe('blockSpot', () => {
  const map = board(30, 20);
  const area = { x: 15 * S, y: 10 * S, width: 15 * S, height: 4 * S };
  const three = [1, 2, 3].map(() => ({ width: 2, height: 2 })); // 7 by 2 squares
  const block = (corner: { x: number; y: number }) => ({ ...corner, width: 7 * S, height: 2 * S });

  it("is the area's corner on an empty map", () => {
    expect(blockSpot(area, map, three, [])).toEqual({ x: 15 * S, y: 10 * S });
  });

  it('is beside and then below what is there, so a set added again lands on free squares', () => {
    const first = block(blockSpot(area, map, three, []));
    const second = block(blockSpot(area, map, three, [first]));
    const third = block(blockSpot(area, map, three, [first, second]));
    expect(second).toMatchObject({ x: 22 * S, y: 10 * S });
    expect(third).toMatchObject({ x: 15 * S, y: 12 * S });
  });

  it('stays on the board for a block too large for the area, up from one at the bottom', () => {
    const bottom = { x: 24 * S, y: 18 * S, width: 6 * S, height: 2 * S };
    const tall = Array.from({ length: 9 }, () => ({ width: 5, height: 2 })); // 10.5 by 12 squares
    const corner = blockSpot(bottom, map, tall, []);
    expect(blockSize(tall)).toEqual({ width: 10.5, height: 12 });
    expect(corner.x + 10.5 * S).toBeLessThanOrEqual(30 * S);
    expect(corner.y + 12 * S).toBeLessThanOrEqual(20 * S);
    expect(corner.y).toBeGreaterThanOrEqual(0);
  });

  it("is the area's corner where there is no room at all", () => {
    const everything = { x: 0, y: 0, width: 30 * S, height: 20 * S };
    expect(blockSpot(area, map, three, [everything])).toEqual({ x: 15 * S, y: 10 * S });
  });
});
