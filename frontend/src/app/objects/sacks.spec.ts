import { describe, expect, it } from 'vitest';
import { MAX_SACKS, sackLayers, sackLayout, sacksSize } from './sacks';

const S = 140;
const COUNTS = Array.from({ length: MAX_SACKS }, (_, i) => i + 1);

describe('a stack of sacks', () => {
  it('has as many as asked, in layers no larger than the one below', () => {
    for (const count of COUNTS) {
      const layers = sackLayers(count);
      expect(layers.reduce((sum, n) => sum + n, 0)).toBe(count);
      layers.slice(1).forEach((n, i) => expect(n).toBeLessThanOrEqual(layers[i]));
      expect(sackLayout(count, 0.5, S, 1)).toHaveLength(count);
    }
    expect(sackLayers(1)).toEqual([1]);
    expect(sackLayers(2)).toEqual([2]);
    expect(sackLayers(5)).toEqual([3, 2]);
    expect(sackLayers(12).length).toBeGreaterThanOrEqual(3);
  });

  it('lies within its size, however messy, the lowest sacks first', () => {
    for (const count of COUNTS) {
      const size = sacksSize(count);
      for (const messiness of [0, 1]) {
        for (let seed = 0; seed < 40; seed++) {
          const sacks = sackLayout(count, messiness, S, seed);
          const layers = sacks.map((s) => s.layer);
          expect(layers).toEqual([...layers].sort((a, b) => a - b));
          for (const s of sacks) {
            const cos = Math.cos(s.turn);
            const sin = Math.abs(Math.sin(s.turn));
            const [rx, ry] = [s.w / 2, s.h / 2];
            expect(s.x - rx * cos - ry * sin).toBeGreaterThanOrEqual(0);
            expect(s.x + rx * cos + ry * sin).toBeLessThanOrEqual(size.w * S);
            expect(s.y - ry * cos - rx * sin).toBeGreaterThanOrEqual(0);
            expect(s.y + ry * cos + rx * sin).toBeLessThanOrEqual(size.h * S);
          }
        }
      }
    }
  });

  it('lies more askew the messier, and the same for the same seed', () => {
    const askew = (messiness: number) =>
      sackLayout(8, messiness, S, 3).reduce((sum, s) => sum + Math.abs(s.turn), 0);
    expect(askew(1)).toBeGreaterThan(askew(0) * 3);
    expect(sackLayout(8, 0.5, S, 3)).toEqual(sackLayout(8, 0.5, S, 3));
    expect(sackLayout(8, 0.5, S, 4)).not.toEqual(sackLayout(8, 0.5, S, 3));
  });

  it('lays its upper sacks across the gaps of those below', () => {
    const sacks = sackLayout(5, 0, S, 2);
    const lower = sacks.filter((s) => s.layer === 0);
    const upper = sacks.filter((s) => s.layer === 1);
    expect(lower.every((s) => s.along === 'y')).toBe(true);
    expect(upper.every((s) => s.along === 'x')).toBe(true);
    for (const u of upper) {
      const under = lower.filter(
        (l) => Math.abs(l.x - u.x) < (l.w + u.w) / 2 && Math.abs(l.y - u.y) < (l.h + u.h) / 2,
      );
      expect(under.length).toBeGreaterThanOrEqual(2);
    }
  });
});
