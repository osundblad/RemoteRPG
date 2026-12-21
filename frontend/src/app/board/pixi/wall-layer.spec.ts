import { Container, type GraphicsPath, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, renderState, wall } from '../../../testing/pixi-board';
import { WallLayer } from './wall-layer';

function layer(isGm = true) {
  const { board } = fakeBoard({ isGm });
  return { walls: new WallLayer(board.viewer), viewer: board.viewer };
}

/** A wall across the top of the board, 140 pixels long. */
const plain = wall({ id: 'w1' });

describe('WallLayer', () => {
  it('tells where its doors and windows are drawn, none before it has walls', () => {
    const { walls } = layer();
    expect(walls.openings()).toEqual([]);
    walls.sync(
      renderState({
        walls: [plain, wall({ id: 'd1', y1: 70, y2: 70, kind: 'DOOR' })],
        doorThickness: 12,
      }),
    );
    // As drawn: trimmed 6 at each end, where no wall with flat ends meets it.
    expect(walls.openings()).toEqual([[6, 76, 134, 76, 134, 64, 6, 64]]);
  });

  it('sketches the walls in pencil for a picture, a sheet per color, just under the walls as drawn', () => {
    const { walls } = layer();
    const world = new Container();
    const under = new Container();
    world.addChild(under, walls.layer);
    expect(walls.sketch({ x: 0, y: 0, width: 400, height: 300 }, 2)).toBeNull();
    walls.sync(renderState({ walls: [] }));
    expect(walls.sketch({ x: 0, y: 0, width: 400, height: 300 }, 2)).toBeNull();

    walls.sync(
      renderState({
        walls: [
          wall({ id: 'w1', color: '#333333' }),
          wall({ id: 'w2', y1: 70, y2: 70, color: '#aa0000' }),
          wall({ id: 'w3', x1: 10_000, x2: 10_140, color: '#00aa00' }),
        ],
      }),
    );
    const sketch = walls.sketch({ x: 0, y: 0, width: 400, height: 300 }, 2)!;

    expect(world.children).toEqual([under, sketch, walls.layer]);
    // Two colors near the area; the far wall's is left out.
    expect(sketch.children).toHaveLength(2);
    for (const sheet of sketch.children as Sprite[]) {
      expect([sheet.texture.width, sheet.texture.height]).toEqual([800, 600]);
      expect(sheet.scale.x).toBe(0.5);
    }
    sketch.destroy({ children: true, texture: true, textureSource: true });
  });

  it('draws the walls only when they, the door thickness or who looks changed', () => {
    const { walls, viewer } = layer();
    const state = renderState({ walls: [plain] });

    expect(walls.sync(state)).toBe(true);
    expect(walls.sync({ ...state })).toBe(false); // the same walls
    expect(walls.sync({ ...state, doorThickness: 24 })).toBe(true);
    viewer.isGm = false;
    expect(walls.sync({ ...state, doorThickness: 24 })).toBe(true);
    expect(walls.sync({ ...state, doorThickness: 24, walls: [...state.walls] })).toBe(true);
  });

  it('draws a wall as a line along it, and nothing without walls', () => {
    const { walls } = layer();

    walls.sync(renderState({ walls: [] }));
    expect(walls.layer.bounds.width).toBe(0);

    walls.sync(renderState({ walls: [plain] }));
    const bounds = walls.layer.bounds;
    expect(bounds.width).toBeGreaterThanOrEqual(140);
    expect(bounds.height).toBeLessThan(10); // a line 5 pixels wide
  });

  it('draws a see-through wall as see-through, and one not drawn at all not at all, a door still drawn', () => {
    const { walls } = layer();
    const strokes = () =>
      walls.layer.context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => (i.data as { style: { alpha: number } }).style.alpha);

    walls.sync(renderState({ walls: [wall({ id: 'w', color: '#00000080' })] }));
    expect(strokes()).toHaveLength(1);
    expect(strokes()[0]).toBeCloseTo(128 / 255);

    walls.sync(renderState({ walls: [wall({ id: 'w', color: '#00000000' })] }));
    expect(strokes()).toEqual([]);
    expect(walls.layer.bounds.width).toBe(0);

    // A building's door, black over its picture, is drawn whatever its walls.
    const door = wall({ id: 'd', kind: 'DOOR', color: '#000000', x1: 140, x2: 210 });
    walls.sync(renderState({ walls: [wall({ id: 'w', color: '#00000000' }), door] }));
    expect(walls.layer.bounds.width).toBeGreaterThan(0);
  });

  it('draws a wall as thick as it is, centered on its line: thin 5, medium and thick as the campaign sets them', () => {
    const { walls } = layer();
    const height = (thickness: 'THIN' | 'MEDIUM' | 'THICK', state = {}) => {
      walls.sync(
        renderState({ walls: [wall({ id: 'w', y1: 100, y2: 100, thickness })], ...state }),
      );
      const bounds = walls.layer.bounds;
      // Centered on the line at y = 100.
      expect(bounds.y + bounds.height / 2).toBeCloseTo(100, 0);
      return bounds.height;
    };

    expect(height('THIN')).toBeCloseTo(5, 0);
    expect(height('MEDIUM')).toBeCloseTo(18, 0);
    expect(height('THICK')).toBeCloseTo(30, 0);
    // The campaign's widths changed: drawn again, as wide.
    expect(height('MEDIUM', { mediumWallThickness: 24 })).toBeCloseTo(24, 0);
    expect(height('THICK', { thickWallThickness: 44 })).toBeCloseTo(44, 0);
  });

  describe('the ends of walls', () => {
    /** The layer drawn from these walls. */
    function drawn(walls: ReturnType<typeof wall>[]) {
      const made = layer().walls;
      made.sync(renderState({ walls, doorThickness: 12 }));
      return made;
    }
    /** What the layer asks Pixi to stroke: each line's points, whether it closes, and its ends, joins and width. */
    function strokes(layered: WallLayer) {
      return layered.layer.context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => {
          const data = i.data as {
            style: { cap?: string; join?: string; width?: number };
            path: GraphicsPath;
          };
          const path = data.path.instructions;
          return {
            points: path
              .filter((p) => p.action === 'moveTo' || p.action === 'lineTo')
              .flatMap((p) => p.data as number[]),
            closed: path.some((p) => p.action === 'closePath'),
            cap: data.style.cap,
            join: data.style.join,
            width: data.style.width,
          };
        });
    }
    /** The polygons the layer fills (a door's rectangle), each as its corners. */
    function filled(layered: WallLayer): number[][] {
      return layered.layer.context.instructions
        .filter((i) => i.action === 'fill')
        .flatMap((i) => (i.data as { path: GraphicsPath }).path.instructions)
        .filter((p) => p.action === 'poly')
        .map((p) => (p.data as unknown[])[0] as number[]);
    }
    /** A thick wall (30 wide) from (100, 100) to (240, 100), ending as asked. */
    const thick = (cap?: 'BUTT' | 'ROUND' | 'SQUARE') =>
      wall({ id: 'w', x1: 100, y1: 100, x2: 240, y2: 100, thickness: 'THICK', cap });

    it('ends a wall flat at its end (butt), round, or flat half its width past it (square); round when not said', () => {
      const line = { points: [100, 100, 240, 100], closed: false, width: 30 };
      expect(strokes(drawn([thick('BUTT')]))).toEqual([{ ...line, cap: 'butt', join: 'miter' }]);
      expect(strokes(drawn([thick('ROUND')]))).toEqual([{ ...line, cap: 'round', join: 'round' }]);
      expect(strokes(drawn([thick('SQUARE')]))).toEqual([
        { ...line, cap: 'square', join: 'miter' },
      ]);
      expect(strokes(drawn([thick()]))).toEqual([{ ...line, cap: 'round', join: 'round' }]);
    });

    it('draws walls alike meeting end to end as one line: a room of flat-ended walls closes with sharp corners', () => {
      const room = [
        [100, 100, 240, 100],
        [240, 100, 240, 240],
        [240, 240, 100, 240],
        [100, 240, 100, 100],
      ].map(([x1, y1, x2, y2], i) =>
        wall({ id: `r${i}`, x1, y1, x2, y2, thickness: 'THICK', cap: 'BUTT' }),
      );
      expect(strokes(drawn(room))).toEqual([
        {
          points: [100, 100, 240, 100, 240, 240, 100, 240],
          closed: true,
          cap: 'butt',
          join: 'miter',
          width: 30,
        },
      ]);
      // A wall of other ends is not joined to them: it ends as it does, and the rest is a run with two ends.
      const mixed = [{ ...room[0], cap: 'ROUND' as const }, ...room.slice(1)];
      expect(strokes(drawn(mixed))).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ points: [100, 100, 240, 100], cap: 'round' }),
          expect.objectContaining({
            points: [240, 100, 240, 240, 100, 240, 100, 100],
            closed: false,
            cap: 'butt',
          }),
        ]),
      );
    });

    it('keeps a door apart from the walls, and cuts the wall it is in flat where it ends, whatever its ends', () => {
      // A door from (0, 100) to (140, 100), and a thick wall on from its right end, in line with it.
      const door = wall({ id: 'd', x1: 0, y1: 100, x2: 140, y2: 100, kind: 'DOOR' });
      const onwards = (cap: 'BUTT' | 'ROUND' | 'SQUARE') =>
        wall({ id: 'w', x1: 140, y1: 100, x2: 280, y2: 100, cap, thickness: 'THICK' });
      for (const cap of ['BUTT', 'ROUND', 'SQUARE'] as const) {
        const layered = drawn([door, onwards(cap)]);
        // The door trimmed 6 at each end, whatever the wall.
        const xs = filled(layered)[0].filter((_, k) => k % 2 === 0);
        expect([Math.min(...xs), Math.max(...xs)]).toEqual([6, 134]);
        // The wall cut flat at the door, at (140, 100): it starts there, with no end reaching past it.
        const [stroke] = strokes(layered);
        expect(stroke.cap).toBe('butt');
        expect(Math.min(...stroke.points.filter((_, k) => k % 2 === 0))).toBe(140);
      }
    });

    it("keeps a wall's own end where it meets a door's end at a corner", () => {
      // The door along y = 100 up to (140, 100), and a thick square-ended wall down from there: a corner.
      const door = wall({ id: 'd', x1: 0, y1: 100, x2: 140, y2: 100, kind: 'DOOR' });
      const down = wall({
        id: 'w',
        x1: 140,
        y1: 100,
        x2: 140,
        y2: 300,
        cap: 'SQUARE',
        thickness: 'THICK',
      });
      // The wall, 30 wide (the door's outline is 2).
      expect(strokes(drawn([door, down])).filter((s) => s.width === 30)).toEqual([
        expect.objectContaining({ points: [140, 100, 140, 300], cap: 'square' }),
      ]);
    });
  });

  it('draws a window the whole length of its opening, touching the walls cut flat on either side', () => {
    const { walls } = layer();
    walls.sync(
      renderState({
        walls: [
          wall({ id: 'w1', x1: 0, y1: 100, x2: 70, y2: 100, thickness: 'THICK' }),
          wall({ id: 'win', x1: 70, y1: 100, x2: 140, y2: 100, kind: 'WINDOW', doorOpen: true }),
          wall({ id: 'w2', x1: 140, y1: 100, x2: 210, y2: 100, thickness: 'THICK' }),
        ],
        doorThickness: 12,
      }),
    );
    const polygons = walls.layer.context.instructions
      .filter((i) => i.action === 'fill')
      .flatMap((i) => (i.data as { path: GraphicsPath }).path.instructions)
      .filter((p) => p.action === 'poly')
      .map((p) => (p.data as unknown[])[0] as number[]);
    const xs = polygons[0].filter((_, k) => k % 2 === 0);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([70, 140]);
  });

  it('glows along the walls, doors and windows selected, a little wider than each is drawn', () => {
    const { walls } = layer();
    const widths = () =>
      walls.highlight.context.instructions
        .filter((i) => i.action === 'stroke')
        .map((i) => (i.data as { style: { width: number } }).style.width);
    walls.sync(
      renderState({
        walls: [
          wall({ id: 'thick', y1: 100, y2: 100, thickness: 'THICK' }),
          wall({ id: 'door', y1: 200, y2: 200, kind: 'DOOR' }),
          wall({ id: 'other', y1: 300, y2: 300 }),
        ],
        doorThickness: 12,
      }),
    );
    expect(widths()).toEqual([]);

    walls.setSelected(['thick', 'door', 'gone']);
    expect(widths()).toEqual([30 + 12, 12 + 12]);

    // Drawn again with the walls; none once none are selected.
    walls.sync(
      renderState({
        walls: [wall({ id: 'door', y1: 200, y2: 200, kind: 'DOOR' })],
        doorThickness: 12,
      }),
    );
    expect(widths()).toEqual([12 + 12]);
    walls.setSelected([]);
    expect(widths()).toEqual([]);
  });

  it('draws a hidden secret door as thick as the wall it hides in', () => {
    const { walls } = layer();
    walls.sync(
      renderState({
        walls: [wall({ id: 's', y1: 100, y2: 100, kind: 'SECRET_DOOR', thickness: 'THICK' })],
      }),
    );
    expect(walls.layer.bounds.height).toBeCloseTo(30, 0);
  });

  it('draws a door as a rectangle as thick as the GM chose', () => {
    const { walls } = layer();

    walls.sync(renderState({ walls: [wall({ id: 'd1', kind: 'DOOR' })], doorThickness: 30 }));

    expect(walls.layer.bounds.height).toBeGreaterThanOrEqual(30);
  });

  it('draws every kind of wall, open and closed, without failing', () => {
    const { walls } = layer(false);
    const kinds = ['WALL', 'DOOR', 'SECRET_DOOR', 'WINDOW'] as const;
    const all = kinds.flatMap((kind, i) => [
      wall({ id: `${kind}-shut`, kind, y1: i * 70, y2: i * 70 }),
      wall({
        id: `${kind}-open`,
        kind,
        doorOpen: true,
        revealed: true,
        color: '#3366ff',
        y1: i * 70 + 35,
        y2: i * 70 + 35,
      }),
    ]);

    expect(walls.sync(renderState({ walls: all }))).toBe(true);
    expect(walls.layer.bounds.height).toBeGreaterThan(200);
  });

  it('takes no presses: it only draws', () => {
    expect(layer().walls.layer.eventMode).toBe('none');
  });
});
