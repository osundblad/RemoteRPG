import { describe, expect, it } from 'vitest';
import { fingers, pinchView } from './pinch';

describe('fingers', () => {
  it('gives how far apart two fingers are and the point between them', () => {
    expect(fingers({ x: 0, y: 0 }, { x: 30, y: 40 })).toEqual({
      distance: 50,
      middle: { x: 15, y: 20 },
    });
  });
});

describe('pinchView', () => {
  const start = { distance: 100, boardPoint: { x: 500, y: 300 }, scale: 1 };

  it('zooms by how much farther apart the fingers are, keeping the board point between them', () => {
    const view = pinchView(start, 200, { x: 400, y: 250 }, 0.1, 5);
    expect(view.scale).toBe(2);
    // The board point (500, 300) is still at the screen point between the fingers.
    expect(500 * view.scale + view.x).toBe(400);
    expect(300 * view.scale + view.y).toBe(250);
  });

  it('pans when the fingers move together without spreading', () => {
    const view = pinchView(start, 100, { x: 450, y: 260 }, 0.1, 5);
    expect(view).toEqual({ scale: 1, x: -50, y: -40 });
  });

  it('keeps the zoom within its limits', () => {
    expect(pinchView(start, 10_000, { x: 0, y: 0 }, 0.1, 5).scale).toBe(5);
    expect(pinchView(start, 1, { x: 0, y: 0 }, 0.1, 5).scale).toBe(0.1);
  });

  it('leaves the zoom alone when the pinch began with the fingers on one spot', () => {
    expect(pinchView({ ...start, distance: 0 }, 80, { x: 0, y: 0 }, 0.1, 5).scale).toBe(1);
  });
});
