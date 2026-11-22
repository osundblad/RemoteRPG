import { describe, expect, it } from 'vitest';
import { PX_PER_SQUARE } from './object-generator';
import { plankCount, TABLES } from './tables';
import { recordingContext } from '../../testing/recording-context';

const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

describe('table planks', () => {
  /** A top wide enough that rounding to whole planks hardly moves the width they get. */
  const breadth = 8 * PX_PER_SQUARE;
  const widths = SEEDS.map((seed) => breadth / plankCount(breadth, seed) / PX_PER_SQUARE);

  it('are between half the old width and the old width, a third of a square', () => {
    for (const width of widths) {
      expect(width).toBeGreaterThanOrEqual(0.33 / 2 - 0.005);
      expect(width).toBeLessThanOrEqual(0.33 + 0.01);
    }
  });

  it('get a new width with each new design, over the whole range', () => {
    expect(Math.min(...widths)).toBeLessThan(0.19);
    expect(Math.max(...widths)).toBeGreaterThan(0.3);
    expect(new Set(widths).size).toBeGreaterThan(10);
  });

  it('keep the same width for the same design', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      expect(plankCount(breadth, seed)).toBe(plankCount(breadth, seed));
    }
  });

  it('are at least two on a narrow top', () => {
    for (const seed of SEEDS) {
      expect(plankCount(PX_PER_SQUARE * 0.2, seed)).toBe(2);
    }
  });

  it('are drawn as many as the design picks', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const settings = { ...TABLES.defaults, width: 3, height: 2 };
      const w = 3 * PX_PER_SQUARE;
      const h = 2 * PX_PER_SQUARE;
      const { ctx, calls } = recordingContext(w, h);
      TABLES.draw(ctx, settings, seed);
      // Each plank is a rectangle the table's length, running along its longer side.
      const planks = calls.filter(
        (c) => c.name === 'fillRect' && c.args[2] === w && (c.args[3] as number) < h,
      );
      expect(planks).toHaveLength(plankCount(h, seed));
    }
  });
});
