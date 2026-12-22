import { describe, expect, it } from 'vitest';
import { BagCut, BagShape, fillBag, mostVolume } from './cloth-bag';

const pillow = (more: Partial<BagCut> = {}): BagCut => ({
  width: 1.8,
  height: 1,
  fill: 1,
  loose: 0.2,
  stiff: 0.2,
  seed: 1,
  ...more,
});
const sack = (more: Partial<BagCut> = {}): BagCut => ({
  width: 1,
  height: 1.6,
  fill: 1,
  heavy: 0.5,
  tied: 0.16,
  seed: 2,
  ...more,
});

/** The bags filled, each once however many tests look at it: filling one takes a while. */
const filledBefore = new Map<string, BagShape>();
function filled(cut: BagCut): BagShape {
  const key = JSON.stringify(cut);
  const shape = filledBefore.get(key) ?? fillBag(cut);
  filledBefore.set(key, shape);
  return shape;
}

/** The point of a sheet in a column and a row, given as shares of them. */
function at(shape: BagShape, u: number, v: number, sheet: 'top' | 'bottom' = 'top') {
  const i = Math.round(u * (shape.cols - 1));
  const j = Math.round(v * (shape.rows - 1));
  const [x, y, z] = shape[sheet].subarray((j * shape.cols + i) * 3, (j * shape.cols + i) * 3 + 3);
  return { x, y, z };
}

/** How wide a row of the bag is, across both sheets. */
function widthOf(shape: BagShape, v: number): number {
  const xs = [0, 1].flatMap((sheet) =>
    Array.from({ length: shape.cols }, (_, i) =>
      at(shape, i / (shape.cols - 1), v, sheet ? 'bottom' : 'top'),
    ).map((p) => p.x),
  );
  return Math.max(...xs) - Math.min(...xs);
}

describe('the most a bag holds', () => {
  it('is what the paper bag formula says, whichever side is the longer', () => {
    expect(mostVolume(1, 1)).toBeCloseTo(0.19, 2);
    expect(mostVolume(1, 2)).toBeCloseTo(mostVolume(2, 1), 10);
    expect(mostVolume(2, 2)).toBeCloseTo(8 * mostVolume(1, 1), 10);
  });
});

describe('a stuffed bag', () => {
  it('is the same for the same cut, and another for another seed', () => {
    expect(fillBag(pillow()).top).toEqual(filled(pillow()).top);
    expect(filled(pillow({ seed: 9 })).top).not.toEqual(filled(pillow()).top);
  });

  it('is sewn together along its edge, its upper sheet above its lower one', () => {
    const shape = filled(pillow());
    for (const t of [0, 0.3, 0.7, 1]) {
      for (const [u, v] of [
        [t, 0],
        [t, 1],
        [0, t],
        [1, t],
      ]) {
        expect(at(shape, u, v)).toEqual(at(shape, u, v, 'bottom'));
      }
    }
    expect(at(shape, 0.5, 0.5).z).toBeGreaterThan(at(shape, 0.5, 0.5, 'bottom').z + 0.1);
  });

  it('has its sides drawn in between its corners, which stay behind as points', () => {
    for (const seed of [1, 2, 3]) {
      const shape = filled(pillow({ seed }));
      for (const u of [0, 1]) {
        const corners = (Math.abs(at(shape, u, 0).x) + Math.abs(at(shape, u, 1).x)) / 2;
        expect(corners - Math.abs(at(shape, u, 0.5).x)).toBeGreaterThan(0.02);
      }
      for (const v of [0, 1]) {
        const corners = (Math.abs(at(shape, 0, v).y) + Math.abs(at(shape, 1, v).y)) / 2;
        expect(corners - Math.abs(at(shape, 0.5, v).y)).toBeGreaterThan(0.02);
      }
    }
  });

  it('is rounded all the way over, not a slab: it goes on rising from its edge to its middle', () => {
    const shape = filled(pillow({ loose: 0 }));
    const heights = [0, 0.12, 0.3, 0.5].map((v) => at(shape, 0.5, v).z);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    // A third of the way in, where a slab has reached its top, it still has a way to go.
    expect(heights[3] - heights[2]).toBeGreaterThan(0.06 * shape.tall);
  });

  it('is taller the fuller, and flatter and wider the heavier its filling', () => {
    const tall = (more: Partial<BagCut>) => filled(pillow(more)).tall;
    expect(tall({ fill: 1 })).toBeGreaterThan(tall({ fill: 0.75 }) + 0.02);
    expect(tall({ fill: 0.75 })).toBeGreaterThan(tall({ fill: 0.5 }) + 0.02);
    expect(filled(sack({ heavy: 1, tied: undefined })).tall).toBeLessThan(
      filled(sack({ heavy: 0, tied: undefined })).tall,
    );
  });

  it('is of cloth, which bends but hardly stretches', () => {
    const cut = pillow({ loose: 0, fill: 1 });
    const shape = filled(cut);
    const stretched: number[] = [];
    for (let j = 1; j < shape.rows - 1; j++) {
      for (let i = 1; i < shape.cols - 2; i++) {
        const a = (j * shape.cols + i) * 3;
        const far = Math.hypot(
          shape.top[a + 3] - shape.top[a],
          shape.top[a + 4] - shape.top[a + 1],
          shape.top[a + 5] - shape.top[a + 2],
        );
        stretched.push(far / (cut.width / (shape.cols - 1)));
      }
    }
    stretched.sort((a, b) => a - b);
    expect(stretched[Math.floor(stretched.length * 0.95)]).toBeLessThan(1.1);
    expect(stretched[Math.floor(stretched.length * 0.05)]).toBeGreaterThan(0.85);
  });

  it('lies on the floor, its middle within its extent', () => {
    for (const cut of [pillow(), sack(), pillow({ round: true, width: 1 })]) {
      const shape = filled(cut);
      const all = [...shape.top, ...shape.bottom];
      const of = (k: number) => all.filter((_, i) => i % 3 === k);
      expect(Math.min(...of(2))).toBeGreaterThanOrEqual(0);
      expect(Math.min(...of(2))).toBeLessThan(0.02);
      expect(Math.max(...of(2))).toBeLessThanOrEqual(shape.tall + 1e-6);
      // Smoothed last, it may lie a hair within the extent, never past it.
      expect(Math.max(...of(0))).toBeCloseTo(shape.halfWidth, 5);
      expect(Math.min(...of(0))).toBeCloseTo(-shape.halfWidth, 5);
      expect(Math.max(...of(1))).toBeCloseTo(shape.halfHeight, 5);
      expect(Math.min(...of(1))).toBeCloseTo(-shape.halfHeight, 5);
    }
  });

  it('is a disc when cut round', () => {
    const shape = filled(pillow({ width: 1, round: true, loose: 0 }));
    const far: number[] = [];
    for (let i = 0; i < shape.cols; i++) {
      const p = at(shape, i / (shape.cols - 1), 0);
      far.push(Math.hypot(p.x, p.y));
    }
    expect(Math.min(...far)).toBeGreaterThan(Math.max(...far) * 0.8);
    // Its corners are no further out than the middles of its sides, unlike a square one's.
    const corner = at(shape, 0, 0);
    expect(Math.hypot(corner.x, corner.y)).toBeLessThan(shape.halfWidth * 1.12);
  });

  it('is drawn down in its middle by a button, and pressed in by a head', () => {
    const plain = filled(pillow({ width: 1 }));
    const buttoned = filled(pillow({ width: 1, button: true }));
    expect(at(buttoned, 0.5, 0.5).z).toBeLessThan(at(plain, 0.5, 0.5).z - 0.1);
    expect(at(buttoned, 0.25, 0.25).z).toBeGreaterThan(at(buttoned, 0.5, 0.5).z + 0.05);
    const dent = { x: 0.4, y: 0.5, radius: 0.22, depth: 0.5 };
    const slept = filled(pillow({ dent }));
    expect(at(slept, 0.4, 0.5).z).toBeLessThan(at(filled(pillow()), 0.4, 0.5).z - 0.04);
  });
});

describe('a tied sack', () => {
  it('is narrow at its cord, wider in its ruff past it and widest in its body', () => {
    for (const seed of [1, 2, 3]) {
      const shape = filled(sack({ seed }));
      const neck = widthOf(shape, shape.tie!);
      expect(shape.tie).toBeCloseTo(0.16, 1);
      expect(neck).toBeLessThan(0.3);
      expect(widthOf(shape, 0)).toBeGreaterThan(neck * 1.3);
      expect(widthOf(shape, 0.6)).toBeGreaterThan(neck * 2.5);
    }
  });

  it('is open at its ruff, its sheets apart, and sewn at its other end', () => {
    const shape = filled(sack());
    const apart = (v: number) => {
      const a = at(shape, 0.5, v);
      const b = at(shape, 0.5, v, 'bottom');
      return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    };
    expect(apart(0)).toBeGreaterThan(0.02);
    expect(apart(1)).toBe(0);
    expect(filled(sack({ tied: undefined })).tie).toBeNull();
  });
});

describe('a mat rolled up', () => {
  it('is round, as long as it is cut, and drawn in by its straps', () => {
    const roll = filled({
      width: 6,
      height: 1,
      fill: 1,
      rolled: { straps: [0.3, 0.7] },
      seed: 1,
    });
    expect(roll.halfWidth).toBe(3);
    expect(roll.tall).toBeGreaterThan(0.7);
    const across = (u: number) => at(roll, u, 1).y - at(roll, u, 0).y;
    expect(across(0.3)).toBeLessThan(across(0.5) - 0.05);
    expect(across(0.7)).toBeLessThan(across(0.5) - 0.05);
    // Rounded over, rising from its sides to its top.
    expect(at(roll, 0.5, 0.5).z).toBeGreaterThan(at(roll, 0.5, 0.2).z);
    expect(at(roll, 0.5, 0.2).z).toBeGreaterThan(at(roll, 0.5, 0).z);
  });
});
