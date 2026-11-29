import { describe, expect, it } from 'vitest';
import {
  clampedView,
  FITTED,
  MAX_PLAN_ZOOM,
  pannedView,
  pinchedView,
  planFrame,
  planPoint,
  wheeledView,
  zoomedView,
} from './plan-view';
import { rectangle } from './building-design';

/** A canvas 100 pixels across. */
const SIZE = 100;

describe('the view of the building plan', () => {
  it('zooms between fitted and six times the size, moved no further than three squares past the edges', () => {
    // A square is 6.25 pixels fitted: three of them, 18.75.
    expect(clampedView({ scale: 0.5, x: 10, y: -10 }, SIZE)).toEqual({ scale: 1, x: 10, y: -10 });
    expect(clampedView({ scale: 0.5, x: 50, y: -50 }, SIZE)).toEqual({
      scale: 1,
      x: 18.75,
      y: -18.75,
    });
    // Six times: the workspace 600 pixels, three squares 112.5.
    expect(clampedView({ scale: 9, x: -900, y: 200 }, SIZE)).toEqual({
      scale: MAX_PLAN_ZOOM,
      x: 100 - 600 - 112.5,
      y: 112.5,
    });
    expect(MAX_PLAN_ZOOM).toBe(6);
  });

  it('zooms round a point, which stays where it is', () => {
    const view = zoomedView(FITTED, 50, 50, 2, SIZE);
    expect(view).toEqual({ scale: 2, x: -50, y: -50 });
    expect(planPoint(view, 50, 50)).toEqual({ x: 50, y: 50 });
    expect(planPoint(view, 0, 0)).toEqual({ x: 25, y: 25 });
    // Near the edge the workspace is kept on the canvas rather than the point in place.
    expect(zoomedView(FITTED, 0, 100, 2, SIZE)).toEqual({ scale: 2, x: 0, y: -100 });
  });

  it('zooms in with the wheel turned up and out with it turned down, no further than its limits', () => {
    const inward = wheeledView(FITTED, 50, 50, -200, SIZE);
    expect(inward.scale).toBeGreaterThan(1);
    expect(wheeledView(inward, 50, 50, 200, SIZE).scale).toBeCloseTo(1, 9);
    expect(wheeledView(FITTED, 50, 50, -100_000, SIZE).scale).toBe(MAX_PLAN_ZOOM);
    expect(wheeledView(FITTED, 50, 50, 500, SIZE)).toEqual(FITTED);
  });

  it('moves round as far as three squares past the edges of the workspace, fitted too', () => {
    const view = { scale: 2, x: -50, y: -50 };
    expect(pannedView(view, 20, -10, SIZE)).toEqual({ scale: 2, x: -30, y: -60 });
    expect(pannedView(view, 500, -500, SIZE)).toEqual({ scale: 2, x: 37.5, y: -137.5 });
    expect(pannedView(FITTED, 50, 10, SIZE)).toEqual({ scale: 1, x: 18.75, y: 10 });
  });

  it('is what a preview of the design shows, as zoomed and moved', () => {
    // A house in the middle of the 16 squares.
    expect(planFrame(FITTED, SIZE, rectangle(4, 3))).toEqual({
      squares: 16,
      left: -0,
      top: -0,
      x: 8,
      y: 7.5,
    });
    expect(planFrame({ scale: 2, x: -50, y: -100 }, SIZE, rectangle(4, 3))).toEqual({
      squares: 8,
      left: 4,
      top: 8,
      x: 8,
      y: 7.5,
    });
  });

  it('follows a pinch within its limits', () => {
    const start = { distance: 10, boardPoint: { x: 50, y: 50 }, scale: 1 };
    expect(pinchedView(start, 20, { x: 50, y: 50 }, SIZE)).toEqual({ scale: 2, x: -50, y: -50 });
    expect(pinchedView(start, 100, { x: 50, y: 50 }, SIZE).scale).toBe(MAX_PLAN_ZOOM);
    expect(pinchedView(start, 5, { x: 50, y: 50 }, SIZE)).toEqual(FITTED);
  });
});
