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

  it('with Shift, erases only the piece of the wall around the pointer', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'wall-eraser', shiftHeld: true });

    e.eraseAt(new Point(100.123, 2.456));

    expect(callbacks.eraseWallPiece).toHaveBeenCalledWith('w1', 100.12, 2.46);
    expect(callbacks.removeWall).not.toHaveBeenCalled();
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

  it('forgets the removals under way when another map is shown', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'wall-eraser' });
    e.eraseAt(new Point(100, 3));

    e.reset();
    e.eraseAt(new Point(100, 3));

    expect(callbacks.removeWall).toHaveBeenCalledTimes(2);
  });
});
