import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitInViewport, placeInViewport } from './viewport';

describe('viewport', () => {
  beforeEach(() => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
  });
  afterEach(() => vi.restoreAllMocks());

  describe('fitInViewport', () => {
    it('leaves a box that fits where it is', () => {
      expect(fitInViewport(100, 50, 200, 100)).toEqual({ x: 100, y: 50 });
    });

    it('pulls a box back inside the right and bottom edges', () => {
      expect(fitInViewport(900, 550, 200, 100)).toEqual({ x: 792, y: 492 });
    });

    it('pulls a box back inside the left and top edges', () => {
      expect(fitInViewport(-50, -20, 200, 100)).toEqual({ x: 8, y: 8 });
    });

    it('pins a box larger than the window to the top left margin', () => {
      expect(fitInViewport(300, 300, 2000, 900)).toEqual({ x: 8, y: 8 });
    });
  });

  describe('placeInViewport', () => {
    const size = { width: 200, height: 100 };

    it('leaves a popup that fits where it is wanted', () => {
      expect(placeInViewport(size, { left: 100, top: 50 })).toEqual({ left: 100, top: 50 });
    });

    it('moves a popup inside the window, keeping the margin from its edges', () => {
      expect(placeInViewport(size, { left: 900, top: 550 })).toEqual({ left: 792, top: 492 });
      expect(placeInViewport(size, { left: -50, top: -20 })).toEqual({ left: 8, top: 8 });
    });

    it('keeps the margin it is given, also none', () => {
      expect(placeInViewport(size, { left: 900, top: 550 }, 0)).toEqual({ left: 800, top: 500 });
      expect(placeInViewport(size, { left: -50, top: -20 }, 0)).toEqual({ left: 0, top: 0 });
    });

    it('pins a popup larger than the window to the top left margin', () => {
      expect(placeInViewport({ width: 2000, height: 900 }, { left: 300, top: 300 })).toEqual({
        left: 8,
        top: 8,
      });
    });

    it('goes after its anchor (right of it, or below it) when it fits there', () => {
      expect(
        placeInViewport(size, {
          left: { after: 792, before: 100 },
          top: { after: 492, before: 20 },
        }),
      ).toEqual({ left: 792, top: 492 });
    });

    it('goes before its anchor (left of it, or above it) when it does not fit after it', () => {
      expect(
        placeInViewport(size, {
          left: { after: 793, before: 100 },
          top: { after: 493, before: 20 },
        }),
      ).toEqual({ left: 100, top: 20 });
    });

    it('stays inside the window when it fits on neither side of its anchor', () => {
      expect(
        placeInViewport(size, {
          left: { after: 900, before: -150 },
          top: { after: 550, before: -40 },
        }),
      ).toEqual({ left: 8, top: 8 });
    });
  });
});
