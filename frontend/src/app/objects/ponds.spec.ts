import { describe, expect, it } from 'vitest';
import { random } from './noise';
import { PX_PER_SQUARE } from './object-generator';
import { LIQUIDS, placeStones, Pool, PONDS } from './ponds';
import { pathPoints, recordingContext } from '../../testing/recording-context';
import { shore } from './shapes';

/** A pond's layout, as the generator makes it, to place its stones on. */
function pool(seed: number, width = 4, height = 3): Pool {
  const w = width * PX_PER_SQUARE;
  const h = height * PX_PER_SQUARE;
  const size = Math.min(w, h);
  const rand = random(seed);
  const margin = size * 0.15;
  const outline = shore(w / 2, h / 2, w / 2 - margin, h / 2 - margin, seed, rand, 0.6);
  const { ctx } = recordingContext(w, h);
  return { ctx, w, h, size, outline, liquid: LIQUIDS['water'], seed, rand, ink: 2, detail: 2 };
}

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 1);

describe('pond stones', () => {
  it('stay inside the picture, their shadows too, at every size', () => {
    for (const [width, height] of [
      [1, 1],
      [4, 3],
      [20, 2],
    ]) {
      for (const seed of SEEDS.slice(0, 10)) {
        const p = pool(seed, width, height);
        for (const s of placeStones(p)) {
          expect(s.x - s.r).toBeGreaterThanOrEqual(0);
          expect(s.y - s.r).toBeGreaterThanOrEqual(0);
          expect(s.x + s.r * 1.4).toBeLessThanOrEqual(p.w + 0.001);
          expect(s.y + s.r * 1.4).toBeLessThanOrEqual(p.h + 0.001);
        }
      }
    }
  });

  it('vary in size, mostly small with a few big ones', () => {
    const sizes = SEEDS.flatMap((seed) =>
      placeStones(pool(seed))
        .filter((s) => !s.wet)
        .map((s) => s.r),
    );
    const size = 3 * PX_PER_SQUARE;
    const small = sizes.filter((r) => r < size * 0.03).length;
    const big = sizes.filter((r) => r > size * 0.055).length;
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(3);
    expect(small).toBeGreaterThan(big * 2);
    expect(big).toBeGreaterThan(0);
  });

  it('now and then lie in the water, one to three of them, larger ones', () => {
    const wet = SEEDS.map((seed) => placeStones(pool(seed)).filter((s) => s.wet));
    expect(wet.some((w) => w.length === 0)).toBe(true);
    expect(wet.some((w) => w.length > 0)).toBe(true);
    expect(Math.max(...wet.map((w) => w.length))).toBeLessThanOrEqual(3);
    // Those in the water are the larger stones, on the whole.
    const mean = (rs: number[]) => rs.reduce((t, r) => t + r, 0) / rs.length;
    const dry = SEEDS.flatMap((seed) =>
      placeStones(pool(seed))
        .filter((s) => !s.wet)
        .map((s) => s.r),
    );
    expect(mean(wet.flat().map((s) => s.r))).toBeGreaterThan(mean(dry) * 1.5);
  });

  it('are the same for the same seed', () => {
    expect(placeStones(pool(5))).toEqual(placeStones(pool(5)));
  });
});

describe('pond levels of detail', () => {
  const draw = (detail: number) => {
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    PONDS.draw(ctx, { ...PONDS.defaults, detail }, 9);
    return calls;
  };

  it('has two, the second (the default) drawn with soft shadows, the first inked', () => {
    expect(PONDS.detailLevels).toBe(2);
    const simple = draw(1);
    const detailed = draw(2);
    expect(simple).not.toEqual(detailed);
    const shadows = (calls: { name: string }[]) =>
      calls.filter((c) => c.name === 'set shadowBlur').length;
    expect(shadows(simple)).toBe(0);
    expect(shadows(detailed)).toBeGreaterThan(0);
    const { ctx, calls } = recordingContext(4 * PX_PER_SQUARE, 3 * PX_PER_SQUARE);
    PONDS.draw(ctx, PONDS.defaults, 9);
    expect(calls).toEqual(detailed);
  });
});

describe('ponds at every size', () => {
  it('draw everything, cracks and reeds too, within the picture', () => {
    for (const liquid of Object.keys(LIQUIDS)) {
      for (const shape of ['smooth', 'natural', 'ragged']) {
        for (const [width, height] of [
          [1, 1],
          [4, 3],
          [20, 2],
          [2, 20],
        ]) {
          for (const detail of [1, 2]) {
            const w = width * PX_PER_SQUARE;
            const h = height * PX_PER_SQUARE;
            const { ctx, calls } = recordingContext(w, h);
            PONDS.draw(ctx, { ...PONDS.defaults, liquid, shape, width, height, detail }, 11);
            const off = pathPoints(calls).filter(
              (p) => p.x < -1 || p.x > w + 1 || p.y < -1 || p.y > h + 1,
            );
            expect(off, `${liquid} ${shape} ${width}×${height} level ${detail}`).toEqual([]);
          }
        }
      }
    }
  });
});
