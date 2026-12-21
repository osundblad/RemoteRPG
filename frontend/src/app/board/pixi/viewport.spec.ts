import { Point } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { fakeBoard, SCREEN } from '../../../testing/pixi-board';
import { MAX_ZOOM } from './view-maths';

/** A board of 20 by 15 squares (1400 by 1050 pixels) on the 800 by 600 screen of the tests. */
function boardOfTwentyByFifteen() {
  const { board, requestRender, world } = fakeBoard();
  board.view.setBoard(0, 0, 1400, 1050);
  return { view: board.view, requestRender, world };
}

describe('Viewport', () => {
  it('takes a new board size only when it changes', () => {
    const { view } = boardOfTwentyByFifteen();

    expect(view.setBoard(0, 0, 1400, 1050)).toBe(false);
    expect(view.setBoard(-70, 0, 1470, 1050)).toBe(true);
    expect(view.board).toEqual({ x: -70, y: 0, width: 1470, height: 1050 });
  });

  it('fits the whole board in the window, centered, with a margin', () => {
    const { view } = boardOfTwentyByFifteen();

    view.resetView();

    expect(view.scale).toBeCloseTo(Math.min(800 / 1400, 600 / 1050) * 0.95);
    const centre = view.toScreen({ x: 700, y: 525 });
    expect(centre.x).toBeCloseTo(SCREEN.width / 2);
    expect(centre.y).toBeCloseTo(SCREEN.height / 2);
  });

  it('shows a board point in the middle of the window at a zoom, and says so', () => {
    const { view } = boardOfTwentyByFifteen();

    view.applyView(350, 200, 2);

    const shown = view.getView();
    expect(shown.centerX).toBeCloseTo(350);
    expect(shown.centerY).toBeCloseTo(200);
    expect(shown.scale).toBe(2);
    // The window shows 400 by 300 board pixels at twice the size.
    expect(view.viewRect()).toEqual({ x: 150, y: 50, width: 400, height: 300 });
  });

  describe('with panels lying over the sides of the canvas', () => {
    /** The tools panel covers the 800-pixel canvas's first 150 pixels, the side panel its last 250: 400 left. */
    function covered() {
      const { view, world } = boardOfTwentyByFifteen();
      view.setCovered({ left: 150, right: 250 });
      return { view, world };
    }

    it('fits the whole board in the part they leave in sight', () => {
      const { view } = covered();

      view.resetView();

      expect(view.scale).toBeCloseTo(Math.min(400 / 1400, 600 / 1050) * 0.95);
      const centre = view.toScreen({ x: 700, y: 525 });
      expect(centre.x).toBeCloseTo(150 + 400 / 2);
      expect(centre.y).toBeCloseTo(300);
    });

    it('centers in the part in sight, says that is the view, and adds things there', () => {
      const { view } = covered();

      view.applyView(350, 200, 2);

      const centre = view.toScreen({ x: 350, y: 200 });
      expect(centre.x).toBeCloseTo(350);
      expect(centre.y).toBeCloseTo(300);
      expect(view.getView()).toMatchObject({ centerX: 350, centerY: 200, scale: 2 });
      expect(view.viewCenter()).toEqual({ x: 350, y: 200 });
      // 400 by 600 screen pixels in sight, at twice the size.
      expect(view.viewRect()).toEqual({ x: 250, y: 50, width: 200, height: 300 });
    });

    it('leaves the map where it is when they open, close or change width', () => {
      const { view, world } = covered();
      view.applyView(350, 200, 2);
      const before = world.position.clone();

      view.setCovered({ left: 0, right: 400 });

      expect(world.position).toEqual(before);
      // The center in sight moved 150 screen pixels to the left: 75 board pixels at twice the size.
      expect(view.getView().centerX).toBeCloseTo(275);
    });
  });

  it('turns screen points into board points and back', () => {
    const { view } = boardOfTwentyByFifteen();
    view.applyView(700, 525, 0.5);

    const board = view.toBoard(new Point(100, 50));
    const screen = view.toScreen(board);

    expect(screen.x).toBeCloseTo(100);
    expect(screen.y).toBeCloseTo(50);
    expect(board.x).toBeCloseTo(700 + (100 - 400) / 0.5);
  });

  it('keeps what is placed at the middle of the window on the board, in whole pixels', () => {
    const { view } = boardOfTwentyByFifteen();

    view.applyView(-500.4, 2000, 1);
    expect(view.viewCenter()).toEqual({ x: 0, y: 1050 });

    view.applyView(123.6, 456.2, 1);
    expect(view.viewCenter()).toEqual({ x: 124, y: 456 });
    expect(view.clampX(5000)).toBe(1400);
    expect(view.clampY(-1)).toBe(0);
  });

  it('zooms with the wheel around the pointer, which stays over the same board point', () => {
    const { view } = boardOfTwentyByFifteen();
    view.applyView(700, 525, 1);
    const under = view.toBoard(new Point(200, 150));

    view.wheel({ clientX: 200, clientY: 150, deltaY: -300 } as WheelEvent);

    expect(view.scale).toBeGreaterThan(1);
    const after = view.toBoard(new Point(200, 150));
    expect(after.x).toBeCloseTo(under.x);
    expect(after.y).toBeCloseTo(under.y);
  });

  it('pans with the pointer from where the pan started, and asks to be drawn', () => {
    const { view, requestRender, world } = boardOfTwentyByFifteen();
    view.applyView(700, 525, 1);
    const start = world.position.clone();

    view.startPan(new Point(100, 100));
    view.panTo(new Point(130, 80));
    expect(world.position.x).toBe(start.x + 30);
    expect(world.position.y).toBe(start.y - 20);
    expect(requestRender).toHaveBeenCalled();

    view.endPan();
    view.panTo(new Point(500, 500));
    expect(world.position.x).toBe(start.x + 30); // no pan under way
  });

  it('zooms with two fingers moving apart, at most to the largest zoom', () => {
    const { view } = boardOfTwentyByFifteen();
    view.applyView(700, 525, 1);

    view.touches.set(1, { x: 300, y: 300 });
    view.touches.set(2, { x: 500, y: 300 });
    view.startPinch();
    view.touches.set(1, { x: 200, y: 300 });
    view.touches.set(2, { x: 600, y: 300 });
    view.followPinch();
    expect(view.scale).toBeCloseTo(2);

    view.touches.set(1, { x: 0, y: 300 });
    view.touches.set(2, { x: 4000, y: 300 });
    view.followPinch();
    expect(view.scale).toBe(MAX_ZOOM);

    view.endPinch();
    view.touches.set(2, { x: 800, y: 300 });
    view.followPinch();
    expect(view.scale).toBe(MAX_ZOOM); // the pinch is over
  });
});
