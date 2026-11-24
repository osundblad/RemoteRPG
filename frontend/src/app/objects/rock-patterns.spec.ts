import { describe, expect, it } from 'vitest';
import { Vec3 } from './gl-rock/rock-mesh';
import { random } from './noise';
import { layerAxis, PatternLook, patterned } from './rock-patterns';
import { RockPattern, ROCK_PATTERNS } from './rock-types';

const GREY: Vec3 = [0.5, 0.5, 0.5];
const UP: Vec3 = [0, 1, 0];
const FINE = 0.001;

const look = (pattern: RockPattern, more: Partial<PatternLook> = {}): PatternLook => ({
  a: [0.2, 0.1, 0.1],
  b: [0.5, 0.4, 0.4],
  c: [0.8, 0.7, 0.7],
  pattern,
  patternColor: [0, 0, 1],
  patternScale: 1,
  patternStrength: 1,
  ...more,
});

const at = (p: Vec3, l: PatternLook, seed = 3, pixel = FINE) =>
  patterned({ color: GREY, normal: UP }, p, l, seed, pixel);

/** Points all through the rock. */
const points: Vec3[] = (() => {
  const rand = random(9);
  return Array.from({ length: 600 }, () => [rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1]);
})();
const through = (l: PatternLook, seed = 3, pixel = FINE) =>
  points.map((p) => at(p, l, seed, pixel));
const colors = (l: PatternLook, seed?: number, pixel?: number) =>
  through(l, seed, pixel).map((s) => s.color);
/** How much the colors differ from their mean. */
const spread = (all: Vec3[]) => {
  const mean = [0, 1, 2].map((i) => all.reduce((sum, c) => sum + c[i], 0) / all.length);
  return Math.sqrt(
    all.reduce((sum, c) => sum + c.reduce((d, v, i) => d + (v - mean[i]) ** 2, 0), 0) / all.length,
  );
};
const share = (all: boolean[]) => all.filter(Boolean).length / all.length;
const blue = (c: Vec3) => c[2] > c[0] + 0.3;

const PATTERNS = ROCK_PATTERNS.map((p) => p.value);
const DRAWN = PATTERNS.filter((p) => p !== 'plain');

describe('the rock patterns', () => {
  it.each(DRAWN)('%s: the same for the same seed, and changed by seed and scale', (pattern) => {
    const first = through(look(pattern));
    expect(through(look(pattern))).toEqual(first);
    expect(through(look(pattern), 4)).not.toEqual(first);
    expect(through(look(pattern, { patternScale: 2 }))).not.toEqual(first);
  });

  it.each(PATTERNS)('%s: leaves the rock as it is at no strength', (pattern) => {
    const surface = { color: GREY, normal: UP };
    for (const p of points.slice(0, 50)) {
      expect(patterned(surface, p, look(pattern, { patternStrength: 0 }), 3, FINE)).toEqual(
        surface,
      );
    }
  });

  it.each(DRAWN)('%s: changes the rock less at half the strength', (pattern) => {
    const change = (patternStrength: number) =>
      colors(look(pattern, { patternStrength })).reduce(
        (sum, c) => sum + Math.hypot(c[0] - 0.5, c[1] - 0.5, c[2] - 0.5),
        0,
      );
    expect(change(0.5)).toBeGreaterThan(0);
    expect(change(0.5)).toBeLessThan(change(1));
  });

  it.each(DRAWN)('%s: keeps its normals of length one and its colors finite', (pattern) => {
    for (const { color, normal } of through(look(pattern))) {
      expect(Math.hypot(...normal)).toBeCloseTo(1, 6);
      expect(color.every(Number.isFinite)).toBe(true);
    }
  });

  it('plain changes nothing', () => {
    expect(at([0.3, 0.4, 0.5], look('plain'))).toEqual({ color: GREY, normal: UP });
  });

  it('speckles have grains in all the colors, some in their own', () => {
    const grains = colors(look('speckles'));
    expect(new Set(grains.map((c) => c.map((v) => v.toFixed(3)).join())).size).toBe(4);
    expect(share(grains.map(blue))).toBeGreaterThan(0.08);
    expect(share(grains.map(blue))).toBeLessThan(0.25);
  });

  it('what is finer than a pixel is drawn as its mean', () => {
    expect(spread(colors(look('speckles'), 3, 0.2))).toBeCloseTo(0, 6);
    expect(spread(colors(look('speckles')))).toBeGreaterThan(0.2);
  });

  it('layers change across their axis much more than along it', () => {
    const axis = layerAxis(3);
    expect(Math.hypot(...axis)).toBeCloseTo(1, 9);
    const along: Vec3 = [axis[1], -axis[0], 0];
    const length = Math.hypot(...along);
    // How often the color changes over short steps in the direction.
    const changes = (direction: Vec3) =>
      points.reduce((sum, p) => {
        const q = p.map((v, i) => v + direction[i] * 0.04) as Vec3;
        const [c, d] = [at(p, look('layers')).color, at(q, look('layers')).color];
        return sum + Math.hypot(c[0] - d[0], c[1] - d[1], c[2] - d[2]);
      }, 0);
    expect(changes(axis)).toBeGreaterThan(changes(along.map((v) => v / length) as Vec3) * 1.8);
  });

  it('tilts the layers well from upright, so they show from above', () => {
    for (let seed = 0; seed < 50; seed++) {
      expect(Math.abs(layerAxis(seed)[1])).toBeLessThan(0.7);
    }
  });

  it('veins are thin: most of the rock has none', () => {
    const all = colors(look('veins'));
    expect(share(all.map((c) => c.every((v) => v === 0.5)))).toBeGreaterThan(0.5);
    expect(share(all.map(blue))).toBeGreaterThan(0.01);
  });

  it('pits are some of the rock, with walls that lean, and the rest as it was', () => {
    const all = through(look('pits'));
    const pitted = all.filter((s) => s.color !== GREY);
    expect(pitted.length / all.length).toBeGreaterThan(0.05);
    expect(pitted.length / all.length).toBeLessThan(0.6);
    expect(pitted.some((s) => s.normal[1] < 0.9)).toBe(true);
    expect(all.filter((s) => s.color === GREY).every((s) => s.normal === UP)).toBe(true);
  });

  it("patches have the palette's and the pattern's colors, and keep the rock's light and dark", () => {
    const all = colors(look('patches'));
    expect(new Set(all.map((c) => c.map((v) => v.toFixed(3)).join())).size).toBe(4);
    const lighter = patterned(
      { color: [0.7, 0.7, 0.7], normal: UP },
      points[0],
      look('patches'),
      3,
      FINE,
    );
    expect(lighter.color[0]).toBeGreaterThan(all[0][0]);
  });

  it('facets are flat: one normal all over a face, and many faces', () => {
    const normals = new Map<string, number>();
    for (const { normal } of through(look('facets'))) {
      const key = normal.map((v) => v.toFixed(6)).join();
      normals.set(key, (normals.get(key) ?? 0) + 1);
    }
    expect(normals.size).toBeGreaterThan(8);
    expect(normals.size).toBeLessThan(points.length / 2);
  });
});
