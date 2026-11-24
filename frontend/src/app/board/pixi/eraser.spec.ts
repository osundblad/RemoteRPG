import { Graphics, Point } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBoard, renderState, stroke, wall } from '../../../testing/pixi-board';
import { RenderState } from './board-api';
import type { Viewer } from './board-context';
import { Eraser } from './eraser';
import { StrokeLayer } from './stroke-layer';

/** A wall along the top of the board and a drawing down its left edge. */
const state: RenderState = renderState({
  walls: [wall({ id: 'w1', x1: 0, y1: 0, x2: 280, y2: 0 })],
  strokes: [stroke({ id: 's1', points: [0, 0, 0, 280] })],
});

function eraser(viewer: Partial<Viewer>) {
  const made = fakeBoard(viewer, state);
  made.board.view.applyView(400, 300, 1);
  const strokes = new StrokeLayer(made.board, new Graphics());
  strokes.sync(state);
  return { ...made, strokes, eraser: new Eraser(made.board, strokes) };
}

describe('Eraser', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('is in hand with the drawing eraser for whoever may draw, and with the wall eraser for the GM', () => {
    expect(eraser({ tool: 'eraser' }).eraser.active()).toBe('eraser');
    expect(eraser({ tool: 'eraser', canDraw: false }).eraser.active()).toBeNull();
    expect(eraser({ tool: 'wall-eraser' }).eraser.active()).toBe('wall-eraser');
    expect(eraser({ tool: 'wall-eraser', isGm: false }).eraser.active()).toBeNull();
    expect(eraser({ tool: 'select' }).eraser.active()).toBeNull();
  });

  it('erases the drawings under the pointer', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'eraser' });

    e.eraseAt(new Point(3, 100));
    e.eraseAt(new Point(200, 200)); // nothing there

    expect(callbacks.eraseStroke).toHaveBeenCalledTimes(1);
    expect(callbacks.eraseStroke).toHaveBeenCalledWith('s1');
  });

  it('removes a wall under the pointer once, however often the pointer passes, until the server has answered', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'wall-eraser' });

    e.eraseAt(new Point(100, 3));
    e.eraseAt(new Point(120, 2));
    expect(callbacks.removeWall).toHaveBeenCalledTimes(1);
    expect(callbacks.removeWall).toHaveBeenCalledWith('w1');

    vi.advanceTimersByTime(2500); // the wall is still there: it may be erased again
    e.eraseAt(new Point(100, 3));
    expect(callbacks.removeWall).toHaveBeenCalledTimes(2);
  });

  describe('with Shift', () => {
    it.each([
      ['eraser', 'part-eraser'],
      ['part-eraser', 'eraser'],
      ['wall-eraser', 'wall-part-eraser'],
      ['wall-part-eraser', 'wall-eraser'],
    ] as const)('makes %s the %s, until it is let go', (tool, other) => {
      const { eraser: e, board } = eraser({ tool, shiftHeld: true });
      expect(e.active()).toBe(other);

      board.viewer.shiftHeld = false;
      expect(e.active()).toBe(tool);
    });

    it('gives nobody an eraser they may not use', () => {
      expect(eraser({ tool: 'part-eraser', canDraw: false, shiftHeld: true }).eraser.active()).toBe(
        null,
      );
      expect(
        eraser({ tool: 'wall-part-eraser', isGm: false, shiftHeld: true }).eraser.active(),
      ).toBeNull();
    });

    it('erases whole drawings with the part eraser, to the end of the drag', () => {
      const { eraser: e, board, callbacks } = eraser({ tool: 'part-eraser', shiftHeld: true });

      e.press(new Point(200, 100));
      board.viewer.shiftHeld = false; // let go before the drag ends
      e.eraseAt(new Point(0, 100));
      e.finish();

      expect(callbacks.eraseStroke).toHaveBeenCalledWith('s1');
      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });

    it('erases whole walls with the wall part eraser, and parts with the wall eraser', () => {
      const whole = eraser({ tool: 'wall-part-eraser', shiftHeld: true });
      whole.eraser.press(new Point(100, 3));
      expect(whole.callbacks.removeWall).toHaveBeenCalledWith('w1');

      const part = eraser({ tool: 'wall-eraser', shiftHeld: true });
      part.eraser.press(new Point(100, 3));
      part.board.viewer.shiftHeld = false; // let go before the button
      part.eraser.finish();
      expect(part.callbacks.eraseWallPiece).toHaveBeenCalledWith('w1', 100, 3);
      expect(part.callbacks.removeWall).not.toHaveBeenCalled();
    });

    it('does not change a wall drag under way', () => {
      const { eraser: e, board, callbacks } = eraser({ tool: 'wall-eraser' });

      e.press(new Point(200, 200));
      board.viewer.shiftHeld = true;
      e.eraseAt(new Point(100, 3));
      e.finish();

      expect(callbacks.removeWall).toHaveBeenCalledWith('w1');
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
    });

    it('tells which eraser is in effect, once each time that changes, and not during a drag', () => {
      const { eraser: e, board, callbacks } = eraser({ tool: 'eraser' });
      const told = () => callbacks.eraserChanged.mock.calls.map((call) => call[0]);

      e.draw();
      e.draw();
      expect(told()).toEqual(['eraser']);

      board.viewer.shiftHeld = true;
      e.draw();
      expect(told()).toEqual(['eraser', 'part-eraser']);

      e.press(new Point(200, 100));
      board.viewer.shiftHeld = false;
      e.draw();
      expect(told()).toEqual(['eraser', 'part-eraser']);
      e.finish();
      expect(told()).toEqual(['eraser', 'part-eraser', 'eraser']);

      board.viewer.tool = 'select';
      e.draw();
      expect(told()).toEqual(['eraser', 'part-eraser', 'eraser', null]);
    });
  });

  describe('of wall parts', () => {
    /** A wall along the top of the board crossed by another at 140, and a door beside it. */
    const walls: RenderState = renderState({
      walls: [
        wall({ id: 'across', x1: 0, y1: 0, x2: 280, y2: 0 }),
        wall({ id: 'down', x1: 140, y1: -70, x2: 140, y2: 70 }),
        wall({ id: 'door', kind: 'DOOR', x1: 0, y1: 10, x2: 280, y2: 10 }),
      ],
    });

    function wallParts(viewer: Partial<Viewer> = {}) {
      const made = eraser({ tool: 'wall-part-eraser', ...viewer });
      made.board.state = () => walls;
      return made;
    }

    /** Presses at the first point, goes on to the others and lets go at the last. */
    function drag(e: Eraser, alt: boolean | boolean[], ...points: [number, number][]) {
      const altAt = (i: number) => (Array.isArray(alt) ? alt[i] : alt);
      points.forEach(([x, y], i) => {
        e.pointerOnBoard = new Point(x, y);
        if (i === 0) {
          e.press(e.pointerOnBoard, altAt(i));
        } else {
          e.eraseAt(e.pointerOnBoard, altAt(i));
        }
      });
      e.finish();
    }

    it('is in hand for the GM', () => {
      expect(wallParts().eraser.active()).toBe('wall-part-eraser');
      expect(wallParts({ isGm: false }).eraser.active()).toBeNull();
    });

    it('takes the stretch between crossings with a click, once let go', () => {
      const { eraser: e, callbacks } = wallParts();

      e.press(new Point(50.123, 2.456));
      e.pointerOnBoard = new Point(54, 4); // a hand is never quite still
      e.eraseAt(e.pointerOnBoard);
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
      e.finish();

      expect(callbacks.eraseWallPiece).toHaveBeenCalledTimes(1);
      expect(callbacks.eraseWallPiece).toHaveBeenCalledWith('across', 50.12, 2.46);
      expect(callbacks.eraseWallParts).not.toHaveBeenCalled();
    });

    it('takes what it went over of every plain wall with a drag, once let go', () => {
      const { eraser: e, callbacks } = wallParts();

      drag(e, false, [100, 0], [170, 0]);

      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
      expect(callbacks.eraseWallParts).toHaveBeenCalledTimes(1);
      const parts = callbacks.eraseWallParts.mock.calls[0][0];
      expect(parts.map(({ id }) => id)).toEqual(['across', 'down']); // and not the door
      expect(parts[0].spans).toHaveLength(1);
      expect(parts[0].spans[0][0]).toBeCloseTo(92 / 280);
      expect(parts[0].spans[0][1]).toBeCloseTo(178 / 280);
    });

    it('takes whole half squares with Alt, also when Alt is let go before the button', () => {
      const { eraser: e, callbacks } = wallParts();

      drag(e, [true, true, false], [40, 0], [60, 0], [60, 30]);

      const [part] = callbacks.eraseWallParts.mock.calls[0][0];
      expect(part.id).toBe('across');
      // The free step down from 60 only takes what its reach adds: 52 to 68, within the half square.
      expect(part.spans).toHaveLength(1);
      expect(part.spans[0][0]).toBeCloseTo(35 / 280);
      expect(part.spans[0][1]).toBeCloseTo(70 / 280);
    });

    it('sends nothing when it went over nothing', () => {
      const { eraser: e, callbacks } = wallParts();

      drag(e, false, [200, 200], [250, 200]);
      drag(e, true, [200, 200], [250, 200]);
      drag(e, false, [200, 200]);

      expect(callbacks.eraseWallParts).not.toHaveBeenCalled();
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
    });

    it('does not ask again for a wall until the server has answered', () => {
      const { eraser: e, callbacks } = wallParts();

      drag(e, false, [20, 0], [60, 0]);
      drag(e, false, [20, 0], [60, 0]);
      expect(callbacks.eraseWallParts).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(2500); // it did not: the wall may be erased again
      drag(e, false, [20, 0], [60, 0]);
      expect(callbacks.eraseWallParts).toHaveBeenCalledTimes(2);
    });

    it('leaves out a wall that went during the drag', () => {
      const { eraser: e, board, callbacks } = wallParts();

      e.press(new Point(100, 0));
      e.eraseAt(new Point(170, 0));
      board.state = () => ({ ...walls, walls: walls.walls.filter((w) => w.id !== 'across') });
      e.finish();

      expect(callbacks.eraseWallParts.mock.calls[0][0].map(({ id }) => id)).toEqual(['down']);
    });

    /** The stretches of walls marked when the eraser is next drawn: in which color, and from where to where in x. */
    function marks(e: Eraser, act: () => void) {
      const marked: { color: number; from: number; to: number }[] = [];
      let ends: number[] = [];
      const g = e.highlight;
      const move = vi.spyOn(g, 'moveTo').mockImplementation((x) => (ends.push(x), g));
      const line = vi.spyOn(g, 'lineTo').mockImplementation((x) => (ends.push(x), g));
      const stroke = vi.spyOn(g, 'stroke').mockImplementation((style) => {
        for (let i = 0; i + 1 < ends.length; i += 2) {
          marked.push({
            color: (style as { color: number }).color,
            from: Math.round(ends[i]),
            to: Math.round(ends[i + 1]),
          });
        }
        ends = [];
        return g;
      });
      act();
      [move, line, stroke].forEach((spy) => spy.mockRestore());
      return marked;
    }

    const RED = 0xff4d4d;
    const CYAN = 0x00e5ff;
    const STRETCH = { color: RED, from: 0, to: 140 }; // up to the crossing

    /** A part of a wall as it is marked: cyan on a dark edge. */
    const part = (from: number, to: number) => [
      { color: 0x000000, from, to },
      { color: CYAN, from, to },
    ];

    it('marks the stretch of a click red and on it the part a drag begins with cyan, then only what it went over', () => {
      const { eraser: e } = wallParts();

      e.pointerOnBoard = new Point(50, 0);
      expect(marks(e, () => e.draw())).toEqual([STRETCH, ...part(42, 58)]);

      // The press draws once as it ends any before it, and once for itself.
      expect(marks(e, () => e.press(new Point(50, 0))).slice(-3)).toEqual([
        STRETCH,
        ...part(42, 58),
      ]);

      e.pointerOnBoard = new Point(54, 0); // still a click: it takes what it was pressed on
      expect(marks(e, () => e.eraseAt(new Point(54, 0)))).toEqual([STRETCH, ...part(42, 58)]);

      e.pointerOnBoard = new Point(70, 0);
      expect(marks(e, () => e.eraseAt(new Point(70, 0)))).toEqual(part(42, 78));
    });

    it('marks in the colors the user chose', () => {
      const { eraser: e } = wallParts({ eraseColors: { whole: '#112233', part: '#445566' } });

      e.pointerOnBoard = new Point(50, 0);
      expect(marks(e, () => e.draw()).map(({ color }) => color)).toEqual([
        0x112233, 0x000000, 0x445566,
      ]);
    });

    it('marks the part of every wall in reach, as a drag takes them all, but no door', () => {
      const { eraser: e } = wallParts();

      e.pointerOnBoard = new Point(140, 3);
      const parts = marks(e, () => e.draw()).filter(({ color }) => color === CYAN);

      expect(parts).toEqual([
        { color: CYAN, from: 133, to: 147 },
        { color: CYAN, from: 140, to: 140 },
      ]);
    });

    it('marks the half square a drag begins with while Alt is held', () => {
      const { eraser: e } = wallParts();
      e.pointerOnBoard = new Point(50, 0);
      e.draw();

      expect(marks(e, () => expect(e.setAlt(true)).toBe(true))).toEqual([STRETCH, ...part(35, 70)]);
      expect(marks(e, () => expect(e.setAlt(true)).toBe(false))).toEqual([]);
      expect(marks(e, () => expect(e.setAlt(false)).toBe(true))).toEqual([
        STRETCH,
        ...part(42, 58),
      ]);
    });

    it('marks nothing for Alt with another eraser, off the board or in a drag', () => {
      const whole = wallParts({ tool: 'wall-eraser' }).eraser;
      whole.pointerOnBoard = new Point(50, 0);
      expect(whole.setAlt(true)).toBe(false);

      const { eraser: e } = wallParts();
      expect(e.setAlt(true)).toBe(false);
      e.pointerOnBoard = new Point(50, 0);
      e.press(e.pointerOnBoard);
      e.eraseAt(new Point(70, 0));
      expect(e.setAlt(true)).toBe(false);
    });

    it('keeps the reach it was pressed with when zoomed meanwhile', () => {
      const { eraser: e, board, callbacks } = wallParts();

      e.press(new Point(50, -40));
      board.view.applyView(400, 300, 2);
      e.eraseAt(new Point(50, 40));
      e.finish();

      const [from, to] = callbacks.eraseWallParts.mock.calls[0][0][0].spans[0];
      expect((to - from) * 280).toBeCloseTo(16);
    });

    it('is no click when a second finger comes down, but a drag goes on to its end', () => {
      const { eraser: e, callbacks } = wallParts();

      e.press(new Point(50, 0));
      e.dropClick();
      e.finish();
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();

      e.press(new Point(50, 0));
      e.eraseAt(new Point(70, 0));
      e.dropClick();
      e.finish();
      expect(callbacks.eraseWallParts).toHaveBeenCalledTimes(1);
    });

    it('is given up when another map is shown', () => {
      const { eraser: e, callbacks } = wallParts();

      e.press(new Point(50, 0));
      e.eraseAt(new Point(70, 0));
      e.reset();
      e.finish();

      expect(callbacks.eraseWallParts).not.toHaveBeenCalled();
      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
    });

    it('erases nothing where the pointer passes without a press', () => {
      const { eraser: e, callbacks } = wallParts();

      e.eraseAt(new Point(50, 0));

      expect(callbacks.eraseWallPiece).not.toHaveBeenCalled();
      expect(callbacks.removeWall).not.toHaveBeenCalled();
    });
  });

  it('highlights what it would take, and nothing once the pointer has left', () => {
    const { eraser: e } = eraser({ tool: 'wall-eraser' });

    e.pointerOnBoard = new Point(100, 3);
    e.draw();
    expect(e.highlight.bounds.width).toBeGreaterThanOrEqual(280); // the wall

    e.leave();
    expect(e.highlight.bounds.width).toBe(0);
    expect(e.highlight.eventMode).toBe('none');
  });

  describe('of parts', () => {
    /** An eraser of parts over a drawing down the left edge, and what it sent. */
    const parts = (viewer: Partial<Viewer> = {}) => eraser({ tool: 'part-eraser', ...viewer });

    it('is in hand for whoever may draw', () => {
      expect(parts().eraser.active()).toBe('part-eraser');
      expect(parts({ canDraw: false }).eraser.active()).toBeNull();
    });

    it('shows the cuts as it goes, and sends its path once let go', () => {
      const { eraser: e, strokes, callbacks } = parts();

      e.press(new Point(-50, 100.123));
      e.pointerOnBoard = new Point(50, 100);
      e.eraseAt(e.pointerOnBoard); // a fast move right across the drawing
      expect(strokes.partsOf(state.strokes[0])).toHaveLength(2);
      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
      e.finish();

      expect(callbacks.eraseAlong).toHaveBeenCalledTimes(1);
      expect(callbacks.eraseAlong).toHaveBeenCalledWith([-50, 100.12, 50, 100], 8);
      expect(callbacks.eraseStroke).not.toHaveBeenCalled();
    });

    it('is what Shift makes of the drawing eraser, as it is pressed', () => {
      const { eraser: e, board, callbacks } = eraser({ tool: 'eraser', shiftHeld: true });

      e.press(new Point(0, 100));
      board.viewer.shiftHeld = false; // let go before the sweep ends
      e.eraseAt(new Point(0, 150));
      e.finish();

      expect(callbacks.eraseAlong).toHaveBeenCalledWith([0, 100, 0, 150], 8);
      expect(callbacks.eraseStroke).not.toHaveBeenCalled();
    });

    it('takes whole drawings when Shift comes after the press', () => {
      const { eraser: e, board, callbacks } = eraser({ tool: 'eraser' });

      e.press(new Point(200, 100));
      board.viewer.shiftHeld = true;
      e.eraseAt(new Point(0, 100));
      e.finish();

      expect(callbacks.eraseStroke).toHaveBeenCalledWith('s1');
      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });

    it('sends nothing when it touched nothing', () => {
      const { eraser: e, callbacks } = parts();

      e.press(new Point(200, 100));
      e.eraseAt(new Point(250, 100));
      e.finish();
      e.eraseAt(new Point(0, 100)); // no sweep under way

      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });

    it('leaves the GM’s drawings alone for a player', () => {
      const { eraser: e, callbacks } = parts({ isGm: false });

      e.press(new Point(0, 100));
      e.finish();

      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
    });

    it('skips steps too small to see, but ends where it was let go', () => {
      const { eraser: e, callbacks } = parts();

      e.press(new Point(0, 100));
      e.eraseAt(new Point(0, 101));
      e.pointerOnBoard = new Point(0, 101.5);
      e.eraseAt(e.pointerOnBoard);
      e.finish();

      expect(callbacks.eraseAlong).toHaveBeenCalledWith([0, 100, 0, 101.5], 8);
    });

    it('sends a long sweep in pieces, each going on from where the last ended', () => {
      const { eraser: e, strokes, callbacks, board } = parts();
      const long = renderState({ strokes: [stroke({ id: 'long', points: [0, 0, 0, 3000] })] });
      board.state = () => long;
      strokes.sync(long);

      e.press(new Point(0, 0));
      for (let i = 1; i <= 300; i++) {
        e.eraseAt(new Point(0, i * 5));
      }
      e.finish();

      const paths = callbacks.eraseAlong.mock.calls.map((call) => call[0]);
      expect(paths).toHaveLength(2);
      expect(paths[0]).toHaveLength(512);
      expect(paths[1].slice(0, 2)).toEqual(paths[0].slice(-2));
      expect(paths[1].slice(-2)).toEqual([0, 1500]);
    });

    it('keeps the reach it was pressed with when zoomed meanwhile', () => {
      const { eraser: e, board, callbacks } = parts();

      e.press(new Point(0, 100));
      board.view.applyView(400, 300, 2);
      e.eraseAt(new Point(0, 150));
      e.finish();

      expect(callbacks.eraseAlong).toHaveBeenCalledWith([0, 100, 0, 150], 8);
    });

    it('cuts a drawing that arrives during the sweep', () => {
      const { eraser: e, strokes, callbacks, board } = parts();
      e.press(new Point(200, 100));
      const late = stroke({ id: 's2', points: [150, 100, 250, 100] });
      const now = { ...state, strokes: [...state.strokes, late] };
      board.state = () => now;
      strokes.sync(now);

      e.strokesChanged();
      e.finish();

      expect(strokes.partsOf(late)).toHaveLength(2);
      expect(callbacks.eraseAlong).toHaveBeenCalledTimes(1);
    });

    it('highlights only the part it would take, a dot too', () => {
      const dotted = renderState({
        strokes: [...state.strokes, stroke({ id: 'dot', points: [300, 300] })],
      });
      const { eraser: e, strokes, board } = parts();
      board.state = () => dotted;
      strokes.sync(dotted);

      e.pointerOnBoard = new Point(0, 100);
      e.draw();
      expect(e.highlight.bounds.height).toBeLessThan(40); // not the whole drawing, 280 long

      e.pointerOnBoard = new Point(305, 300);
      e.draw();
      expect(e.highlight.bounds.minX).toBeLessThan(297); // the ring alone begins at about 296
    });

    it('gives the sweep up when another map is shown', () => {
      const { eraser: e, strokes, callbacks } = parts();
      e.press(new Point(0, 100));

      strokes.reset();
      e.reset();
      e.finish();

      expect(callbacks.eraseAlong).not.toHaveBeenCalled();
      expect(strokes.partsOf(state.strokes[0])).toEqual([[0, 0, 0, 280]]);
    });
  });

  it.each(['eraser', 'part-eraser'] as const)(
    'marks drawings in the color the user chose, see-through, with the %s',
    (tool) => {
      const { eraser: e } = eraser({ tool, eraseColors: { whole: '#112233', part: '#445566' } });
      const stroked = vi.spyOn(e.highlight, 'stroke');

      e.pointerOnBoard = new Point(0, 100);
      e.draw();

      const style = stroked.mock.calls[0][0] as { color: number; alpha: number };
      expect(style.color).toBe(0x112233);
      expect(style.alpha).toBeCloseTo(0.55, 2);
    },
  );

  it('forgets the removals under way when another map is shown', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'wall-eraser' });
    e.eraseAt(new Point(100, 3));

    e.reset();
    e.eraseAt(new Point(100, 3));

    expect(callbacks.removeWall).toHaveBeenCalledTimes(2);
  });
});
