import { describe, expect, it } from 'vitest';
import { firstDifference, pathPoints, recordingContext } from '../../testing/recording-context';
import { ASH_LARGE, ASH_MEDIUM, ASPEN_LARGE, OAK_LARGE, OAK_MEDIUM } from './ez-tree/presets';
import { random } from './noise';
import { PX_PER_SQUARE, shade } from './object-generator';
import { autumnPicks, autumnTones, TREE_SCHEMES } from './tree-schemes';
import {
  BROKEN_LIGHTER,
  clumpTones,
  drawGrown,
  MAX_LEAVES,
  fitWithin,
  GrownKind,
  grownTree,
  skeletonOf,
  speciesOf,
} from './trees-grown';

function draw(kind: GrownKind, scheme: string, size: number, seed: number) {
  const px = size * PX_PER_SQUARE;
  const { ctx, calls } = recordingContext(px, px);
  grownTree(
    { ctx, c: px / 2, r: px * 0.44, scheme: TREE_SCHEMES[scheme], seed, rand: random(seed) },
    kind,
  );
  return { calls, px };
}

const count = (calls: { name: string }[], name: string) =>
  calls.filter((c) => c.name === name).length;

describe('grown trees', () => {
  it.each(['leafy', 'pine', 'dead', 'bush'] as const)(
    'draw a %s within the picture at every size, the same for the same seed',
    (kind) => {
      for (const [size, scheme, seed] of [
        [0.5, 'summer', 1],
        [0.5, 'winter', 42],
        [12, 'summer', 42],
        [12, 'winter', 1],
      ] as const) {
        const { calls, px } = draw(kind, scheme, size, seed);
        expect(calls.length).toBeGreaterThan(0);
        const off = pathPoints(calls).filter(
          (p) => !Number.isFinite(p.x) || p.x < -1 || p.x > px + 1 || p.y < -1 || p.y > px + 1,
        );
        expect(off, `${kind} ${scheme} ${size} ${seed}`).toEqual([]);
      }
      const { calls } = draw(kind, 'summer', 1, 5);
      expect(firstDifference(calls, draw(kind, 'summer', 1, 5).calls)).toBe(-1);
      expect(firstDifference(calls, draw(kind, 'summer', 1, 6).calls)).not.toBe(-1);
    },
  );

  it('draws broad leaves in sprigs, a pine in tufts of needles, and a dead tree bare', () => {
    // Each leaflet of a sprig is two curves.
    expect(count(draw('leafy', 'summer', 1, 3).calls, 'quadraticCurveTo')).toBeGreaterThan(10000);
    // A bush is one of EZ-Tree's three: two of broad leaves, one of needles.
    const bush = draw('bush', 'summer', 1, 3).calls;
    expect(count(bush, 'quadraticCurveTo') + count(bush, 'stroke')).toBeGreaterThan(1000);
    const pine = draw('pine', 'summer', 1, 3).calls;
    expect(count(pine, 'quadraticCurveTo')).toBe(0);
    expect(count(pine, 'stroke')).toBeGreaterThan(1000);
    const dead = draw('dead', 'summer', 1, 3).calls;
    expect(count(dead, 'quadraticCurveTo')).toBe(0);
    // Its branches: many pieces of bark.
    expect(count(dead, 'closePath')).toBeGreaterThan(300);
  });

  it('shows where a dead tree broke a little lighter than its branch, and lays snow along its limbs in winter', () => {
    const styles = (scheme: string, name: string) =>
      draw('dead', scheme, 3, 3)
        .calls.filter((c) => c.name === name)
        .map((c) => String(c.args[0]));
    expect(skeletonOf('dead', 3).branches.some((b) => b.broken)).toBe(true);
    // Each break is drawn as a disc filled straight after it is traced: a little lighter than a branch's own color.
    const calls = draw('dead', 'summer', 3, 3).calls;
    const branches = new Set(
      calls.filter((c, i) => c.name === 'set fillStyle' && calls[i - 1]?.name === 'closePath'),
    );
    const bodies = new Set([...branches].map((c) => String(c.args[0])));
    const breaks = calls
      .filter((c, i) => c.name === 'set fillStyle' && calls[i - 1]?.name === 'arc')
      .map((c) => String(c.args[0]));
    expect(breaks.length).toBeGreaterThan(0);
    const lighter = new Set([...bodies].map((b) => shade(b, BROKEN_LIGHTER)));
    expect(breaks.every((b) => lighter.has(b))).toBe(true);
    // Snow is the winter scheme's accent, #f4f8fb.
    const snowy = (s: string) => s.startsWith('rgba(244, 248, 251');
    expect(styles('winter', 'set strokeStyle').some(snowy)).toBe(true);
    expect(styles('summer', 'set strokeStyle').some(snowy)).toBe(false);
  });
});

describe('a tree of very many leaves', () => {
  it('draws no more than the most leaves, thinned evenly', () => {
    // Over 6 000 twigs of 2 leaves (one along it, one at its end).
    const options = {
      ...OAK_MEDIUM,
      branch: { ...OAK_MEDIUM.branch, children: [100, 10, 5] },
      leaves: { ...OAK_MEDIUM.leaves, count: 1, double: false },
    };
    const px = PX_PER_SQUARE;
    const { ctx, calls } = recordingContext(px, px);
    const tree = {
      ctx,
      c: px / 2,
      r: px * 0.44,
      scheme: TREE_SCHEMES['summer'],
      seed: 1,
      rand: random(1),
    };
    drawGrown(tree, options, '#6b5240');
    // Each sprig is a path of its own, starting with its first leaf's curve.
    const sprigs = calls.filter(
      (c, i) => c.name === 'beginPath' && calls[i + 2]?.name === 'quadraticCurveTo',
    );
    expect(sprigs.length).toBeLessThanOrEqual(MAX_LEAVES);
    expect(sprigs.length).toBeGreaterThan(MAX_LEAVES / 2);
  });
});

describe('the species', () => {
  it('grows a leafy tree as an oak, ash or aspen, picked by the seed', () => {
    const picked = new Set(Array.from({ length: 40 }, (_, seed) => speciesOf('leafy', seed)));
    expect(picked).toEqual(new Set([OAK_MEDIUM, OAK_LARGE, ASH_MEDIUM, ASH_LARGE, ASPEN_LARGE]));
    expect(speciesOf('leafy', 9)).toBe(speciesOf('leafy', 9));
  });

  it('grows a dead tree as a broadleaf without leaves, its branches broken now and then', () => {
    for (let seed = 0; seed < 10; seed++) {
      const dead = speciesOf('dead', seed);
      expect(dead.leaves.count).toBe(0);
      expect(dead.branch.broken?.some((chance) => chance > 0)).toBe(true);
      expect(dead.type).toBe('deciduous');
      expect(skeletonOf('dead', seed).leaves).toEqual([]);
    }
  });
});

describe('autumn colors', () => {
  it("give each big branch's twigs one of the tree's colors, and the tree several where it has two", () => {
    const seed = Array.from({ length: 50 }, (_, i) => i).find((s) => autumnPicks(s).length === 2)!;
    const skeleton = skeletonOf('leafy', seed);
    const tones = clumpTones(TREE_SCHEMES['autumn'], seed, skeleton);
    const allowed = new Set(autumnTones(seed).map((t) => t.light));
    const used = new Set(skeleton.leaves.map((l) => tones(l.branch).light));
    expect([...used].every((t) => allowed.has(t))).toBe(true);
    expect(used.size).toBeGreaterThan(1);
    // The leaves of one twig, and of its siblings on the same branch, share a color.
    for (const leaf of skeleton.leaves.slice(0, 200)) {
      const sibling = skeleton.leaves.find(
        (l) =>
          l !== leaf &&
          skeleton.branches[l.branch].parent === skeleton.branches[leaf.branch].parent,
      );
      if (sibling) {
        expect(tones(sibling.branch)).toBe(tones(leaf.branch));
      }
    }
  });

  it('are the scheme’s own in the other seasons', () => {
    const skeleton = skeletonOf('leafy', 4);
    const tones = clumpTones(TREE_SCHEMES['summer'], 4, skeleton);
    expect(tones(skeleton.leaves[0].branch)).toBe(TREE_SCHEMES['summer']);
  });
});

describe('fitting within the picture', () => {
  const warp = fitWithin(100, 80);

  it('leaves the points within most of the radius where they are', () => {
    expect(warp({ x: 100, y: 100 })).toEqual({ x: 100, y: 100 });
    expect(warp({ x: 160, y: 100 })).toEqual({ x: 160, y: 100 });
  });

  it('pulls the far ones in, keeping their order and direction, never past the radius', () => {
    const out = [70, 80, 120, 400, 1e6].map((d) => warp({ x: 100, y: 100 + d }));
    for (const p of out) {
      expect(p.x).toBeCloseTo(100, 9);
      expect(p.y - 100).toBeLessThanOrEqual(80);
    }
    for (let i = 1; i < out.length; i++) {
      expect(out[i].y).toBeGreaterThanOrEqual(out[i - 1].y);
    }
    // Smoothly: just past the knee, almost where it was.
    expect(warp({ x: 100, y: 165 }).y).toBeCloseTo(165, 0);
  });
});
