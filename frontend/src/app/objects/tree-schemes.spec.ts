import { describe, expect, it } from 'vitest';
import { channels } from './object-generator';
import {
  AUTUMN_TONES,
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

  it('are one to three of green, yellow, orange and red for each tree, each at most once', () => {
    for (const p of picks) {
      expect(p.length).toBeGreaterThanOrEqual(1);
      expect(p.length).toBeLessThanOrEqual(3);
      expect(new Set(p).size).toBe(p.length);
      expect(p.every((i) => i >= 0 && i < AUTUMN_TONES.length)).toBe(true);
    }
    expect(new Set(picks.map((p) => p.length))).toEqual(new Set([1, 2, 3]));
    expect(new Set(picks.flat())).toEqual(new Set([0, 1, 2, 3]));
  });

  it('are never the green alone', () => {
    const single = picks.filter((p) => p.length === 1);
    expect(single.length).toBeGreaterThan(30);
    expect(single.some((p) => p[0] === GREEN)).toBe(false);
    expect(new Set(single.map((p) => p[0]))).toEqual(new Set([1, 2, 3]));
    // Alongside other colours, the green does turn up.
    expect(picks.some((p) => p.length > 1 && p.includes(GREEN))).toBe(true);
  });

  it('are varied for each tree, staying near their template', () => {
    const tones = SEEDS.map(autumnTones);
    for (const [k, seedTones] of tones.entries()) {
      expect(seedTones).toHaveLength(picks[k].length);
      for (const [j, tone] of seedTones.entries()) {
        const template = AUTUMN_TONES[picks[k][j]];
        expect(distance(tone.base, template.base)).toBeLessThan(80);
      }
    }
    // The same template comes out differently on different trees.
    const oranges = tones.flatMap((t, k) =>
      t.filter((_, j) => picks[k][j] === 2).map((o) => o.base),
    );
    expect(new Set(oranges).size).toBeGreaterThan(10);
    expect(autumnTones(42)).toEqual(autumnTones(42));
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
