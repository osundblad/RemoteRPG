import { describe, expect, it } from 'vitest';
import {
  addOpening,
  addWall,
  bounds,
  BuildingDesign,
  designText,
  emptyDesign,
  eraseAt,
  fillFloor,
  floorAt,
  HALVES,
  innerWalls,
  insideCorners,
  outline,
  parseDesign,
  rectangle,
  rooms,
  setSquare,
  straightLine,
} from './building-design';

/** A building of the squares listed, as [column, row]. */
function squares(...list: [number, number][]): BuildingDesign {
  return list.reduce((d, [c, r]) => setSquare(d, c, r, true), emptyDesign());
}

/** An L: three squares across the top (columns 2 to 4 of row 2), and two more down from the first. */
const L = () => squares([2, 2], [3, 2], [4, 2], [2, 3], [2, 4]);

describe('the building design', () => {
  describe('its footprint', () => {
    it('is painted and taken out square by square, each square four half squares', () => {
      let design = squares([1, 1], [2, 1]);
      expect(bounds(design)).toEqual({ left: 2, top: 2, right: 6, bottom: 4 });
      expect(floorAt(design, 2, 2)).toBe('a');
      design = setSquare(design, 1, 1, false);
      expect(bounds(design)).toEqual({ left: 4, top: 2, right: 6, bottom: 4 });
      expect(setSquare(emptyDesign(), 16, 0, true)).toEqual(emptyDesign());
      expect(bounds(emptyDesign())).toBeNull();
    });

    it('keeps the floor of a square painted again', () => {
      const design = fillFloor(squares([1, 1]), 2, 2, 'c');
      expect(floorAt(setSquare(design, 1, 1, true, 'a'), 2, 2)).toBe('c');
    });
  });

  describe('its outer walls', () => {
    it('run round the footprint, a stretch per side, each with the way in', () => {
      const runs = outline(squares([1, 1], [2, 1]));
      expect(runs).toEqual(
        expect.arrayContaining([
          { line: { x1: 2, y1: 2, x2: 6, y2: 2 }, inward: { x: 0, y: 1 } },
          { line: { x1: 2, y1: 4, x2: 6, y2: 4 }, inward: { x: 0, y: -1 } },
          { line: { x1: 2, y1: 2, x2: 2, y2: 4 }, inward: { x: 1, y: 0 } },
          { line: { x1: 6, y1: 2, x2: 6, y2: 4 }, inward: { x: -1, y: 0 } },
        ]),
      );
      expect(runs).toHaveLength(4);
    });

    it('turn round an L in six stretches, the inside corner known as such', () => {
      const design = L();
      const runs = outline(design);
      expect(runs).toHaveLength(6);
      const corners = runs.flatMap((r) => insideCorners(design, r));
      // Six stretches meet at six corners, each seen from both stretches; one of the six is inside the L.
      expect(corners.filter(Boolean)).toHaveLength(2);
    });

    it('also run round a courtyard', () => {
      let design = emptyDesign();
      for (let c = 2; c < 5; c++) {
        for (let r = 2; r < 5; r++) {
          design = setSquare(design, c, r, !(c === 3 && r === 3));
        }
      }
      expect(outline(design)).toHaveLength(8);
      expect(rooms(design)).toHaveLength(1);
    });
  });

  describe('its inner walls', () => {
    it('are kept only inside the building, merged into straight lines', () => {
      let design = squares([1, 1], [2, 1], [3, 1]);
      // Down the middle of the middle square, reaching out past the building above and below.
      design = addWall(design, { x1: 5, y1: 0, x2: 5, y2: 6 });
      expect(innerWalls(design)).toEqual([{ x1: 5, y1: 2, x2: 5, y2: 4 }]);
      design = addWall(design, { x1: 2, y1: 3, x2: 4, y2: 3 });
      design = addWall(design, { x1: 3, y1: 3, x2: 6, y2: 3 });
      expect(innerWalls(design)).toEqual([
        { x1: 2, y1: 3, x2: 6, y2: 3 },
        { x1: 5, y1: 2, x2: 5, y2: 4 },
      ]);
      // Along the outline is no inner wall.
      expect(innerWalls(addWall(squares([1, 1]), { x1: 2, y1: 2, x2: 4, y2: 2 }))).toEqual([]);
    });

    it('go when the squares on either side are taken out', () => {
      const design = addWall(squares([1, 1], [2, 1]), { x1: 4, y1: 2, x2: 4, y2: 4 });
      expect(innerWalls(setSquare(design, 2, 1, false))).toEqual([]);
    });

    it('divide the building into rooms, each with a floor of its own', () => {
      let design = addWall(squares([1, 1], [2, 1]), { x1: 4, y1: 2, x2: 4, y2: 4 });
      expect(rooms(design)).toHaveLength(2);
      design = fillFloor(design, 2, 2, 'c');
      expect(floorAt(design, 3, 3)).toBe('c');
      expect(floorAt(design, 4, 2)).toBe('a');
      expect(fillFloor(design, 0, 0, 'd')).toBe(design);
    });

    it('come out of a press as a line across or down, whichever way it went further', () => {
      expect(straightLine({ x: 1, y: 1 }, { x: 5, y: 2 })).toEqual({ x1: 1, y1: 1, x2: 5, y2: 1 });
      expect(straightLine({ x: 1, y: 6 }, { x: 2, y: 1 })).toEqual({ x1: 1, y1: 1, x2: 1, y2: 6 });
      expect(straightLine({ x: 1, y: 1 }, { x: 1, y: 1 })).toBeNull();
    });
  });

  describe('its doors, windows and openings', () => {
    it('go only along walls, outer or inner', () => {
      let design = squares([1, 1], [2, 1]);
      design = addOpening(design, { x1: 2, y1: 4, x2: 4, y2: 4 }, 'DOOR')!;
      expect(design.openings).toEqual([{ x1: 2, y1: 4, x2: 4, y2: 4, kind: 'DOOR' }]);
      // Across the middle of the building, where no wall runs, or off its corner: refused.
      expect(addOpening(design, { x1: 2, y1: 3, x2: 4, y2: 3 }, 'WINDOW')).toBeNull();
      expect(addOpening(design, { x1: 5, y1: 4, x2: 8, y2: 4 }, 'WINDOW')).toBeNull();
      design = addWall(design, { x1: 4, y1: 2, x2: 4, y2: 4 });
      expect(addOpening(design, { x1: 4, y1: 2, x2: 4, y2: 3 }, 'OPENING')?.openings).toHaveLength(
        2,
      );
    });

    it('take the place of any they overlap', () => {
      let design = addOpening(squares([1, 1], [2, 1]), { x1: 2, y1: 2, x2: 4, y2: 2 }, 'WINDOW')!;
      design = addOpening(design, { x1: 3, y1: 2, x2: 5, y2: 2 }, 'DOOR')!;
      expect(design.openings).toEqual([{ x1: 3, y1: 2, x2: 5, y2: 2, kind: 'DOOR' }]);
    });

    it('go with the wall they are in', () => {
      let design = addWall(squares([1, 1], [2, 1]), { x1: 4, y1: 2, x2: 4, y2: 4 });
      design = addOpening(design, { x1: 4, y1: 2, x2: 4, y2: 3 }, 'DOOR')!;
      expect(eraseAt(eraseAt(design, 4, 2.5, false), 4, 3.5, false).openings).toEqual([]);
    });
  });

  describe('erasing', () => {
    it('takes the door or window pressed first, then the inner wall, whole or a piece of it', () => {
      let design = squares([1, 1], [2, 1], [3, 1]);
      design = addWall(design, { x1: 2, y1: 3, x2: 8, y2: 3 });
      design = addWall(design, { x1: 4, y1: 2, x2: 4, y2: 4 });
      design = addOpening(design, { x1: 6, y1: 2, x2: 7, y2: 2 }, 'WINDOW')!;

      expect(eraseAt(design, 6.5, 2.1, false).openings).toEqual([]);
      expect(eraseAt(design, 0, 0, false)).toBe(design);
      // A piece: from the left end to where the wall down crosses it.
      expect(innerWalls(eraseAt(design, 3, 3, true))).toEqual([
        { x1: 4, y1: 3, x2: 8, y2: 3 },
        { x1: 4, y1: 2, x2: 4, y2: 4 },
      ]);
      expect(innerWalls(eraseAt(design, 6, 3, false))).toEqual([{ x1: 4, y1: 2, x2: 4, y2: 4 }]);
    });
  });

  it('starts as a rectangle in the middle of the workspace, with its doors and windows', () => {
    const design = rectangle(4, 3, [{ x1: 2, y1: 6, x2: 4, y2: 6, kind: 'DOOR' }]);
    expect(bounds(design)).toEqual({ left: 12, top: 12, right: 20, bottom: 18 });
    expect(design.openings).toEqual([{ x1: 14, y1: 18, x2: 16, y2: 18, kind: 'DOOR' }]);
  });

  describe('as kept in the setting', () => {
    it('comes back as it was', () => {
      const design = addOpening(L(), { x1: 4, y1: 4, x2: 6, y2: 4 }, 'DOOR')!;
      expect(parseDesign(designText(design))).toEqual(design);
    });

    it('is no design when broken, empty or not there, and leaves out what it cannot use', () => {
      expect(parseDesign('')).toBeNull();
      expect(parseDesign(undefined)).toBeNull();
      expect(parseDesign('{oops')).toBeNull();
      expect(parseDesign(JSON.stringify(emptyDesign()))).toBeNull();
      expect(
        parseDesign(JSON.stringify({ ...L(), cells: 'x'.repeat(HALVES * HALVES) })),
      ).toBeNull();
      expect(parseDesign(JSON.stringify({ ...L(), v: 2 }))).toBeNull();
      const odd = {
        ...L(),
        walls: [{ x1: 1, y1: 1, x2: 3, y2: 3 }, 'wall', { x1: -1, y1: 0, x2: 1, y2: 0 }],
        openings: [{ x1: 4, y1: 4, x2: 6, y2: 4, kind: 'PORTAL' }],
      };
      expect(parseDesign(JSON.stringify(odd))).toEqual(L());
    });
  });
});
