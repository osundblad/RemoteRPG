import { describe, expect, it } from 'vitest';
import { channels } from './object-generator';
import {
  AUTUMN_TONES,
  autumnNuances,
  autumnPicks,
  autumnTones,
  leafTones,
  schemeFor,
  TREE_SCHEMES,
} from './tree-schemes';

const SEEDS = Array.from({ length: 300 }, (_, i) => i * 7919 + 1);
const GREEN = 0;

/** How far apart two colours are, channel by channel, at most. */
const distance = (a: string, b: string) =>
  Math.max(...channels(a).map((c, i) => Math.abs(c - channels(b)[i])));

describe('autumn colours', () => {
  const picks = SEEDS.map(autumnPicks);

  it('are one or two base colours of green, yellow, orange and red for each tree', () => {
    for (const p of picks) {
      expect(p.length).toBeGreaterThanOrEqual(1);
      expect(p.length).toBeLessThanOrEqual(2);
      expect(new Set(p).size).toBe(p.length);
      expect(p.every((i) => i >= 0 && i < AUTUMN_TONES.length)).toBe(true);
    }
    expect(new Set(picks.map((p) => p.length))).toEqual(new Set([1, 2]));
    expect(new Set(picks.flat())).toEqual(new Set([0, 1, 2, 3]));
  });

  it('are never the green alone', () => {
    const single = picks.filter((p) => p.length === 1);
    expect(single.length).toBeGreaterThan(30);
    expect(single.some((p) => p[0] === GREEN)).toBe(false);
    expect(new Set(single.map((p) => p[0]))).toEqual(new Set([1, 2, 3]));
    // Alongside another colour, the green does turn up.
    expect(picks.some((p) => p.length > 1 && p.includes(GREEN))).toBe(true);
  });

  it('come in one to four nuances of each base colour, near its template', () => {
    const nuances = SEEDS.map(autumnNuances);
    for (const [k, tree] of nuances.entries()) {
      expect(tree).toHaveLength(picks[k].length);
      for (const [j, group] of tree.entries()) {
        expect(group.length).toBeGreaterThanOrEqual(1);
        expect(group.length).toBeLessThanOrEqual(4);
        expect(new Set(group.map((t) => t.base)).size).toBe(group.length);
        for (const tone of group) {
          expect(distance(tone.base, AUTUMN_TONES[picks[k][j]].base)).toBeLessThan(90);
        }
      }
    }
    expect(new Set(nuances.flat().map((g) => g.length))).toEqual(new Set([1, 2, 3, 4]));
    // The same template comes out differently on different trees.
    const oranges = nuances.flatMap((t, k) =>
      t.filter((_, j) => picks[k][j] === 2).map((g) => g[0].base),
    );
    expect(new Set(oranges).size).toBeGreaterThan(10);
    expect(autumnNuances(42)).toEqual(autumnNuances(42));
  });

  it('give each base colour as many clumps as the other, however many nuances it has', () => {
    for (const seed of SEEDS.slice(0, 60)) {
      const groups = autumnNuances(seed);
      const bases = autumnTones(seed).map((t) => t.base);
      expect(bases).toHaveLength(12 * groups.length);
      for (const group of groups) {
        const own = group.map((t) => t.base);
        expect(bases.filter((b) => own.includes(b))).toHaveLength(12);
        for (const nuance of own) {
          expect(bases.filter((b) => b === nuance)).toHaveLength(12 / group.length);
        }
      }
    }
  });

  it('are matte: the lit tops only a little brighter than the middle colour', () => {
    for (const tone of autumnNuances(5).flat()) {
      const lift = (c: string) => channels(c).reduce((a, v) => a + v, 0);
      expect(lift(tone.light)).toBeGreaterThanOrEqual(lift(tone.base));
      expect(distance(tone.light, tone.base)).toBeLessThan(40);
      expect(distance(tone.dark, tone.base)).toBeGreaterThan(distance(tone.light, tone.base));
    }
  });

  it('are what the clumps take in autumn only', () => {
    expect(leafTones(TREE_SCHEMES['autumn'], 7)).toEqual(autumnTones(7));
    for (const scheme of ['summer', 'spring', 'winter', 'dark']) {
      expect(leafTones(TREE_SCHEMES[scheme], 7)).toBeNull();
    }
  });
});

describe('a pine', () => {
  it('keeps its needles in autumn: green, a little darker than in summer', () => {
    const pine = schemeFor(TREE_SCHEMES['autumn'], 'pine');
    const summer = TREE_SCHEMES['summer'];
    const [r, g, b] = channels(pine.base);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    const sum = (c: string) => channels(c).reduce((a, v) => a + v, 0);
    expect(sum(pine.base)).toBeLessThan(sum(summer.base));
    expect(sum(pine.base)).toBeGreaterThan(sum(summer.base) * 0.7);
    expect(leafTones(pine, 7)).toBeNull();
  });

  it('is as the scheme has it in other seasons, and other trees turn in autumn', () => {
    expect(schemeFor(TREE_SCHEMES['summer'], 'pine')).toBe(TREE_SCHEMES['summer']);
    expect(schemeFor(TREE_SCHEMES['autumn'], 'leafy')).toBe(TREE_SCHEMES['autumn']);
    expect(schemeFor(TREE_SCHEMES['autumn'], 'bush')).toBe(TREE_SCHEMES['autumn']);
  });
});
