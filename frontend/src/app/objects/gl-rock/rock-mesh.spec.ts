import { describe, expect, it } from 'vitest';
import { DEFAULT_SHAPE, makeRock, RockShape, Vec3, vertexNormals } from './rock-mesh';

const smooth: RockShape = { ...DEFAULT_SHAPE, scrapeCount: 0, noiseStrength: 0 };

describe('making a rock', () => {
  it('makes the same rock for the same shape and seed, and another for another seed', () => {
    const rock = makeRock(DEFAULT_SHAPE, 4);
    expect(makeRock(DEFAULT_SHAPE, 4)).toEqual(rock);
    expect(makeRock(DEFAULT_SHAPE, 5).positions).not.toEqual(rock.positions);
    expect(rock.positions.flat().every(Number.isFinite)).toBe(true);
    // gl-rock's sphere: 19 rings of 20, and the two poles; two triangles a quad, and the poles' fans.
    expect(rock.positions).toHaveLength(19 * 20 + 2);
    expect(rock.cells).toHaveLength(18 * 20 * 2 + 2 * 20);
  });

  it('is the sphere, stretched along its axes, when nothing is scraped and there is no noise', () => {
    const rock = makeRock({ ...smooth, scale: [2, 1, 1.5] }, 1);
    for (const [x, y, z] of rock.positions) {
      expect(Math.hypot(x / 2, y, z / 1.5)).toBeCloseTo(1, 9);
    }
    // The normals point outwards and are of length 1.
    rock.normals.forEach((n, i) => {
      expect(Math.hypot(...n)).toBeCloseTo(1, 9);
      const p = rock.positions[i];
      expect(n[0] * p[0] + n[1] * p[1] + n[2] * p[2]).toBeGreaterThan(0);
    });
  });

  it('scrapes spots flat: many points come to lie on one plane, inside the sphere', () => {
    const rock = makeRock({ ...smooth, scrapeCount: 1, scrapeStrength: 0.3, scrapeRadius: 0.4 }, 7);
    const inside = rock.positions.filter((p) => Math.hypot(...p) < 0.999);
    expect(inside.length).toBeGreaterThan(5);
    // They share one plane: their mean, and the normal of three of them, fit all.
    const [a, b, c] = inside;
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: Vec3 = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const length = Math.hypot(...n);
    for (const p of inside) {
      const off = ((p[0] - a[0]) * n[0] + (p[1] - a[1]) * n[1] + (p[2] - a[2]) * n[2]) / length;
      expect(Math.abs(off)).toBeLessThan(1e-9);
    }
    // More scrapes, fewer points left on the sphere.
    const scraped = (count: number) =>
      makeRock({ ...smooth, scrapeCount: count }, 7).positions.filter(
        (p) => Math.hypot(...p) < 0.999,
      ).length;
    expect(scraped(10)).toBeGreaterThan(scraped(2));
  });

  it('distorts the surface by noise, more the stronger the noise', () => {
    const spread = (strength: number) => {
      const radii = makeRock({ ...smooth, noiseStrength: strength }, 3).positions.map((p) =>
        Math.hypot(...p),
      );
      return Math.max(...radii) - Math.min(...radii);
    };
    expect(spread(0)).toBeCloseTo(0, 9);
    expect(spread(0.4)).toBeGreaterThan(spread(0.1));
  });

  it('weights each normal by the faces round it', () => {
    const normals = vertexNormals(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
      ],
      [[0, 2, 1]],
    );
    for (const n of normals) {
      expect(n).toEqual([0, 1, 0]);
    }
  });
});
