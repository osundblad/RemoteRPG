import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  addPerlinSlope,
  between,
  cellular,
  cellular3,
  fbm,
  hash,
  newSeed,
  perlin,
  perlin3,
  pickOne,
  random,
  Slope,
  unitHash,
  warp,
  wholeBetween,
} from './noise';

describe('newSeed', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is a whole number from 0 up to below 2 to the 32nd', () => {
    vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.999999999);
    expect(newSeed()).toBe(0);
    const last = newSeed();
    expect(Number.isInteger(last)).toBe(true);
    expect(last).toBeLessThan(2 ** 32);
    expect(last).toBeGreaterThan(2 ** 32 - 10);
  });
});

describe('random', () => {
  it('gives the same numbers for the same seed, in [0, 1), and others for another seed', () => {
    const a = random(42);
    const b = random(42);
    const first = Array.from({ length: 100 }, () => a());

    expect(Array.from({ length: 100 }, () => b())).toEqual(first);
    expect(first.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(random(43)()).not.toBe(first[0]);
  });

  it('spreads its numbers over the whole range', () => {
    const rand = random(7);
    const numbers = Array.from({ length: 2000 }, () => rand());
    const mean = numbers.reduce((a, b) => a + b, 0) / numbers.length;

    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
    expect(Math.min(...numbers)).toBeLessThan(0.01);
    expect(Math.max(...numbers)).toBeGreaterThan(0.99);
  });

  it('picks numbers and whole numbers within the bounds', () => {
    const rand = random(1);
    for (let i = 0; i < 200; i++) {
      const n = between(rand, 2, 5);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThan(5);
      const w = wholeBetween(rand, 3, 6);
      expect(Number.isInteger(w) && w >= 3 && w <= 6).toBe(true);
    }
  });
});

describe('perlin', () => {
  it('is the same for the same point and seed, within [-1, 1], and zero on the lattice', () => {
    expect(perlin(3.3, 7.1, 1, 5)).toBe(perlin(3.3, 7.1, 1, 5));
    expect(perlin(3, 7, 1, 5)).toBe(0);
    for (let i = 0; i < 500; i++) {
      const n = perlin(i * 0.37, i * 0.53, 2, 9);
      expect(n).toBeGreaterThanOrEqual(-1);
      expect(n).toBeLessThanOrEqual(1);
    }
  });

  it('changes smoothly over a short step, and differs between seeds', () => {
    const here = perlin(10.4, 3.7, 4, 1);
    expect(Math.abs(perlin(10.41, 3.7, 4, 1) - here)).toBeLessThan(0.02);
    const values = Array.from({ length: 50 }, (_, i) => perlin(i * 0.71, 0.5, 1, 2));
    const others = Array.from({ length: 50 }, (_, i) => perlin(i * 0.71, 0.5, 1, 3));
    expect(values).not.toEqual(others);
  });

  it('hashes neighboring lattice points and seeds differently', () => {
    const hashes = new Set([hash(0, 0, 1), hash(1, 0, 1), hash(0, 1, 1), hash(0, 0, 2)]);
    expect(hashes.size).toBe(4);
  });
});

describe('addPerlinSlope', () => {
  it.each([0, 1120])('adds the noise of perlin and how steeply it rises (period %i)', (period) => {
    const tiny = 1e-4;
    const noise = (x: number, y: number) => perlin(x, y, 40, 7, period);
    for (let i = 0; i < 200; i++) {
      const x = i * 13.37 - 900;
      const y = i * 7.91 - 400;
      const out: Slope = { value: 10, dx: 20, dy: 30 };
      addPerlinSlope(x, y, 40, 7, period, 3, out);
      expect(out.value).toBeCloseTo(10 + 3 * noise(x, y), 9);
      const riseX = (noise(x + tiny, y) - noise(x - tiny, y)) / (2 * tiny);
      const riseY = (noise(x, y + tiny) - noise(x, y - tiny)) / (2 * tiny);
      expect(out.dx).toBeCloseTo(20 + 3 * riseX, 5);
      expect(out.dy).toBeCloseTo(30 + 3 * riseY, 5);
    }
  });
});

describe('fbm and warp', () => {
  it('stays within about [-1, 1] and is deterministic', () => {
    for (let i = 0; i < 300; i++) {
      const n = fbm(i * 0.13, i * 0.29, 1, 4);
      expect(Math.abs(n)).toBeLessThanOrEqual(1);
    }
    expect(fbm(0.3, 0.6, 1, 4)).toBe(fbm(0.3, 0.6, 1, 4));
  });

  it('moves a point by at most the strength in each direction', () => {
    for (let i = 0; i < 100; i++) {
      const p = warp(i * 0.3, i * 0.2, 1, 0.5, 3);
      expect(Math.abs(p.x - i * 0.3)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(p.y - i * 0.2)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('cellular', () => {
  it('is deterministic, with the nearest distance never above the second nearest', () => {
    expect(cellular(12.5, 40.25, 10, 3)).toEqual(cellular(12.5, 40.25, 10, 3));
    for (let i = 0; i < 300; i++) {
      const c = cellular(i * 3.7, i * 1.9, 10, 3);
      expect(c.f1).toBeGreaterThanOrEqual(0);
      expect(c.f1).toBeLessThanOrEqual(c.f2);
    }
  });

  it('gives one cell to the points around a feature point, and another cell further away', () => {
    const center = cellular(55, 55, 10, 0, 0);
    expect(cellular(53, 57, 10, 0, 0)).toMatchObject({ cellX: center.cellX, cellY: center.cellY });
    expect(cellular(75, 55, 10, 0, 0).cellX).not.toBe(center.cellX);
  });

  it('names the second nearest cell: the neighbor across the nearest border', () => {
    // Without jitter the feature points sit on the cell centers: just right of a center, the next cell right is second.
    const c = cellular(56, 55, 10, 7, 0);
    expect(c).toMatchObject({ cellX: 5, cellY: 5, cell2X: 6, cell2Y: 5 });
    for (let i = 0; i < 300; i++) {
      const d = cellular(i * 3.7, i * 1.9, 10, 3);
      expect([d.cell2X, d.cell2Y]).not.toEqual([d.cellX, d.cellY]);
      expect(Math.abs(d.cell2X - d.cellX)).toBeLessThanOrEqual(2);
      expect(Math.abs(d.cell2Y - d.cellY)).toBeLessThanOrEqual(2);
    }
  });

  it('lays the feature points on the cell centers without jitter', () => {
    const c = cellular(55, 55, 10, 7, 0);
    expect(c.f1).toBeCloseTo(0);
    expect(c.f2).toBeCloseTo(1);
    expect(c).toMatchObject({ cellX: 5, cellY: 5 });
  });
});

describe('perlin3', () => {
  it('is the same for the same point and seed, and nothing on the lattice', () => {
    expect(perlin3(1.3, 2.7, -0.4, 5)).toBe(perlin3(1.3, 2.7, -0.4, 5));
    expect(perlin3(1.3, 2.7, -0.4, 5)).not.toBe(perlin3(1.3, 2.7, -0.4, 6));
    expect(perlin3(2, -3, 4, 9)).toBe(0);
  });

  it('stays within [-1, 1], varies, and changes smoothly', () => {
    const rand = random(3);
    const values = Array.from({ length: 2000 }, () =>
      perlin3(rand() * 20 - 10, rand() * 20 - 10, rand() * 20 - 10, 1),
    );
    expect(Math.min(...values)).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.8);
    for (let i = 0; i < 100; i++) {
      const [x, y, z] = [rand() * 10, rand() * 10, rand() * 10];
      expect(Math.abs(perlin3(x, y, z, 2) - perlin3(x + 0.001, y, z, 2))).toBeLessThan(0.01);
    }
  });
});

describe('cellular3', () => {
  it('is deterministic, with the nearest distance never above the second nearest', () => {
    const rand = random(5);
    for (let i = 0; i < 300; i++) {
      const [x, y, z] = [rand() * 20 - 10, rand() * 20 - 10, rand() * 20 - 10];
      const at = cellular3(x, y, z, 7);
      expect(cellular3(x, y, z, 7)).toEqual(at);
      expect(at.f1).toBeLessThanOrEqual(at.f2);
      expect(Math.hypot(...at.toward)).toBeCloseTo(at.f1, 9);
    }
    expect(cellular3(1.2, 3.4, 5.6, 7)).not.toEqual(cellular3(1.2, 3.4, 5.6, 8));
  });

  it('gives one number to the points around a feature point, and others to other cells', () => {
    const at = cellular3(1.2, 3.4, -5.6, 7);
    const point = [1.2 + at.toward[0], 3.4 + at.toward[1], -5.6 + at.toward[2]] as const;
    const middle = cellular3(...point, 7);
    expect(middle.f1).toBeCloseTo(0, 9);
    expect(middle.cell).toBe(at.cell);
    expect(cellular3(point[0] + 0.01, point[1], point[2] - 0.01, 7).cell).toBe(at.cell);
    const cells = new Set(
      Array.from({ length: 50 }, (_, i) => cellular3(i + 0.5, 0.5, i * 2 + 0.5, 7).cell),
    );
    expect(cells.size).toBeGreaterThan(45);
  });

  it('lays the feature points on the cell centers without jitter', () => {
    expect(cellular3(4.5, -2.5, 0.5, 3, 0).f1).toBeCloseTo(0, 9);
  });
});

describe('unitHash and pickOne', () => {
  it('give a lattice point and seed a number from 0 to 1, the same each time', () => {
    expect(unitHash(3, -7, 11)).toBe(hash(3, -7, 11) / 4294967296);
    const all = Array.from({ length: 200 }, (_, i) => unitHash(i, i * 3, 5));
    expect(all.every((u) => u >= 0 && u < 1)).toBe(true);
    expect(new Set(all).size).toBe(200);
  });

  it('pick each of a list as likely, as the random numbers fall', () => {
    const rand = random(9);
    const counts = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 3000; i++) {
      counts[pickOne(rand, ['a', 'b', 'c'] as const)]++;
    }
    expect(Object.values(counts).every((n) => n > 900 && n < 1100)).toBe(true);
    expect(pickOne(() => 0, ['first', 'last'])).toBe('first');
    expect(pickOne(() => 0.999, ['first', 'last'])).toBe('last');
  });
});
