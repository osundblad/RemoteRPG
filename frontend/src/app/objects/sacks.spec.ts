import { describe, expect, it } from 'vitest';
import { recordingContext } from '../../testing/recording-context';
import { bagScene, bagsPixels } from './bag-picture';
import {
  drawSacks,
  drawStandingSacks,
  MAX_SACKS,
  sackBags,
  sackLayers,
  sackLayout,
  sacksSize,
  standingBags,
  standingLayout,
  standingSize,
} from './sacks';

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

  describe('as bags', () => {
    const COLOR = '#a8915f';
    const many = Array.from({ length: 20 }, (_, seed) => sackLayout(12, 0.5, S, seed)).flat();

    it('has most tied with a cord and some sewn shut, of a few shapes, some striped or patched', () => {
      const bags = sackBags(many, COLOR, S);
      const tied = bags.filter((b) => b.cut.tied !== undefined);
      expect(tied.length / bags.length).toBeGreaterThan(0.55);
      expect(tied.length / bags.length).toBeLessThan(0.85);
      expect(tied.every((b) => b.look.cord !== undefined)).toBe(true);
      expect(bags.filter((b) => b.cut.tied === undefined).some((b) => b.look.cord)).toBe(false);
      expect(new Set(bags.map((b) => JSON.stringify(b.cut))).size).toBe(8);
      for (const some of [bags.filter((b) => b.look.stripes), bags.filter((b) => b.look.patch)]) {
        expect(some.length).toBeGreaterThan(bags.length * 0.05);
        expect(some.length).toBeLessThan(bags.length * 0.4);
      }
      expect(bags.every((b) => b.look.cloth === 'sacking')).toBe(true);
    });

    it('covers where the sacks lie, the neck past the end it points to', () => {
      for (const sack of many) {
        const [bag] = sackBags([sack], COLOR, S);
        const neck = bag.height - Math.max(sack.w, sack.h);
        expect(bag.width).toBe(Math.min(sack.w, sack.h));
        expect(neck).toBeCloseTo(bag.cut.tied === undefined ? 0 : 0.1 * S);
        // The way the bag's top end points, where its neck is: along the sack, out of its start or end.
        const up = { x: Math.sin(bag.turn), y: -Math.cos(bag.turn) };
        const along = { x: Math.cos(sack.turn), y: Math.sin(sack.turn) };
        const way =
          sack.along === 'x' ? up.x * along.x + up.y * along.y : -up.x * along.y + up.y * along.x;
        expect(way).toBeCloseTo(sack.neck);
        expect((bag.x - sack.x) * up.x + (bag.y - sack.y) * up.y).toBeCloseTo(neck / 2);
      }
    });

    it('lies within its picture, however messy', () => {
      for (const count of [1, 2, 5, 12]) {
        const size = sacksSize(count);
        for (let seed = 0; seed < (count > 2 ? 2 : 4); seed++) {
          const w = Math.ceil(size.w * S);
          const h = Math.ceil(size.h * S);
          const scene = bagScene(sackBags(sackLayout(count, 1, S, seed), COLOR, S), w, h, 1);
          let cut = 0;
          for (let x = 0; x < w; x++) {
            cut += scene.bag[x] >= 0 || scene.bag[(h - 1) * w + x] >= 0 ? 1 : 0;
          }
          for (let y = 0; y < h; y++) {
            cut += scene.bag[y * w] >= 0 || scene.bag[y * w + w - 1] >= 0 ? 1 : 0;
          }
          expect(cut, `${count} sacks, seed ${seed}`).toBe(0);
        }
      }
    });

    it('has the color chosen, each sack a little its own, the lower layers a little darker', () => {
      const sacks = sackLayout(12, 0, S, 4);
      const bags = sackBags(sacks, COLOR, S);
      expect(new Set(bags.map((b) => b.look.color)).size).toBeGreaterThan(6);
      const mean = (layer: number) => {
        const reds = bags
          .filter((_, i) => sacks[i].layer === layer)
          .map((b) => parseInt(b.look.color.slice(1, 3), 16));
        return reds.reduce((a, b) => a + b, 0) / reds.length;
      };
      expect(mean(0)).toBeLessThan(mean(sackLayers(12).length - 1));
    });

    it('is drawn on a picture of its size', () => {
      const { ctx, calls } = recordingContext(400, 400);
      drawSacks(ctx, sackLayout(3, 0, S, 1), COLOR, S);
      // Without an offscreen canvas, a plain shape for each.
      expect(calls.filter((c) => c.name === 'roundRect')).toHaveLength(3);
    });
  });
});

describe('standing sacks', () => {
  const COLOR = '#a8915f';

  it('are as many as asked, none over another and all within their picture, however messy', () => {
    for (const count of COUNTS) {
      const size = standingSize(count);
      for (const messiness of [0, 1]) {
        for (let seed = 0; seed < 20; seed++) {
          const sacks = standingLayout('mixed', count, messiness, S, seed);
          expect(sacks).toHaveLength(count);
          for (const [i, a] of sacks.entries()) {
            expect(a.x - a.width / 2).toBeGreaterThanOrEqual(0.1 * S);
            expect(a.x + a.width / 2).toBeLessThanOrEqual(size.w * S - 0.1 * S);
            expect(a.y - a.width / 2).toBeGreaterThanOrEqual(0.1 * S);
            expect(a.y + a.width / 2).toBeLessThanOrEqual(size.h * S - 0.1 * S);
            for (const b of sacks.slice(i + 1)) {
              expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(
                (a.width + b.width) / 2 - 0.5,
              );
            }
          }
        }
      }
    }
  });

  it('stand in rows when neat, less so the messier, the same for the same seed', () => {
    const off = (messiness: number) => {
      const ys = standingLayout('standing', 4, messiness, S, 3).map((s) => s.y);
      return Math.abs(ys[0] - ys[1]) + Math.abs(ys[2] - ys[3]);
    };
    expect(off(0)).toBeLessThan(0.04 * S);
    expect(off(1)).toBeGreaterThan(off(0) * 2);
    expect(standingLayout('mixed', 5, 0.5, S, 3)).toEqual(standingLayout('mixed', 5, 0.5, S, 3));
    expect(standingLayout('mixed', 5, 0.5, S, 4)).not.toEqual(
      standingLayout('mixed', 5, 0.5, S, 3),
    );
  });

  it('are tied, open, or mixed: then some of each, when there are two or more', () => {
    const opened = (state: 'standing' | 'open' | 'mixed', count: number, seed: number) =>
      standingLayout(state, count, 0.2, S, seed).filter((s) => s.open).length;
    for (let seed = 0; seed < 30; seed++) {
      expect(opened('standing', 6, seed)).toBe(0);
      expect(opened('open', 6, seed)).toBe(6);
      for (const count of COUNTS.slice(1)) {
        expect(opened('mixed', count, seed)).toBeGreaterThan(0);
        expect(opened('mixed', count, seed)).toBeLessThan(count);
      }
    }
  });

  it('have a cord when tied, and when open the same grain in all of a group', () => {
    const grains = new Set<string | undefined>();
    for (let seed = 0; seed < 30; seed++) {
      const sacks = standingLayout('mixed', 9, 0.2, S, seed);
      const bags = standingBags(sacks, COLOR, seed);
      expect(bags.map((b) => b.cut.standing!.open)).toEqual(sacks.map((s) => s.open));
      for (const b of bags) {
        expect(b.look.cord !== undefined).toBe(!b.cut.standing!.open);
        expect(b.look.grainColor !== undefined).toBe(b.cut.standing!.open);
      }
      const own = new Set(bags.filter((b) => b.cut.standing!.open).map((b) => b.look.grainColor));
      expect(own.size).toBe(1);
      grains.add([...own][0]);
    }
    expect(grains.size).toBe(4);
  });

  it('show the grain in the middle, cloth round it; a tied one only cloth', () => {
    const [w, h] = [Math.ceil(standingSize(1).w * S), Math.ceil(standingSize(1).h * S)];
    /** How yellow the sack is in its middle and near its edge: red against blue. */
    const yellow = (state: 'standing' | 'open') => {
      const bags = standingBags(standingLayout(state, 1, 0, S, 2), '#8b8b8b', 2);
      const pixels = bagsPixels(bags, w, h, 1);
      const at = (dx: number) => {
        let sum = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const p = (Math.round(bags[0].y + dy) * w + Math.round(bags[0].x + dx)) * 4;
          sum += pixels[p] / Math.max(1, pixels[p + 2]);
        }
        return sum / 5;
      };
      return { middle: at(0), edge: at(-26) };
    };
    expect(yellow('open').middle).toBeGreaterThan(1.35);
    expect(yellow('open').edge).toBeLessThan(1.2);
    expect(yellow('standing').middle).toBeLessThan(1.2);
  });

  it('are drawn on a picture of their size', () => {
    const { ctx, calls } = recordingContext(400, 400);
    drawStandingSacks(ctx, standingLayout('mixed', 3, 0, S, 1), COLOR, S, 1);
    expect(calls.filter((c) => c.name === 'roundRect')).toHaveLength(3);
  });
});
