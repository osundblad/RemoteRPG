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

  it('forgets the removals under way when another map is shown', () => {
    const { eraser: e, callbacks } = eraser({ tool: 'wall-eraser' });
    e.eraseAt(new Point(100, 3));

    e.reset();
    e.eraseAt(new Point(100, 3));

    expect(callbacks.removeWall).toHaveBeenCalledTimes(2);
  });
});
