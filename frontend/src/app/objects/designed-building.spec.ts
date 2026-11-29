import { describe, expect, it } from 'vitest';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import {
  addHearth,
  addOpening,
  addWall,
  BuildingDesign,
  designText,
  emptyDesign,
  fillFloor,
  hearthFires,
  setSquare,
} from './building-design';
import { BUILDINGS, designFromGenerated, designOf, WALLS } from './buildings';
import {
  chimneyPlaces,
  designMapWalls,
  designSize,
  DesignLook,
  drawDesignedInside,
} from './designed-building';
import { ObjectWall, PX_PER_SQUARE, rgba, Settings } from './object-generator';

/**
 * An L-shaped house: a wing of 4 by 2 squares across the top (columns 2 to 5, rows 2 and 3) and one of 2 by 2 down
 * from its left end (rows 4 and 5); a wall between the wings, with a door in it; the front door at the bottom of the
 * down wing; a window and a secret door in the top wall.
 */
function lHouse(): BuildingDesign {
  let design = emptyDesign();
  for (const [c, r] of [
    [2, 2],
    [3, 2],
    [4, 2],
    [5, 2],
    [2, 3],
    [3, 3],
    [4, 3],
    [5, 3],
    [2, 4],
    [3, 4],
    [2, 5],
    [3, 5],
  ]) {
    design = setSquare(design, c, r, true);
  }
  design = addWall(design, { x1: 4, y1: 8, x2: 8, y2: 8 });
  design = addOpening(design, { x1: 5, y1: 8, x2: 7, y2: 8 }, 'DOOR')!;
  design = addOpening(design, { x1: 5, y1: 12, x2: 7, y2: 12 }, 'DOOR')!;
  design = addOpening(design, { x1: 9, y1: 4, x2: 10, y2: 4 }, 'WINDOW')!;
  design = addOpening(design, { x1: 6, y1: 4, x2: 8, y2: 4 }, 'SECRET_DOOR')!;
  return fillFloor(design, 4, 10, 'c');
}

const look = (extra: Partial<DesignLook> = {}): DesignLook => ({
  walls: WALLS['stone'],
  condition: 'kept',
  seed: 7,
  ...extra,
});

/** The L-shaped house with a hearth in the top right corner of its top wing: half squares 10 to 12, 4 to 6. */
const withHearth = () => addHearth(lHouse(), { x: 10, y: 4 })!;

const length = (w: ObjectWall) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);

describe('a designed building', () => {
  it('is as large as the box round its footprint', () => {
    expect(designSize(lHouse())).toEqual({ width: 4, height: 4 });
  });

  describe('seen from inside', () => {
    it('is drawn within its picture, the same for the same seed, in every condition', () => {
      for (const condition of ['kept', 'weathered', 'ruined']) {
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
          const draw = () => {
            const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
            drawDesignedInside(recording.ctx, lHouse(), look({ condition, seed }));
            return recording.calls;
          };
          const calls = draw();
          expect(calls.length).toBeGreaterThan(0);
          expect(draw()).toEqual(calls);
          // The path's points, and the corners of the rectangles (the walls are drawn as rectangles).
          const rects = calls
            .filter((c) => c.name === 'rect')
            .flatMap(({ args }) => {
              const [x, y, w, h] = args as number[];
              return [
                { x, y },
                { x: x + w, y: y + h },
              ];
            });
          const off = [...pathPoints(calls), ...rects].filter(
            (p) =>
              p.x < -1 || p.y < -1 || p.x > 4 * PX_PER_SQUARE + 1 || p.y > 4 * PX_PER_SQUARE + 1,
          );
          expect(off, `${condition} ${seed}`).toEqual([]);
        }
      }
    });

    it("keeps the wear on the building's floor, though a room's box reaches outside it", () => {
      // The cracks are drawn clipped to the building's squares, whatever shape its rooms have.
      const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
      drawDesignedInside(recording.ctx, lHouse(), look({ condition: 'weathered' }));
      const names = recording.calls.map((c) => c.name);
      const crack = recording.calls.findIndex(
        (c) => c.name === 'set strokeStyle' && c.args[0] === rgba('#1a1612', 0.6),
      );
      expect(crack).toBeGreaterThan(0);
      const clip = names.lastIndexOf('clip', crack);
      expect(clip).toBeGreaterThan(0);
      expect(names.slice(clip, crack)).not.toContain('restore');
    });

    it('draws a hearth with a fire in its fireplace, cold in a ruin, within the picture', () => {
      const glows = (design: BuildingDesign, condition: string) => {
        const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
        drawDesignedInside(recording.ctx, design, look({ condition }));
        const off = pathPoints(recording.calls).filter(
          (p) => p.x < -1 || p.y < -1 || p.x > 4 * PX_PER_SQUARE + 1 || p.y > 4 * PX_PER_SQUARE + 1,
        );
        expect(off).toEqual([]);
        return recording.calls.filter((c) => c.name === 'createRadialGradient').length;
      };
      expect(glows(withHearth(), 'kept')).toBe(glows(lHouse(), 'kept') + 1);
      expect(glows(withHearth(), 'ruined')).toBe(glows(lHouse(), 'ruined'));
    });

    it('draws its doors closed, and none in a ruin', () => {
      const doors = (condition: string) => {
        const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
        drawDesignedInside(recording.ctx, lHouse(), look({ condition }));
        return recording.calls.filter((c) => c.name === 'set fillStyle' && c.args[0] === '#6b4a2b')
          .length;
      };
      expect(doors('kept')).toBe(2);
      expect(doors('ruined')).toBe(0);
    });
  });

  describe('as map walls', () => {
    it('runs round the middle of the outer walls, closed all round, and along the inner wall', () => {
      const walls = designMapWalls(lHouse(), look());
      const half = WALLS['stone'].thickness / 2;
      // The outline of the L, in squares from the picture's centre: x from -2 to 2, y from -2 to 2.
      for (const w of walls) {
        for (const [x, y] of [
          [w.x1, w.y1],
          [w.x2, w.y2],
        ]) {
          expect(Math.abs(x)).toBeLessThanOrEqual(2 - half + 1e-9);
          expect(Math.abs(y)).toBeLessThanOrEqual(2 - half + 1e-9);
        }
      }
      // Round the L's middle lines (corners moved in by half the thickness), less nothing: it is closed.
      const outer = 2 * (4 - 2 * half) + 2 * (4 - 2 * half);
      const inner = 2 - 2 * half;
      const total = walls.reduce((sum, w) => sum + length(w), 0);
      expect(total).toBeCloseTo(outer + inner, 3);
    });

    it('runs round a hearth too, but along the outer walls it stands against, and not seen from outside', () => {
      const walls = designMapWalls(withHearth(), look());
      const added = walls.filter(
        (w) =>
          !designMapWalls(lHouse(), look()).some((o) => JSON.stringify(o) === JSON.stringify(w)),
      );
      // In squares from the picture's centre (half square 8, 8): its bottom and its left side.
      expect(added).toEqual([
        { x1: 1, y1: -1, x2: 2, y2: -1, kind: 'WALL', open: false },
        { x1: 1, y1: -2, x2: 1, y2: -1, kind: 'WALL', open: false },
      ]);
      expect(designMapWalls(withHearth(), look(), true)).toEqual(
        designMapWalls(lHouse(), look(), true),
      );
    });

    it('has its doors closed, its window open and its secret door hidden; a ruin loses its doors', () => {
      const kinds = (condition: string) =>
        designMapWalls(lHouse(), look({ condition }))
          .filter((w) => w.kind !== 'WALL')
          .map((w) => [w.kind, w.open]);
      expect(kinds('kept')).toEqual(
        expect.arrayContaining([
          ['DOOR', false],
          ['DOOR', false],
          ['WINDOW', true],
          ['SECRET_DOOR', false],
        ]),
      );
      expect(kinds('kept')).toHaveLength(4);
      expect(kinds('ruined').filter(([k]) => k === 'DOOR')).toEqual([]);
    });
  });

  describe('in the Buildings generator', () => {
    const settings = (design: BuildingDesign): Settings => ({
      ...BUILDINGS.defaults,
      walls: 'stone',
      design: designText(design),
    });

    const shownFor = (s: Settings) =>
      BUILDINGS.fields.filter((f) => !f.showIf || f.showIf(s)).map((f) => f.key);

    it('takes its size from the design, and hides the width, the depth and the number of chimneys', () => {
      const s = settings(lHouse());
      expect(BUILDINGS.spec(s)).toMatchObject({ width: 4, height: 4, blocksVision: false });
      const shown = shownFor(s);
      expect(shown).not.toContain('width');
      expect(shown).not.toContain('height');
      expect(shown).not.toContain('chimneys');
      expect(shown).toEqual(expect.arrayContaining(['walls', 'roof', 'view', 'condition', 'snow']));
    });

    it('has a chimney over each hearth, and smoke to offer only then', () => {
      expect(chimneyPlaces(withHearth())).toEqual([
        { x: 3.5 * PX_PER_SQUARE, y: 0.5 * PX_PER_SQUARE },
      ]);
      expect(shownFor({ ...settings(lHouse()), view: 'roof' })).not.toContain('smoke');
      expect(shownFor({ ...settings(withHearth()), view: 'roof' })).toContain('smoke');
      // The roof's own picture is left out in tests (no offscreen canvas): what is drawn is the chimneys.
      const stacks = (design: BuildingDesign) => {
        const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
        BUILDINGS.drawOverhead!(recording.ctx, { ...settings(design), view: 'layered' }, 5);
        return recording.calls.filter((c) => c.name === 'rect').map((c) => c.args.slice(0, 2));
      };
      expect(stacks(lHouse())).toEqual([]);
      const s = PX_PER_SQUARE * 0.4;
      expect(stacks(withHearth())[0]).toEqual([
        3.5 * PX_PER_SQUARE - s / 2,
        0.5 * PX_PER_SQUARE - s / 2,
      ]);
    });

    it('brings all its walls seen from inside, and only its outer walls, closed, seen from outside, its walls not drawn', () => {
      const inside = { ...settings(lHouse()), view: 'inside' };
      const layered = { ...settings(lHouse()), view: 'layered' };
      const outside = { ...settings(lHouse()), view: 'roof' };
      const drawn = designMapWalls(lHouse(), look()).map((w) => ({
        ...w,
        color: w.kind === 'WALL' ? '#00000000' : '#000000',
        thickness: 'THIN',
        cap: 'SQUARE',
      }));
      expect(BUILDINGS.walls!(inside, 7)).toEqual(drawn);
      expect(BUILDINGS.walls!(layered, 7)).toEqual(drawn);
      const outer = BUILDINGS.walls!(outside, 7);
      expect(outer.every((w) => w.kind === 'WALL')).toBe(true);
      expect(
        outer.every((w) => w.color === '#00000000' && w.thickness === 'THIN' && w.cap === 'SQUARE'),
      ).toBe(true);
      const half = WALLS['stone'].thickness / 2;
      const total = outer.reduce((sum, w) => sum + length(w), 0);
      expect(total).toBeCloseTo(4 * (4 - 2 * half), 3);
    });

    it('has its roof over the tokens when layered, and draws every view within its picture', () => {
      expect(BUILDINGS.spec({ ...settings(lHouse()), view: 'layered' }).overhead).toBe(true);
      expect(BUILDINGS.spec({ ...settings(lHouse()), view: 'roof' }).overhead).toBe(false);
      for (const view of ['roof', 'inside', 'layered']) {
        for (const condition of ['kept', 'ruined']) {
          const s = {
            ...settings(lHouse()),
            view,
            condition,
            smoke: true,
            snow: true,
            chimneys: 2,
          };
          for (const draw of [BUILDINGS.draw, BUILDINGS.drawOverhead!]) {
            const recording = recordingContext(4 * PX_PER_SQUARE, 4 * PX_PER_SQUARE);
            draw(recording.ctx, s, 5);
            const off = pathPoints(recording.calls).filter(
              (p) =>
                p.x < -1 || p.y < -1 || p.x > 4 * PX_PER_SQUARE + 1 || p.y > 4 * PX_PER_SQUARE + 1,
            );
            expect(off, `${view} ${condition}`).toEqual([]);
          }
        }
      }
    });

    it('is generated as before when the design is broken or empty', () => {
      expect(designOf({ ...BUILDINGS.defaults, design: '{' })).toBeNull();
      expect(BUILDINGS.spec({ ...BUILDINGS.defaults, design: '' })).toMatchObject({
        width: 4,
        height: 3,
      });
    });

    it('starts from the generated house: its rectangle, door and windows', () => {
      const generated: Settings = { ...BUILDINGS.defaults, view: 'inside', width: 4, height: 3 };
      const design = designFromGenerated(generated, 5);
      expect(designSize(design)).toEqual({ width: 4, height: 3 });
      const kinds = design.openings.map((o) => o.kind);
      expect(kinds.filter((k) => k === 'DOOR')).toHaveLength(1);
      expect(kinds.filter((k) => k === 'WINDOW').length).toBe(
        BUILDINGS.walls!(generated, 5).filter((w) => w.kind === 'WINDOW').length,
      );
      // A house standing on end keeps its door on a long side.
      const tall = designFromGenerated({ ...generated, width: 3, height: 6 }, 5);
      const door = tall.openings.find((o) => o.kind === 'DOOR')!;
      expect(door.x1).toBe(door.x2);
    });

    it('starts with a hearth under each of the generated chimneys, against its wall', () => {
      const generated: Settings = { ...BUILDINGS.defaults, width: 4, height: 3 };
      for (const chimneys of [0, 1, 2, 3, 4]) {
        const design = designFromGenerated({ ...generated, chimneys }, 5);
        expect(design.hearths, `${chimneys} chimneys`).toHaveLength(chimneys);
        for (const h of design.hearths) {
          expect(hearthFires(design, h)).toHaveLength(1);
        }
      }
      // The first at the left gable end, in the middle of it.
      expect(designFromGenerated({ ...generated, chimneys: 1 }, 5).hearths).toEqual([
        { x: 12, y: 14 },
      ]);
      // A house standing on end has it at its top.
      const tall = designFromGenerated({ ...generated, width: 3, height: 6, chimneys: 1 }, 5);
      expect(tall.hearths).toEqual([{ x: 14, y: 10 }]);
    });
  });
});
