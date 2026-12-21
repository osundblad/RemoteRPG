import { describe, expect, it } from 'vitest';
import {
  centerdView,
  edgeArrow,
  fittedView,
  MAX_ZOOM,
  MIN_ZOOM,
  Placement,
  resizeShift,
  UNCOVERED,
  visibleArea,
  wheelView,
} from './view-maths';

describe('view maths', () => {
  describe('centeredView', () => {
    it('puts the board point at the center of the canvas', () => {
      const view = centerdView(800, 600, 100, 50, 2);
      expect(view).toEqual({ scale: 2, x: 400 - 200, y: 300 - 100 });
    });

    it('keeps the zoom within its limits', () => {
      expect(centerdView(800, 600, 0, 0, 100).scale).toBe(MAX_ZOOM);
      expect(centerdView(800, 600, 0, 0, 0.001).scale).toBe(MIN_ZOOM);
    });
  });

  describe('fittedView', () => {
    it('shows the whole board, centered, with a margin', () => {
      const view = fittedView(1000, 500, { x: 0, y: 0, width: 2000, height: 500 });
      // The width limits: half size, less the margin.
      expect(view.scale).toBeCloseTo(0.475);
      expect(view.x).toBeCloseTo((1000 - 2000 * 0.475) / 2);
      expect(view.y).toBeCloseTo((500 - 500 * 0.475) / 2);
    });

    it('counts from the corner of a board that has grown up or left', () => {
      const plain = fittedView(800, 600, { x: 0, y: 0, width: 700, height: 700 });
      const grown = fittedView(800, 600, { x: -70, y: -140, width: 700, height: 700 });
      expect(grown.scale).toBe(plain.scale);
      expect(grown.x).toBeCloseTo(plain.x + 70 * plain.scale);
      expect(grown.y).toBeCloseTo(plain.y + 140 * plain.scale);
    });
  });

  describe('wheelView', () => {
    it('zooms in when the wheel turns up, keeping the board point under the pointer', () => {
      const before = { scale: 1, x: 10, y: 20 };
      const after = wheelView(before, 300, 200, -100);
      expect(after.scale).toBeGreaterThan(1);
      // The board point under the pointer stays where it was on the screen.
      const boardX = (300 - before.x) / before.scale;
      const boardY = (200 - before.y) / before.scale;
      expect(after.x + boardX * after.scale).toBeCloseTo(300);
      expect(after.y + boardY * after.scale).toBeCloseTo(200);
    });

    it('zooms out when the wheel turns down, no further than the limit', () => {
      expect(wheelView({ scale: 1, x: 0, y: 0 }, 0, 0, 100).scale).toBeLessThan(1);
      expect(wheelView({ scale: MIN_ZOOM, x: 0, y: 0 }, 0, 0, 1000).scale).toBe(MIN_ZOOM);
    });

    it("keeps to limits of its own when given them, as the building designer's plan does", () => {
      expect(wheelView({ scale: 1, x: 0, y: 0 }, 0, 0, 1000, 1, 6).scale).toBe(1);
      expect(wheelView({ scale: 1, x: 0, y: 0 }, 0, 0, -100_000, 1, 6).scale).toBe(6);
    });
  });

  describe('resizeShift', () => {
    const before: Placement = {
      left: 300,
      top: 50,
      width: 900,
      height: 700,
      windowWidth: 1200,
      windowHeight: 750,
    };

    it('keeps the map in place on the screen when the canvas moves, as the tab bar appears', () => {
      const shift = resizeShift(before, { ...before, left: 0, width: 1200 });
      expect(shift.dx).toBe(300);
      expect(shift.dy).toBeCloseTo(0);
    });

    it('keeps the middle of the view in place when the window changes size', () => {
      const now = { ...before, width: 1100, height: 800, windowWidth: 1400, windowHeight: 850 };
      expect(resizeShift(before, now)).toEqual({ dx: 100, dy: 50 });
    });
  });

  describe('edgeArrow', () => {
    it('sits at the margin of the edge, on the way to the point, pointing at it', () => {
      const arrow = edgeArrow({ x: 2000, y: 300 }, { x: 0, y: 0, width: 800, height: 600 }, 26);
      expect(arrow.x).toBeCloseTo(800 - 26);
      expect(arrow.y).toBeCloseTo(300);
      expect(arrow.angle).toBeCloseTo(0);
    });

    it('stops at whichever edge the line from the center meets first', () => {
      const arrow = edgeArrow({ x: 400, y: -1000 }, { x: 0, y: 0, width: 800, height: 600 }, 26);
      expect(arrow.x).toBeCloseTo(400);
      expect(arrow.y).toBeCloseTo(26);
      expect(arrow.angle).toBeCloseTo(-Math.PI / 2);
    });

    it('stays in a part of the canvas that does not start at its corner', () => {
      const arrow = edgeArrow({ x: -500, y: 300 }, { x: 200, y: 0, width: 400, height: 600 }, 26);
      expect(arrow.x).toBeCloseTo(200 + 26);
      expect(arrow.y).toBeCloseTo(300);
      expect(arrow.angle).toBeCloseTo(Math.PI);
    });
  });

  describe('visibleArea', () => {
    it('is the canvas between the panels lying over its sides', () => {
      expect(visibleArea(1000, 600, { left: 150, right: 260 })).toEqual({
        x: 150,
        y: 0,
        width: 590,
        height: 600,
      });
    });

    it('is the whole canvas when nothing lies over it', () => {
      expect(visibleArea(1000, 600, UNCOVERED)).toEqual({ x: 0, y: 0, width: 1000, height: 600 });
    });

    it('is the whole canvas when the panels leave only a sliver of it', () => {
      expect(visibleArea(500, 600, { left: 200, right: 250 })).toEqual({
        x: 0,
        y: 0,
        width: 500,
        height: 600,
      });
    });
  });
});
