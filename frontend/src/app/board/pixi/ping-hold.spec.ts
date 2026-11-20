import { FederatedPointerEvent, Point } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, Mock, vi } from 'vitest';
import type { BoardContext } from './board-context';
import { PingHold } from './ping-hold';

/** A press at the screen point (x, y); the board is drawn at twice its size, from the screen's corner. */
function press(x: number, y: number, keys: { altKey?: boolean; shiftKey?: boolean } = {}) {
  return {
    button: 0,
    altKey: false,
    shiftKey: false,
    ...keys,
    global: new Point(x, y),
  } as unknown as FederatedPointerEvent;
}

describe('PingHold', () => {
  let ping: Mock;
  let held: Mock;
  let board: BoardContext;
  let hold: PingHold;

  beforeEach(() => {
    vi.useFakeTimers();
    ping = vi.fn();
    held = vi.fn();
    board = {
      viewer: { tool: 'select' },
      view: {
        toBoard: (p: Point) => new Point(p.x / 2, p.y / 2),
        clampX: (x: number) => Math.max(0, x),
        clampY: (y: number) => Math.max(0, y),
      },
      callbacks: { ping },
    } as unknown as BoardContext;
    hold = new PingHold(board, held);
  });

  afterEach(() => vi.useRealTimers());

  describe('Alt+click', () => {
    it('pings at once at the board point, kept on the board; Shift pulls the views along', () => {
      expect(hold.pingAtOnce(press(101, -40, { altKey: true }))).toBe(true);
      expect(ping).toHaveBeenCalledWith(51, 0, false);
      hold.pingAtOnce(press(10, 10, { altKey: true, shiftKey: true }));
      expect(ping).toHaveBeenLastCalledWith(5, 5, true);
    });

    it('does nothing without Alt, with another button or with another tool', () => {
      expect(hold.pingAtOnce(press(10, 10))).toBe(false);
      expect(hold.pingAtOnce({ ...press(10, 10, { altKey: true }), button: 2 } as never)).toBe(
        false,
      );
      board.viewer.tool = 'pen';
      expect(hold.pingAtOnce(press(10, 10, { altKey: true }))).toBe(false);
      expect(ping).not.toHaveBeenCalled();
    });
  });

  describe('press and hold', () => {
    it('becomes a ping once it has stayed put long enough', () => {
      hold.start(press(100, 60));
      vi.advanceTimersByTime(499);
      expect(held).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(held).toHaveBeenCalledWith({ x: 50, y: 30, shift: false });
    });

    it('may wander a little, and picks up Shift meanwhile', () => {
      hold.start(press(100, 60));
      expect(hold.stillHeld(press(104, 63, { shiftKey: true }))).toBe(true);
      vi.advanceTimersByTime(500);
      expect(held).toHaveBeenCalledWith({ x: 50, y: 30, shift: true });
    });

    it('is no ping once it has clearly moved', () => {
      hold.start(press(100, 60));
      expect(hold.stillHeld(press(110, 60))).toBe(false);
      expect(hold.stillHeld(press(100, 60))).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(held).not.toHaveBeenCalled();
    });

    it('is no ping once cancelled', () => {
      hold.start(press(100, 60));
      hold.cancel();
      vi.advanceTimersByTime(1000);
      expect(held).not.toHaveBeenCalled();
    });

    it('starts over with a new press', () => {
      hold.start(press(100, 60));
      vi.advanceTimersByTime(300);
      hold.start(press(20, 20));
      vi.advanceTimersByTime(300);
      expect(held).not.toHaveBeenCalled();
      vi.advanceTimersByTime(200);
      expect(held).toHaveBeenCalledTimes(1);
      expect(held).toHaveBeenCalledWith({ x: 10, y: 10, shift: false });
    });
  });
});
