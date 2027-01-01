import { Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { fakeBoard, press, renderState, stroke, wall } from '../../../testing/pixi-board';
import { FederatedPointerEvent, Point } from 'pixi.js';
import type { Viewer } from './board-context';
import { SegmentTool } from './segment-tool';

/** A click at a point on the board (shown at its natural size), with keys held when asked. */
function click(
  x: number,
  y: number,
  keys: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {},
) {
  return {
    ...press(x, y),
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...keys,
    global: new Point(x, y),
  } as unknown as FederatedPointerEvent;
}

function tool(viewer: Partial<Viewer>, state = renderState()) {
  const made = fakeBoard(viewer, state);
  made.board.view.setBoard(0, 0, 1400, 1050);
  made.board.view.applyView(400, 300, 1);
  const preview = new Graphics();
  return { ...made, preview, segments: new SegmentTool(made.board, preview) };
}

describe('SegmentTool', () => {
  it('chains walls click after click, each from the last point, on the half-square grid', () => {
    const { segments } = tool({ tool: 'wall' });
    const commit = vi.fn();

    segments.place(click(2, 3), 35, true, commit);
    expect(segments.chaining).toBe(true);
    segments.place(click(139, 4), 35, true, commit);
    segments.place(click(141, 68), 35, true, commit);

    expect(commit.mock.calls).toEqual([
      [
        { x: 0, y: 0 },
        { x: 140, y: 0 },
      ],
      [
        { x: 140, y: 0 },
        { x: 140, y: 70 },
      ],
    ]);
  });

  it('makes a door of two clicks and then stops, ignoring a click too close to the first', () => {
    const { segments } = tool({ tool: 'door' });
    const commit = vi.fn();

    segments.place(click(0, 0), 35, false, commit);
    segments.place(click(10, 0), 35, false, commit); // too short
    expect(commit).not.toHaveBeenCalled();
    expect(segments.chaining).toBe(true);
    segments.place(click(140, 0), 35, false, commit);

    expect(commit).toHaveBeenCalledWith({ x: 0, y: 0 }, { x: 140, y: 0 });
    expect(segments.chaining).toBe(false);
  });

  it('shows the segment to come from the last point to the pointer, and nothing once the chain is ended', () => {
    const { segments, preview } = tool({ tool: 'wall' });

    segments.place(click(0, 0), 35, true, vi.fn());
    segments.follow(click(280, 0));
    expect(preview.bounds.width).toBeGreaterThanOrEqual(280);

    expect(segments.end()).toBe(true);
    expect(preview.bounds.width).toBe(0);
    expect(segments.end()).toBe(false); // no chain open any more
  });

  it('places a straight line on whole pixels, or on the half-square grid while Alt is held', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(12.5, 17.25), 4, true, commit);
    segments.place(click(52, 17), 4, true, commit);
    segments.end();
    segments.place(click(12, 17, { altKey: true }), 4, true, commit);
    segments.place(click(52, 17, { altKey: true }), 4, true, commit);

    expect(commit.mock.calls).toEqual([
      [
        { x: 13, y: 17 },
        { x: 52, y: 17 },
      ],
      [
        { x: 0, y: 0 },
        { x: 35, y: 0 },
      ],
    ]);
  });

  it('keeps a free line level, upright or at 45 degrees while Shift is held', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(100, 100), 4, true, commit);
    segments.place(click(200, 108, { shiftKey: true }), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 100, y: 100 }, { x: 200, y: 100 });
  });

  it('with Ctrl, puts the point on the end of a line nearby, ringed beforehand', () => {
    const lines = renderState({ strokes: [stroke({ id: 's1', points: [300, 300, 400, 400] })] });
    const { segments, preview } = tool({ tool: 'line' }, lines);
    const commit = vi.fn();

    segments.hover(click(305, 296, { ctrlKey: true }));
    expect(preview.bounds.width).toBeGreaterThan(0); // the ring on the line's end
    segments.place(click(305, 296, { ctrlKey: true }), 4, true, commit);
    segments.place(click(500, 300), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 300, y: 300 }, { x: 500, y: 300 });
  });

  describe('beside a wall that ends off the grid', () => {
    // Its end is 10 from the grid's point (140, 70)
    const loose = (over: Partial<ReturnType<typeof wall>> = {}) =>
      renderState({ walls: [wall({ id: 'w', x1: 300, y1: 300, x2: 148, y2: 76, ...over })] });
    const end = { x: 148, y: 76 };
    /** Where a first click with the tool lands, and whether it was ringed as the pointer came there. */
    const landing = (
      of: Viewer['tool'],
      at: [number, number],
      keys: Parameters<typeof click>[2] = {},
      state = loose(),
      scale = 1,
    ) => {
      const { segments, preview, board } = tool({ tool: of }, state);
      board.view.applyView(400 / scale, 300 / scale, scale); // the board's corner in the screen's
      const e = { ...click(0, 0, keys), global: new Point(at[0] * scale, at[1] * scale) };
      const press = e as unknown as FederatedPointerEvent;
      const commit = vi.fn();
      segments.hover(press);
      const ringed = preview.bounds.width > 0;
      segments.place(press, 1, true, commit);
      segments.place(click(700 * scale, 700 * scale, {}), 1, true, commit);
      return { at: commit.mock.calls[0][0] as { x: number; y: number }, ringed };
    };

    it.each(['wall', 'door', 'secret', 'window'] as const)(
      'catches the point of a %s on the end when that is nearer than the grid, with a ring',
      (of) => {
        expect(landing(of, [147, 78])).toEqual({ at: end, ringed: true });
        expect(landing(of, [141, 69])).toEqual({ at: { x: 140, y: 70 }, ringed: false });
      },
    );

    it('catches the last point as the first, and never on the point drawn from', () => {
      const { segments } = tool({ tool: 'wall' }, loose());
      const commit = vi.fn();
      segments.place(click(0, 0), 17, true, commit);
      segments.place(click(150, 77), 17, true, commit);
      expect(commit).toHaveBeenLastCalledWith({ x: 0, y: 0 }, end);
      segments.place(click(150, 77), 0, true, commit);
      expect(commit).toHaveBeenLastCalledWith(end, { x: 140, y: 70 });
    });

    it('catches the end of a wall that bends, not its bends', () => {
      const bent = loose({ bends: [221, 212] });
      expect(landing('wall', [147, 78], {}, bent).at).toEqual(end);
      expect(landing('wall', [221, 212], {}, bent)).toEqual({
        at: { x: 210, y: 210 },
        ringed: false,
      });
    });

    it('catches nothing with Alt held, nor for a room, a circle or a line on the grid', () => {
      expect(landing('wall', [147, 78], { altKey: true }).at).toEqual({ x: 147, y: 78 });
      for (const of of ['room-wall', 'circle-wall', 'grid-line'] as const) {
        expect(landing(of, [147, 78])).toEqual({ at: { x: 140, y: 70 }, ringed: false });
      }
    });

    it('catches from 12 pixels of the screen, and no farther than a quarter of a square', () => {
      // Zoomed in, 12 pixels are 3 on the board
      expect(landing('wall', [150, 78], {}, loose(), 4).ringed).toBe(true);
      expect(landing('wall', [152, 78], {}, loose(), 4).ringed).toBe(false);
      // Zoomed out, they are 24: farther than the 17.5 of a quarter of a square
      expect(landing('wall', [157, 90], {}, loose(), 0.5).ringed).toBe(true);
      expect(landing('wall', [158, 92], {}, loose(), 0.5).ringed).toBe(false);
      // With Ctrl, all of them
      expect(landing('wall', [158, 92], { ctrlKey: true }, loose(), 0.5).at).toEqual(end);
    });
  });

  describe('a door in a wall that bends', () => {
    // A cave's wall round (300, 300), 100 from it, in 24 lines; it starts on its right
    const points = Array.from({ length: 25 }, (_, i) => [
      300 + Math.round(10000 * Math.cos((i * Math.PI) / 12)) / 100,
      300 + Math.round(10000 * Math.sin((i * Math.PI) / 12)) / 100,
    ]).flat();
    const cave = wall({ id: 'c', x1: 400, y1: 300, x2: 400, y2: 300, bends: points.slice(2, -2) });
    const fromMiddle = (p: { x: number; y: number }) => Math.hypot(p.x - 300, p.y - 300);

    it('has both ends on the wall, and marks the stretch it takes', () => {
      const { segments, preview } = tool({ tool: 'door' }, renderState({ walls: [cave] }));
      const commit = vi.fn();
      const strokes = () =>
        preview.context.instructions.filter((i) => i.action === 'stroke').length;
      segments.place(click(328, 404), 17, false, commit);
      segments.follow(click(265, 400));
      const marked = strokes();
      segments.follow(click(265, 200)); // across the cave, to its other side
      expect(strokes()).toBe(marked - 1);
      segments.place(click(265, 400), 17, false, commit);

      const [from, to] = commit.mock.calls[0] as { x: number; y: number }[];
      for (const end of [from, to]) {
        expect(fromMiddle(end)).toBeGreaterThan(99);
        expect(fromMiddle(end)).toBeLessThan(100.1);
      }
    });

    it('is not drawn to where a wall that goes all round starts, and is free with Alt', () => {
      const { segments } = tool({ tool: 'door' }, renderState({ walls: [cave] }));
      const commit = vi.fn();
      segments.place(click(404, 308), 17, false, commit);
      segments.place(click(390, 370, { altKey: true }), 17, false, commit);
      const [from, to] = commit.mock.calls[0] as { x: number; y: number }[];
      expect(from.y).toBeGreaterThan(306);
      expect(to).toEqual({ x: 390, y: 370 });
    });
  });

  it('shows the walls being drawn ending as chosen, a room as one closed line with corners to match', () => {
    const drawnWith = (wallCap: 'BUTT' | 'ROUND' | 'SQUARE') => {
      const { segments, preview } = tool({ tool: 'room-wall', wallCap });
      segments.place(click(0, 0), 35, false, vi.fn());
      segments.follow(click(140, 70));
      const wallStroke = preview.context.instructions.find((i) => i.action === 'stroke')!;
      const data = wallStroke.data as {
        style: { cap?: string; join?: string };
        path: { instructions: { action: string }[] };
      };
      return {
        cap: data.style.cap,
        join: data.style.join,
        closed: data.path.instructions.some((p) => p.action === 'closePath'),
      };
    };
    expect(drawnWith('BUTT')).toEqual({ cap: 'butt', join: 'miter', closed: true });
    expect(drawnWith('SQUARE')).toEqual({ cap: 'square', join: 'miter', closed: true });
    expect(drawnWith('ROUND')).toEqual({ cap: 'round', join: 'round', closed: true });
  });

  it('shows the walls being drawn as thick as chosen', () => {
    const width = (wallThickness: 'THIN' | 'THICK') => {
      const { segments, preview } = tool({ tool: 'room-wall', wallThickness });
      segments.place(click(0, 0), 35, false, vi.fn());
      segments.follow(click(140, 70));
      return preview.bounds.height;
    };
    // The room's sides 70 apart, plus half the wall's width beyond each (and the snap ring on the corner).
    expect(width('THICK') - width('THIN')).toBeCloseTo(30 - 5, 0);
  });

  it('shows a room around the doors already along its sides, its walls cut flat at them', () => {
    const door = wall({ id: 'd', x1: 35, y1: 0, x2: 105, y2: 0, kind: 'DOOR' });
    const { segments, preview } = tool({ tool: 'room-wall' }, renderState({ walls: [door] }));
    segments.place(click(0, 0), 35, false, vi.fn());
    segments.follow(click(140, 70));
    const walls = preview.context.instructions
      .filter((i) => i.action === 'stroke')
      .map((i) => {
        const data = i.data as {
          style: { cap?: string };
          path: { instructions: { action: string; data: unknown }[] };
        };
        return {
          cap: data.style.cap,
          closed: data.path.instructions.some((p) => p.action === 'closePath'),
          points: data.path.instructions
            .filter((p) => p.action === 'moveTo' || p.action === 'lineTo')
            .flatMap((p) => p.data as number[]),
        };
      });
    // One run round from the door's far end to its near end, open at the door and cut flat there.
    expect(walls).toEqual([expect.objectContaining({ cap: 'butt', closed: false })]);
    const [{ points }] = walls;
    expect([points.slice(0, 2), points.slice(-2)].sort()).toEqual(
      [
        [105, 0],
        [35, 0],
      ].sort(),
    );
  });

  it('places a room by a click on one corner and one on the other, on the grid, showing it in between', () => {
    const { segments, preview } = tool({ tool: 'room-wall' });
    const commit = vi.fn();

    segments.place(click(2, 3), 35, false, commit);
    segments.follow(click(139, 68));
    expect(preview.bounds.width).toBeGreaterThanOrEqual(140);
    segments.place(click(139, 68), 35, false, commit);

    expect(commit.mock.calls).toEqual([
      [
        { x: 0, y: 0 },
        { x: 140, y: 70 },
      ],
    ]);
    expect(segments.chaining).toBe(false);
    expect(preview.bounds.width).toBe(0);
  });

  it('drops a room under way when told, as with Escape', () => {
    const { segments, preview } = tool({ tool: 'room-wall' });
    segments.place(click(0, 0), 35, false, vi.fn());
    segments.follow(click(140, 140));
    expect(segments.end()).toBe(true);
    expect(preview.bounds.width).toBe(0);
  });

  it('previews a circle wall as an ellipse while Shift is held, without locking its angle', () => {
    const { segments, preview, board } = tool({ tool: 'circle-wall' });
    const commit = vi.fn();

    segments.place(click(700, 525), 35, false, commit);
    segments.follow(click(840, 562, { altKey: true, shiftKey: true }));
    const circle = preview.bounds.height;
    board.viewer.shiftHeld = true;
    segments.redraw();
    expect(preview.bounds.height).toBeLessThan(circle);
    // Alt and Shift: the corner stays where it is, not on a 45° line
    segments.place(click(840, 562, { altKey: true, shiftKey: true }), 35, false, commit);
    expect(commit).toHaveBeenCalledWith({ x: 700, y: 525 }, { x: 840, y: 562 });
  });

  it('keeps every point on the board', () => {
    const { segments } = tool({ tool: 'line' });
    const commit = vi.fn();

    segments.place(click(-50, 10), 4, true, commit);
    segments.place(click(2000, 10), 4, true, commit);

    expect(commit).toHaveBeenCalledWith({ x: 0, y: 10 }, { x: 1400, y: 10 });
  });
});
