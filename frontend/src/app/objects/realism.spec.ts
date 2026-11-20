import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { drawLayered, mottle, softInk, withCastShadow } from './realism';

describe('realism', () => {
  it('makes a soft ink of the colour, partly see-through', () => {
    expect(softInk('#102030')).toBe('rgba(16, 32, 48, 0.4)');
    expect(softInk('#102030', 0.7)).toBe('rgba(16, 32, 48, 0.7)');
  });

  it('casts a soft shadow to the bottom right while drawing, and then puts things back', () => {
    const { ctx, calls } = recordingContext(100, 100);
    let drawn = false;
    withCastShadow(ctx, 10, () => {
      drawn = true;
      expect(ctx.shadowOffsetX).toBeGreaterThan(0);
      expect(ctx.shadowOffsetY).toBeGreaterThan(ctx.shadowOffsetX);
      expect(ctx.shadowBlur).toBeGreaterThan(0);
      expect(String(ctx.shadowColor)).toMatch(/^rgba\(20, 28, 40, 0\.45/);
    });
    expect(drawn).toBe(true);
    const names = calls.map((c) => c.name);
    expect(names[0]).toBe('save');
    expect(names.at(-1)).toBe('restore');
  });

  it('draws no texture where there is no offscreen canvas', () => {
    const { ctx, calls } = recordingContext(100, 100);
    mottle(ctx, 0, 0, 100, 100, 1, { scale: 10 });
    expect(calls).toEqual([]);
  });

  it('draws a layer straight onto the picture where there is no offscreen canvas', () => {
    const { ctx, calls } = recordingContext(100, 100);
    drawLayered(ctx, 5, (layer) => {
      expect(layer).toBe(ctx);
      layer.fillRect(0, 0, 10, 10);
    });
    expect(calls.map((c) => c.name)).toEqual(['fillRect']);
  });
});
