import { describe, expect, it } from 'vitest';
import { BagShape, fillBag } from './cloth-bag';

const sack = (open: boolean, seed = 1): BagShape =>
  fillBag({ width: 1.5, height: 1.4, fill: 1, standing: { open }, seed });
const SEEDS = [0, 1, 2, 3, 4, 5];

/** The ring of points round the sack at a share of the way down its cloth. */
function ring(shape: BagShape, v: number) {
  const j = Math.round(v * (shape.rows - 1));
  return [shape.top, shape.bottom].flatMap((sheet) =>
    Array.from({ length: shape.cols }, (_, i) => {
      const at = (j * shape.cols + i) * 3;
      return { x: sheet[at], y: sheet[at + 1], z: sheet[at + 2] };
    }),
  );
}
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
/** How wide a ring is, on average, about its own middle, and how high it lies. */
function measure(points: { x: number; y: number; z: number }[]) {
  const x = mean(points.map((p) => p.x));
  const y = mean(points.map((p) => p.y));
  return {
    r: mean(points.map((p) => Math.hypot(p.x - x, p.y - y))),
    z: mean(points.map((p) => p.z)),
  };
}

describe('a standing sack', () => {
  it.each([true, false])('is the same for the same seed, its halves joined (open: %s)', (open) => {
    expect(sack(open).top).toEqual(sack(open).top);
    expect(sack(open, 2).top).not.toEqual(sack(open).top);
    for (const seed of SEEDS) {
      const shape = sack(open, seed);
      for (let j = 0; j < shape.rows; j++) {
        for (const i of [0, shape.cols - 1]) {
          const at = (j * shape.cols + i) * 3;
          for (let k = 0; k < 3; k++) {
            expect(shape.top[at + k]).toBeCloseTo(shape.bottom[at + k], 5);
          }
        }
      }
    }
  });

  it.each([true, false])('stands on the floor, its extent about its middle (open: %s)', (open) => {
    for (const seed of SEEDS) {
      const shape = sack(open, seed);
      const all = [...shape.top, ...shape.bottom];
      const of = (k: number) => all.filter((_, at) => at % 3 === k);
      expect(Math.min(...of(2))).toBeCloseTo(0, 10);
      expect(Math.max(...of(2))).toBeCloseTo(shape.tall, 5);
      expect(shape.tall).toBeGreaterThan(0.6);
      expect(Math.max(...of(0))).toBeCloseTo(shape.halfWidth, 5);
      expect(Math.min(...of(0))).toBeCloseTo(-shape.halfWidth, 5);
      expect(Math.max(...of(1))).toBeCloseTo(shape.halfHeight, 5);
      expect(Math.min(...of(1))).toBeCloseTo(-shape.halfHeight, 5);
      // About as deep as wide.
      expect(shape.halfHeight / shape.halfWidth).toBeGreaterThan(0.75);
      expect(shape.halfHeight / shape.halfWidth).toBeLessThan(1.2);
    }
  });

  it('is closed when tied: its ruff over a narrow neck, the cord standing out, then broad shoulders', () => {
    for (const seed of SEEDS) {
      const shape = sack(false, seed);
      expect(shape.contents).toBeNull();
      const ruff = measure(ring(shape, 0.1));
      const neck = measure(ring(shape, shape.tie! - 0.06));
      const cord = measure(ring(shape, shape.tie!));
      const body = measure(ring(shape, 0.7));
      expect(ruff.r).toBeGreaterThan(neck.r);
      expect(cord.r).toBeGreaterThan(neck.r + 0.02);
      expect(body.r).toBeGreaterThan(cord.r * 2);
      expect(ruff.z).toBeGreaterThan(cord.z);
      expect(cord.z).toBeGreaterThan(body.z);
      // No hole in the middle.
      expect(measure(ring(shape, 0)).r).toBeLessThan(1e-6);
    }
  });

  it('has folds at its shoulders that are gone further down', () => {
    const unevenness = (shape: BagShape, v: number) => {
      const z = ring(shape, v).map((p) => p.z);
      return Math.max(...z) - Math.min(...z);
    };
    for (const seed of SEEDS) {
      const shape = sack(false, seed);
      expect(unevenness(shape, 0.32)).toBeGreaterThan(unevenness(shape, 0.8) * 1.5);
    }
  });

  it('is open when said to be: grain from the middle, its rim rolled above it', () => {
    for (const seed of SEEDS) {
      const shape = sack(true, seed);
      expect(shape.tie).toBeNull();
      expect(shape.contents).toBeCloseTo(0.3);
      const middle = measure(ring(shape, 0));
      const edge = measure(ring(shape, shape.contents!));
      const rim = measure(ring(shape, 0.5));
      expect(middle.r).toBeLessThan(1e-6);
      // Heaped a little, and lower than the rim at its edge.
      expect(middle.z).toBeGreaterThan(edge.z);
      expect(rim.z).toBeGreaterThan(edge.z + 0.02);
      expect(rim.r).toBeGreaterThan(edge.r);
    }
  });
});
