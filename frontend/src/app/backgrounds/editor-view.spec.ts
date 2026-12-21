import { describe, expect, it } from 'vitest';
import {
  apronOf,
  boardPoint,
  canvasPointOf,
  editorFrame,
  regionOnCanvas,
  viewRegion,
} from './editor-view';
import { FITTED } from '../ui/pan-zoom';

describe("the background editor's view", () => {
  it('has a margin round the map of 15% of its longer side, two squares at least', () => {
    expect(apronOf(2100, 1400)).toBeCloseTo(315, 9);
    expect(apronOf(350, 280)).toBe(140);
  });

  it('shows the map and its margin fitted, widened to the canvas and centered on the map', () => {
    // A map of 30 by 20 squares (2100 by 1400), its margin 315: 2730 by 2030 on a canvas of 1000 by 500.
    const frame = editorFrame(2100, 1400, 1000, 500);
    expect(frame.perPixel).toBeCloseTo(2030 / 500, 9);
    // Centered: the map's middle at the canvas's middle.
    const middle = boardPoint(frame, FITTED, 500, 250);
    expect(middle.x).toBeCloseTo(1050, 9);
    expect(middle.y).toBeCloseTo(700, 9);
    // The top and bottom margins just fit.
    expect(boardPoint(frame, FITTED, 0, 0).y).toBeCloseTo(-315, 9);
  });

  it('finds the board point under a canvas point, and back, as zoomed and moved', () => {
    const frame = editorFrame(2100, 1400, 800, 600);
    const view = { scale: 3, x: -400, y: -250 };
    const board = boardPoint(frame, view, 123, 456);
    const canvas = canvasPointOf(frame, view, board.x, board.y);
    expect(canvas.x).toBeCloseTo(123, 9);
    expect(canvas.y).toBeCloseTo(456, 9);
  });

  it('renders a pixel for each canvas pixel, its corner on a whole number of steps, covering the canvas', () => {
    const frame = editorFrame(2100, 1400, 800, 600);
    const view = { scale: 1.5, x: -37, y: -11 };
    const region = viewRegion(frame, view, 800, 600);
    expect(region.step).toBeCloseTo(frame.perPixel / 1.5, 9);
    expect(region.x0 / region.step).toBeCloseTo(Math.round(region.x0 / region.step), 9);
    const at = regionOnCanvas(frame, view, region);
    expect(at.x).toBeLessThanOrEqual(0);
    expect(at.y).toBeLessThanOrEqual(0);
    expect(at.x + at.width).toBeGreaterThanOrEqual(800);
    expect(at.y + at.height).toBeGreaterThanOrEqual(600);
    // A quick look: four times fewer pixels each way, over the same canvas.
    const quick = viewRegion(frame, view, 800, 600, 4);
    expect(quick.step).toBeCloseTo(region.step * 4, 9);
    expect(quick.columns).toBeLessThanOrEqual(Math.ceil(region.columns / 4) + 1);
  });

  it("never renders finer than the picture's own pixels, zoomed in past full size", () => {
    const frame = editorFrame(700, 700, 1000, 1000);
    // Far in: a board pixel over several canvas pixels.
    const view = { scale: 10, x: -4000, y: -4000 };
    const region = viewRegion(frame, view, 1000, 1000);
    expect(region.step).toBe(1);
    expect(Number.isInteger(region.x0)).toBe(true);
    const at = regionOnCanvas(frame, view, region);
    // Each rendered pixel is drawn larger, the canvas still covered.
    expect(at.width / region.columns).toBeGreaterThan(1);
    expect(at.x + at.width).toBeGreaterThanOrEqual(1000);
  });
});
