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
      viewer: { tool: 'select', pingOnHold: true, shiftHeld: false },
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
    let begin: Mock;

    beforeEach(() => (begin = vi.fn()));

    it('pings when released where it was pressed, kept on the board; Shift pulls the views along', () => {
      expect(hold.altPress(press(101, -40, { altKey: true }), begin)).toBe(true);
      expect(ping).not.toHaveBeenCalled();
      expect(hold.released()).toBe(true);
      expect(ping).toHaveBeenCalledWith(51, 0, false);
      hold.altPress(press(10, 10, { altKey: true, shiftKey: true }), begin);
      hold.released();
      expect(ping).toHaveBeenLastCalledWith(5, 5, true);
      expect(begin).not.toHaveBeenCalled();
    });

    it('may wander a little, and picks up Shift until it is released', () => {
      hold.altPress(press(100, 60, { altKey: true }), begin);
      expect(hold.stillHeld(press(104, 63, { altKey: true, shiftKey: true }))).toBe(true);
      hold.released();
      expect(ping).toHaveBeenCalledWith(50, 30, true);

      hold.altPress(press(100, 60, { altKey: true }), begin);
      board.viewer.shiftHeld = true;
      hold.released();
      expect(ping).toHaveBeenLastCalledWith(50, 30, true);
    });

    it('becomes the drag it would have been without Alt once it has clearly moved, and no ping', () => {
      const event = press(100, 60, { altKey: true, shiftKey: true });
      hold.altPress(event, begin);
      event.global.set(0, 0); // Pixi uses its events again
      expect(hold.stillHeld(press(110, 60, { altKey: true }))).toBe(false);
      expect(begin).toHaveBeenCalledTimes(1);
      expect(begin.mock.calls[0][0].global).toMatchObject({ x: 100, y: 60 });
      expect(begin.mock.calls[0][0].shiftKey).toBe(true);

      expect(hold.stillHeld(press(120, 60, { altKey: true }))).toBe(false);
      expect(hold.released()).toBe(false);
      expect(begin).toHaveBeenCalledTimes(1);
      expect(ping).not.toHaveBeenCalled();
    });

    it('pings only as a short click: held longer and let go, it does nothing', () => {
      hold.altPress(press(100, 60, { altKey: true }), begin);
      vi.advanceTimersByTime(499);
      expect(hold.released()).toBe(true);
      expect(ping).toHaveBeenCalledTimes(1);

      for (const shiftKey of [false, true]) {
        hold.altPress(press(100, 60, { altKey: true, shiftKey }), begin);
        vi.advanceTimersByTime(500);
        expect(hold.released()).toBe(true); // an Alt press all the same, so nothing else comes of it
      }
      expect(ping).toHaveBeenCalledTimes(1);
      expect(held).not.toHaveBeenCalled();
      expect(begin).not.toHaveBeenCalled();

      hold.altPress(press(100, 60, { altKey: true }), begin);
      hold.released();
      expect(ping).toHaveBeenCalledTimes(2);
    });

    it('becomes the drag however long it was held before it moved', () => {
      hold.altPress(press(100, 60, { altKey: true }), begin);
      vi.advanceTimersByTime(2000);
      expect(hold.stillHeld(press(110, 60, { altKey: true }))).toBe(false);
      expect(begin).toHaveBeenCalledTimes(1);
    });

    it('is nothing once cancelled', () => {
      hold.altPress(press(100, 60, { altKey: true }), begin);
      hold.cancel();
      expect(hold.stillHeld(press(200, 60))).toBe(false);
      expect(hold.released()).toBe(false);
      expect(begin).not.toHaveBeenCalled();
      expect(ping).not.toHaveBeenCalled();
    });

    it('does nothing without Alt, with another button or with another tool', () => {
      expect(hold.altPress(press(10, 10), begin)).toBe(false);
      const right = { ...press(10, 10, { altKey: true }), button: 2 } as never;
      expect(hold.altPress(right, begin)).toBe(false);
      board.viewer.tool = 'pen';
      expect(hold.altPress(press(10, 10, { altKey: true }), begin)).toBe(false);
      expect(hold.released()).toBe(false);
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

    it('is no ping when that is turned off, but still has to clearly move; Alt+click still pings', () => {
      board.viewer.pingOnHold = false;
      hold.start(press(100, 60));
      vi.advanceTimersByTime(2000);
      expect(held).not.toHaveBeenCalled();
      expect(hold.stillHeld(press(104, 63))).toBe(true);
      expect(hold.stillHeld(press(110, 60))).toBe(false);

      hold.altPress(press(100, 60, { altKey: true }), vi.fn());
      hold.released();
      expect(ping).toHaveBeenCalledWith(50, 30, false);
    });

    it('is no ping once released', () => {
      hold.start(press(100, 60));
      expect(hold.released()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(held).not.toHaveBeenCalled();
      expect(ping).not.toHaveBeenCalled();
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
