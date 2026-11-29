import { describe, expect, it } from 'vitest';
import type { Floor, Wall, WallKind, WallThickness } from '../../core/models';
import { inPolygon, pointsOf } from '../floor-geometry';
import { GRID_SIZE } from './board-context';
import {
  BAND_SQUARES,
  CLUSTER_STROKES,
  HATCH_CELL,
  HATCH_MARGIN,
  hatching,
  hatchingInCells,
  isThinWall,
} from './hatching';

const AREA = { x: -700, y: -700, width: 2100, height: 2100 };

let ids = 0;
function wall(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  fields: { kind?: WallKind; thickness?: WallThickness; revealed?: boolean; color?: string } = {},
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

function floor(points: number[]): Floor {
  return {
    id: `f${++ids}`,
    name: 'Stone',
    points,
    imageId: 'img',
    tileSquares: 1,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    softEdge: 0,
    opacity: 1,
    stackOrder: ids,
  };
}

/** A room of 4 by 3 squares: its floor, and thin walls along its edges. */
const ROOM = [0, 0, 280, 0, 280, 210, 0, 210];
function room(fields: Parameters<typeof wall>[4] = {}): Wall[] {
  return [
    wall(0, 0, 280, 0, fields),
    wall(280, 0, 280, 210, fields),
    wall(280, 210, 0, 210, fields),
    wall(0, 210, 0, 0, fields),
  ];
}

const colorOf = (w: Wall) => (w.color === '#aa0000' ? 0xaa0000 : 0x333333);

/** Every stroke of the hatching, of whatever color. */
const strokesOf = (walls: Wall[], floors: Floor[], area = AREA) =>
  hatching(walls, floors, area, colorOf).flatMap((h) => h.strokes);

/** Points along a stroke: its ends and between. */
const along = ([x1, y1, x2, y2]: number[]) =>
  [0, 0.25, 0.5, 0.75, 1].map((t) => ({ x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t }));

describe('hatching', () => {
  it('hatches nothing on a map without floors: nothing tells the rooms from the rock', () => {
    expect(strokesOf(room(), [])).toEqual([]);
  });

  it('hatches the rock all round a room, never on its floor, and no farther than the band reaches', () => {
    const strokes = strokesOf(room(), [floor(ROOM)]);
    expect(strokes.length).toBeGreaterThan(20);
    const polygon = pointsOf(ROOM);
    const farthest = BAND_SQUARES * GRID_SIZE * 1.3 + 2;
    for (const stroke of strokes) {
      for (const p of along(stroke)) {
        // Not inside the room, but for a hair at its edge.
        const inside = inPolygon(polygon, p) && p.x > 1 && p.x < 279 && p.y > 1 && p.y < 209;
        expect(inside).toBe(false);
        // How far out of the room it is: within the band's widest reach of the walls.
        const out = Math.hypot(Math.max(-p.x, p.x - 280, 0), Math.max(-p.y, p.y - 210, 0));
        expect(out).toBeLessThanOrEqual(farthest);
      }
    }
    // On every side of the room.
    const middles = strokes.map((s) => along(s)[2]);
    expect(middles.some((p) => p.y < 0)).toBe(true);
    expect(middles.some((p) => p.y > 210)).toBe(true);
    expect(middles.some((p) => p.x < 0)).toBe(true);
    expect(middles.some((p) => p.x > 280)).toBe(true);
  });

  it('draws clusters of a few parallel strokes, each cluster at its own angle', () => {
    const strokes = strokesOf(room(), [floor(ROOM)]);
    const angles = new Set(
      strokes.map(([x1, y1, x2, y2]) =>
        Math.round(((Math.atan2(y2 - y1, x2 - x1) + Math.PI) % Math.PI) * 10),
      ),
    );
    expect(angles.size).toBeGreaterThan(8);
    expect(strokes.length).toBeLessThan(400 * CLUSTER_STROKES[1]);
  });

  it("packs the strokes close, as on Dyson's maps: the rock along a wall dark with them", () => {
    // A room 10 squares across: along the middle of its top side, how much stroke lies in each square pixel of the band.
    const walls = [
      wall(0, 0, 700, 0),
      wall(700, 0, 700, 700),
      wall(700, 700, 0, 700),
      wall(0, 700, 0, 0),
    ];
    const strokes = strokesOf(walls, [floor([0, 0, 700, 0, 700, 700, 0, 700])]);
    let ink = 0;
    for (const [x1, y1, x2, y2] of strokes) {
      const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
      if (my < 0 && mx > 100 && mx < 600) {
        ink += Math.hypot(x2 - x1, y2 - y1);
      }
    }
    // At least 0.3 pixels of stroke per square pixel: strokes about 3 pixels apart, or closer, all the way.
    expect(ink / (500 * BAND_SQUARES * GRID_SIZE)).toBeGreaterThan(0.3);
  });

  it('hatches only thin walls: medium and thick walls are walls with rooms on both sides', () => {
    expect(strokesOf(room({ thickness: 'MEDIUM' }), [floor(ROOM)])).toEqual([]);
    expect(strokesOf(room({ thickness: 'THICK' }), [floor(ROOM)])).toEqual([]);
    expect(isThinWall(wall(0, 0, 70, 0))).toBe(true);
    expect(isThinWall(wall(0, 0, 70, 0, { thickness: 'THIN' }))).toBe(true);
    expect(isThinWall(wall(0, 0, 70, 0, { thickness: 'MEDIUM' }))).toBe(false);
  });

  it('hatches nothing along a thin wall between two rooms', () => {
    // Two rooms side by side, the wall between them at x = 280 and floor on both sides of it.
    const between = [wall(280, 0, 280, 210)];
    expect(strokesOf(between, [floor(ROOM), floor([280, 0, 560, 0, 560, 210, 280, 210])])).toEqual(
      [],
    );
  });

  it('hatches beside a hidden secret door as beside a wall, not beside a door', () => {
    const top = [0, -140, 280, -140, 280, 0, 0, 0];
    const strokes = (kind: WallKind, revealed = false) =>
      strokesOf([wall(0, 0, 280, 0, { kind, revealed })], [floor(top)]);
    expect(strokes('SECRET_DOOR').length).toBeGreaterThan(0);
    expect(strokes('SECRET_DOOR', true)).toEqual([]);
    expect(strokes('DOOR')).toEqual([]);
    // Below the wall: the rock; above it is the room.
    expect(strokes('WALL').every((s) => along(s)[2].y > 0)).toBe(true);
  });

  it('hatches in the color of the wall the rock lies along', () => {
    const walls = room();
    walls[0] = wall(0, 0, 280, 0, { color: '#aa0000' });
    const colors = hatching(walls, [floor(ROOM)], AREA, colorOf).map((h) => h.color);
    expect(colors).toEqual(expect.arrayContaining([0xaa0000, 0x333333]));
  });

  it('draws the same strokes in any picture of that part of the map', () => {
    const all = strokesOf(room(), [floor(ROOM)]);
    expect(strokesOf(room(), [floor(ROOM)])).toEqual(all);
    // A picture of only the room's left side: the strokes there are the same ones.
    const left = strokesOf(room(), [floor(ROOM)], { x: -100, y: -100, width: 150, height: 410 });
    const key = (s: number[]) => s.map((v) => v.toFixed(3)).join();
    const allKeys = new Set(all.map(key));
    expect(left.length).toBeGreaterThan(0);
    expect(left.every((s) => allKeys.has(key(s)))).toBe(true);
  });

  it('gives the same strokes a part at a time, each part from only the walls and floors within reach of it', () => {
    // Two rooms far apart, one with a red wall, and the cells over both.
    const far = (w: Wall) => ({ ...w, id: `${w.id}-far`, x1: w.x1 + 1400, x2: w.x2 + 1400 });
    const walls = [...room(), ...room({ color: '#aa0000' }).map(far)];
    const floors = [floor(ROOM), floor(ROOM.map((v, k) => (k % 2 === 0 ? v + 1400 : v)))];
    const all = { i0: -20, i1: 109, j0: -20, j1: 31 };
    const keyed = (hatches: { color: number; strokes: number[][] }[]) =>
      hatches
        .flatMap(({ color, strokes }) =>
          strokes.map((st) => `${color}:${st.map((v) => v.toFixed(3))}`),
        )
        .sort();
    const whole = keyed(hatchingInCells(walls, floors, all, colorOf));

    const parts: { color: number; strokes: number[][] }[] = [];
    for (let i0 = all.i0; i0 <= all.i1; i0 += 16) {
      for (let j0 = all.j0; j0 <= all.j1; j0 += 16) {
        const cells = { i0, i1: Math.min(all.i1, i0 + 15), j0, j1: Math.min(all.j1, j0 + 15) };
        const [left, top] = [
          cells.i0 * HATCH_CELL - HATCH_MARGIN,
          cells.j0 * HATCH_CELL - HATCH_MARGIN,
        ];
        const [right, bottom] = [
          (cells.i1 + 1) * HATCH_CELL + HATCH_MARGIN,
          (cells.j1 + 1) * HATCH_CELL + HATCH_MARGIN,
        ];
        const within = (xs: number[], ys: number[]) =>
          Math.max(...xs) >= left &&
          Math.min(...xs) <= right &&
          Math.max(...ys) >= top &&
          Math.min(...ys) <= bottom;
        const near = walls.filter((w) => within([w.x1, w.x2], [w.y1, w.y2]));
        const nearFloors = floors.filter((f) =>
          within(
            f.points.filter((_, k) => k % 2 === 0),
            f.points.filter((_, k) => k % 2 === 1),
          ),
        );
        parts.push(...hatchingInCells(near, nearFloors, cells, colorOf));
      }
    }

    expect(whole.length).toBeGreaterThan(200);
    expect(whole.some((k) => k.startsWith(`${0xaa0000}:`))).toBe(true);
    expect(keyed(parts)).toEqual(whole);
    // And a picture's hatching is the cells around its area.
    expect(keyed(hatching(walls, floors, AREA, colorOf))).toEqual(
      keyed(hatchingInCells(walls, floors, cellsAround(AREA), colorOf)),
    );
  });
});

/** The cells {@link hatching} looks at for a picture of {@code area}: those within the band's reach of it. */
function cellsAround(area: { x: number; y: number; width: number; height: number }) {
  const margin = BAND_SQUARES * GRID_SIZE * 1.3 + HATCH_CELL;
  return {
    i0: Math.floor((area.x - margin) / HATCH_CELL),
    i1: Math.ceil((area.x + area.width + margin) / HATCH_CELL),
    j0: Math.floor((area.y - margin) / HATCH_CELL),
    j1: Math.ceil((area.y + area.height + margin) / HATCH_CELL),
  };
}
