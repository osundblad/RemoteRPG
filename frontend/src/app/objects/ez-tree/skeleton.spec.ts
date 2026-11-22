import { describe, expect, it } from 'vitest';
import {
  ASH_LARGE,
  ASH_MEDIUM,
  ASPEN_LARGE,
  ASPEN_MEDIUM,
  BUSH_1,
  BUSH_2,
  BUSH_3,
  OAK_LARGE,
  OAK_MEDIUM,
  PINE_LARGE,
  PINE_MEDIUM,
} from './presets';
import { grow, Skeleton, TreeOptions } from './skeleton';

const PRESETS: Record<string, TreeOptions> = {
  ASH_LARGE,
  ASH_MEDIUM,
  ASPEN_LARGE,
  ASPEN_MEDIUM,
  BUSH_1,
  BUSH_2,
  BUSH_3,
  OAK_LARGE,
  OAK_MEDIUM,
  PINE_LARGE,
  PINE_MEDIUM,
};

const numbers = (s: Skeleton) => [
  ...s.branches.flatMap((b) =>
    b.sections.flatMap((x) => [
      x.origin.x,
      x.origin.y,
      x.origin.z,
      x.radius,
      x.orientation.x,
      x.orientation.w,
    ]),
  ),
  ...s.leaves.flatMap((l) => [l.origin.x, l.origin.y, l.origin.z, l.size, l.orientation.w]),
];

const byLevel = (s: Skeleton) =>
  s.branches.reduce<number[]>((n, b) => {
    n[b.level] = (n[b.level] ?? 0) + 1;
    return n;
  }, []);

describe('growing a tree', () => {
  it.each(Object.keys(PRESETS))(
    'grows %s the same for the same seed, and another for another',
    (name) => {
      const options = PRESETS[name];
      const tree = grow(options, 7);
      expect(grow(options, 7)).toEqual(tree);
      expect(grow(options, 8)).not.toEqual(tree);
      expect(numbers(tree).every(Number.isFinite)).toBe(true);
      // Grown upwards from the ground.
      expect(tree.branches[0].sections[0].origin).toEqual({ x: 0, y: 0, z: 0 });
      expect(
        Math.max(...tree.branches.flatMap((b) => b.sections.map((s) => s.origin.y))),
      ).toBeGreaterThan(0);
    },
  );

  it("gives a deciduous tree's branches their children and one carrying on from their end, and leaves on the last level", () => {
    // Oak: 6, 4 and 3 children a level, each branch but the last level's also carrying on as one of the next.
    const oak = grow(OAK_MEDIUM, 3);
    expect(byLevel(oak)).toEqual([1, 7, 35, 140]);
    // 18 leaves along each twig, and one at its end.
    expect(oak.leaves).toHaveLength(140 * 19);
    for (const leaf of oak.leaves) {
      expect(oak.branches[leaf.branch].level).toBe(3);
    }
  });

  it("tapers an evergreen's branches to a point, the higher ones the shorter", () => {
    const pine = grow(PINE_MEDIUM, 3);
    expect(byLevel(pine)).toEqual([1, 82]);
    expect(pine.leaves).toHaveLength(82 * 30);
    for (const b of pine.branches) {
      expect(b.sections.at(-1)!.radius).toBeLessThan(0.002);
    }
    const reachOf = (b: Skeleton['branches'][number]) => {
      const [first, last] = [b.sections[0].origin, b.sections.at(-1)!.origin];
      return Math.hypot(last.x - first.x, last.y - first.y, last.z - first.z);
    };
    const children = pine.branches
      .slice(1)
      .sort((a, b) => a.sections[0].origin.y - b.sections[0].origin.y);
    expect(reachOf(children[0])).toBeGreaterThan(reachOf(children.at(-1)!));
  });

  it('keeps track of where each branch grows from, and the branch of the first level it belongs to', () => {
    const tree = grow(ASH_MEDIUM, 11);
    tree.branches.forEach((b, i) => {
      if (b.level === 0) {
        expect(b.parent).toBe(-1);
        expect(b.limb).toBe(-1);
        return;
      }
      expect(b.parent).toBeLessThan(i);
      expect(tree.branches[b.parent].level).toBe(b.level - 1);
      expect(tree.branches[b.limb].level).toBe(1);
      expect(b.limb).toBe(b.level === 1 ? i : tree.branches[b.parent].limb);
      // It grows from a point of its parent: as thick as the parent there, or thinner.
      const parent = tree.branches[b.parent];
      expect(b.sections[0].radius).toBeLessThanOrEqual(parent.sections[0].radius + 1e-9);
    });
  });

  it('grows no leaves when it has none', () => {
    const bare = grow({ ...OAK_MEDIUM, leaves: { ...OAK_MEDIUM.leaves, count: 0 } }, 3);
    expect(bare.leaves).toEqual([]);
    expect(byLevel(bare)).toEqual([1, 7, 35, 140]);
  });

  it('breaks branches off part way when asked, with no branch or leaves carrying on from the break', () => {
    const options: TreeOptions = {
      ...ASH_MEDIUM,
      branch: { ...ASH_MEDIUM.branch, broken: [0, 1, 1, 1] },
    };
    const tree = grow(options, 5);
    expect(tree.branches[0].broken).toBe(false);
    for (const b of tree.branches.slice(1)) {
      expect(b.broken).toBe(true);
      expect(b.sections.length - 1).toBeLessThan(options.branch.sections[b.level]);
    }
    // The last level is broken too, so no leaves grow at all.
    expect(tree.leaves).toEqual([]);
    // Fewer branches than a whole tree: no ends carry on, and children grow only below the breaks.
    expect(tree.branches.length).toBeLessThan(grow(ASH_MEDIUM, 5).branches.length / 2);
  });

  it('breaks none when the chance is nothing', () => {
    const tree = grow({ ...OAK_LARGE, branch: { ...OAK_LARGE.branch, broken: [0, 0, 0, 0] } }, 9);
    expect(tree).toEqual(grow(OAK_LARGE, 9));
    expect(tree.branches.some((b) => b.broken)).toBe(false);
  });
});
