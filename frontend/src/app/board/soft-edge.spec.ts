import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { MAX_SOFT_MASK, paintSoftShape, softMask } from './soft-edge';

const SQUARE = [0, 0, 100, 0, 100, 100, 0, 100];

describe('a soft edge', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is taken away from the shape along its edge, less and less up to its width', () => {
    const { ctx, calls } = recordingContext(1, 1);
    paintSoftShape(ctx, SQUARE, 30);

    const names = calls.map((c) => c.name);
    expect(names.indexOf('fill')).toBeLessThan(names.indexOf('set globalCompositeOperation'));
    expect(calls.find((c) => c.name === 'set globalCompositeOperation')?.args).toEqual([
      'destination-out',
    ]);
    const widths = calls.filter((c) => c.name === 'set lineWidth').map((c) => c.args[0] as number);
    // As wide as the fade on either side of the edge at first, then narrower and narrower.
    expect(widths[0]).toBe(60);
    expect([...widths].sort((a, b) => b - a)).toEqual(widths);

    // What is left at a distance from the edge: every line at least that wide has taken its part.
    const taken = calls.filter((c) => c.name === 'set globalAlpha').map((c) => c.args[0] as number);
    const left = (distance: number) =>
      widths.reduce((all, width, i) => (width / 2 >= distance ? all * (1 - taken[i]) : all), 1);
    expect(left(0)).toBeLessThan(0.01);
    expect(left(15)).toBeCloseTo(0.5, 1);
    expect(left(29)).toBeGreaterThan(0.95);
    expect(left(31)).toBe(1);
  });

  it('is a picture of the shape’s box, no larger than it need be', () => {
    const { ctx, calls } = recordingContext(1, 1);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);

    const small = softMask([70, 140, 170, 140, 170, 200], 10)!;
    expect(small).toMatchObject({ left: 70, top: 140, scale: 1 });
    expect([small.canvas.width, small.canvas.height]).toEqual([100, 60]);
    expect(calls.find((c) => c.name === 'translate')?.args).toEqual([-70, -140]);

    const large = softMask([0, 0, 4096, 0, 4096, 2048], 10)!;
    expect([large.canvas.width, large.canvas.height]).toEqual([MAX_SOFT_MASK, MAX_SOFT_MASK / 2]);
    expect(large.scale).toBe(0.25);
  });

  it('is none without a canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(softMask(SQUARE, 10)).toBeNull();
  });
});
