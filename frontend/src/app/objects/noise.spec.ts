import { describe, expect, it } from 'vitest';
import { between, fbm, hash, perlin, random, warp, wholeBetween } from './noise';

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

  it('hashes neighbouring lattice points and seeds differently', () => {
    const hashes = new Set([hash(0, 0, 1), hash(1, 0, 1), hash(0, 1, 1), hash(0, 0, 2)]);
    expect(hashes.size).toBe(4);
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
