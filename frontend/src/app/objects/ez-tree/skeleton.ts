/**
 * @license
 * Ported from EZ-Tree (https://github.com/dgreenheck/ez-tree), src/lib/tree.js: the growth of a tree's skeleton.
 *
 * MIT License
 *
 * Copyright (c) 2024 Daniel Greenheck
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 * rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 * WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */

import { between, random, Random } from '../noise';
import {
  add,
  axisAngle,
  cross,
  dot,
  Euler,
  fromEuler,
  length,
  lerp,
  multiply,
  normalize,
  Quat,
  rotate,
  slerp,
  toEuler,
  Vec3,
  vec3,
} from './math';

/**
 * A tree grown as EZ-Tree grows one: a trunk whose sections bend a little at random (its gnarliness) and towards a
 * force (up, mostly), children branching off along it at an angle, level by level, and leaves along the last level's
 * branches. Only the skeleton is ported, not the meshing: the trees are drawn from above (trees-grown.ts). y is up.
 *
 * Changes from the original: the seeded random numbers are this project's; a child's orientation is interpolated from
 * the section below it towards the one above (the original went the other way); a section after the last is not bent;
 * and a branch may be broken off part way ({@link BranchOptions.broken}, for dead trees).
 */

/** A value for each level of branches, 0 the trunk. */
export type PerLevel = readonly number[];

export interface BranchOptions {
  /** How many levels of branches grow on the trunk (0 for a trunk only). */
  levels: number;
  /** The angle at which a level's branches leave their parent, in degrees (from level 1). */
  angle: PerLevel;
  /** How many children each level's branches have. */
  children: PerLevel;
  /** A force the branches bend towards (or away from, when the strength is negative), most where they are thin. */
  force: { direction: Vec3; strength: number };
  /** How much a level's branches bend at random from section to section. */
  gnarliness: PerLevel;
  length: PerLevel;
  /** The trunk's radius; for the other levels, the share of the parent's radius where the branch leaves it. */
  radius: PerLevel;
  /** How many sections a level's branches are made of. */
  sections: PerLevel;
  /** Where along their parent a level's branches start growing, from 0 to 1 (from level 1). */
  start: PerLevel;
  /** How much a level's branches narrow towards their end, from 0 to 1. */
  taper: PerLevel;
  /** How much a level's branches turn about themselves from section to section. */
  twist: PerLevel;
  /** The chance that a level's branch is broken off part way, with no children past the break; none when left out. */
  broken?: PerLevel;
}

/** The kind of leaf, which the drawing gives its shape: broad leaves of an oak, ash or aspen, or a pine's needles. */
export type LeafType = 'oak' | 'ash' | 'aspen' | 'pine';

export interface LeafOptions {
  type: LeafType;
  /** The angle at which the leaves leave their branch, in degrees. */
  angle: number;
  /** How many leaves each branch of the last level has; 0 for none at all (a dead tree). */
  count: number;
  /** Where along their branch the leaves start, from 0 to 1. */
  start: number;
  size: number;
  /** How much a leaf's size differs from {@link size}, as a share of it. */
  sizeVariance: number;
  /** Whether each leaf is two quads at right angles (as EZ-Tree's "double" billboards), seen from every side. */
  double: boolean;
}

/**
 * How a tree grows. A deciduous tree's branches each end in a branch of the next level, carrying on from it; an
 * evergreen's taper to a point, and its children are the shorter the higher up they grow (a pine's cone).
 */
export interface TreeOptions {
  type: 'deciduous' | 'evergreen';
  branch: BranchOptions;
  leaves: LeafOptions;
}

/** A ring along a branch: its centre, orientation (the branch grows along its y) and radius. */
export interface Section {
  origin: Vec3;
  orientation: Quat;
  radius: number;
}

export interface SkeletonBranch {
  level: number;
  sections: Section[];
  /** The branch it grows from, as an index into {@link Skeleton.branches}; -1 for the trunk. */
  parent: number;
  /** The branch of level 1 it belongs to (itself, for one of level 1), as an index; -1 for the trunk. */
  limb: number;
  /** Whether it is broken off at its last section rather than ending in a point or a branch of the next level. */
  broken: boolean;
}

/** A leaf: a square of {@code size} with its stalk at {@code origin}, growing along its orientation's y. */
export interface SkeletonLeaf {
  origin: Vec3;
  orientation: Quat;
  size: number;
  /** The branch it grows on, as an index into {@link Skeleton.branches}. */
  branch: number;
}

export interface Skeleton {
  branches: SkeletonBranch[];
  leaves: SkeletonLeaf[];
}

/** A branch waiting to grow. */
interface Bud {
  origin: Vec3;
  orientation: Euler;
  length: number;
  radius: number;
  level: number;
  sectionCount: number;
  parent: number;
  limb: number;
}

const UP = vec3(0, 1, 0);
const ACROSS = vec3(1, 0, 0);
const DEGREES = Math.PI / 180;

/** Grows a tree: the same options and seed always grow the same one. */
export function grow(options: TreeOptions, seed: number): Skeleton {
  return new Grower(options, random(seed)).grow();
}

class Grower {
  private readonly skeleton: Skeleton = { branches: [], leaves: [] };
  private readonly queue: Bud[] = [];

  constructor(
    private readonly options: TreeOptions,
    private readonly rand: Random,
  ) {}

  grow(): Skeleton {
    const branch = this.options.branch;
    this.queue.push({
      origin: vec3(),
      orientation: { x: 0, y: 0, z: 0 },
      length: branch.length[0],
      radius: branch.radius[0],
      level: 0,
      sectionCount: branch.sections[0],
      parent: -1,
      limb: -1,
    });
    while (this.queue.length > 0) {
      this.growBranch(this.queue.shift()!);
    }
    return this.skeleton;
  }

  /** A number in [min, max). */
  private between(min: number, max: number): number {
    return between(this.rand, min, max);
  }

  private growBranch(bud: Bud): void {
    const { branch, type } = this.options;
    const level = bud.level;
    let orientation = { ...bud.orientation };
    let origin = bud.origin;
    const sectionLength = bud.length / bud.sectionCount;
    // A broken branch grows only part of its sections, and keeps its thickness at the break.
    const broken = level > 0 && this.rand() < (branch.broken?.[level] ?? 0);
    const grown = broken
      ? Math.max(1, Math.round(bud.sectionCount * this.between(0.3, 0.8)))
      : bud.sectionCount;

    const sections: Section[] = [];
    for (let i = 0; i <= grown; i++) {
      let radius = bud.radius;
      if (i === bud.sectionCount && level === branch.levels) {
        radius = 0.001;
      } else if (type === 'deciduous') {
        radius *= 1 - branch.taper[level] * (i / bud.sectionCount);
      } else {
        // An evergreen's branches have no branch carrying on from their end: they taper to a point.
        radius *= 1 - i / bud.sectionCount;
      }
      const q = fromEuler(orientation);
      sections.push({ origin, orientation: q, radius });
      if (i === grown) {
        break;
      }
      origin = add(origin, rotate(vec3(0, sectionLength, 0), q));

      // Bent at random, the more the thinner the branch.
      const gnarl = Math.max(1, 1 / Math.sqrt(Math.max(radius, 1e-6))) * branch.gnarliness[level];
      orientation.x += this.between(-gnarl, gnarl);
      orientation.z += this.between(-gnarl, gnarl);
      let next = multiply(fromEuler(orientation), axisAngle(UP, branch.twist[level]));
      // Turned towards the force (away, when it is negative), no further than the force's direction.
      const up = rotate(UP, next);
      const target = normalize(branch.force.direction);
      const axis = cross(up, target);
      const sin = length(axis);
      if (sin > 1e-6) {
        const full = Math.atan2(sin, dot(up, target));
        const step = branch.force.strength / Math.max(radius, 1e-6);
        const turn = Math.max(-full, Math.min(full, step));
        next = multiply(
          axisAngle({ x: axis.x / sin, y: axis.y / sin, z: axis.z / sin }, turn),
          next,
        );
      }
      orientation = toEuler(next);
    }

    const index = this.skeleton.branches.length;
    const limb = level === 1 ? index : bud.limb;
    this.skeleton.branches.push({ level, sections, parent: bud.parent, limb, broken });

    const last = sections[sections.length - 1];
    if (type === 'deciduous' && !broken) {
      if (level < branch.levels) {
        // A deciduous tree's branch carries on from its end as a branch of the next level.
        this.queue.push({
          origin: last.origin,
          orientation: toEuler(last.orientation),
          length: branch.length[level + 1],
          radius: last.radius,
          level: level + 1,
          sectionCount: bud.sectionCount,
          parent: index,
          limb: level + 1 === 1 ? -1 : limb,
        });
      } else {
        this.recordLeaf(last.origin, last.orientation, index);
      }
    }

    if (level === branch.levels) {
      if (!broken) {
        this.growLeaves(sections, index);
      }
    } else if (level < branch.levels) {
      const share = grown / bud.sectionCount;
      this.growChildren(
        Math.round(branch.children[level] * share),
        level + 1,
        sections,
        index,
        limb,
      );
    }
  }

  /** Where along the sections a share {@code t} of the way lies: its centre, orientation and radius. */
  private along(sections: Section[], t: number): Section {
    const k = Math.floor(t * (sections.length - 1));
    const a = sections[k];
    const b = k === sections.length - 1 ? a : sections[k + 1];
    const alpha = (t - k / (sections.length - 1)) * (sections.length - 1);
    return {
      origin: lerp(a.origin, b.origin, alpha),
      orientation: slerp(a.orientation, b.orientation, alpha),
      radius: (1 - alpha) * a.radius + alpha * b.radius,
    };
  }

  /** A random order of 0 to {@code count} - 1. */
  private shuffled(count: number): number[] {
    const order = Array.from({ length: count }, (_, k) => k);
    for (let k = count - 1; k > 0; k--) {
      const j = Math.floor(this.rand() * (k + 1));
      [order[k], order[j]] = [order[j], order[k]];
    }
    return order;
  }

  /**
   * The orientations of {@code count} things growing off the sections, spread evenly along them from {@code start}
   * and round them (each its own slot of height and of angle, jittered within it, the two slots unrelated), at
   * {@code angle} degrees from the parent.
   */
  private spread(
    sections: Section[],
    count: number,
    start: number,
    angle: number,
  ): { at: number; section: Section; orientation: Quat }[] {
    const offset = this.rand();
    const step = (1 - start) / count;
    const slots = this.shuffled(count);
    return Array.from({ length: count }, (_, i) => {
      const at = start + (i + this.rand()) * step;
      const section = this.along(sections, Math.min(at, 1));
      const turn = 2 * Math.PI * (offset + (slots[i] + this.between(-0.5, 0.5)) / count);
      const orientation = multiply(
        section.orientation,
        multiply(axisAngle(UP, turn), axisAngle(ACROSS, angle * DEGREES)),
      );
      return { at, section, orientation };
    });
  }

  private growChildren(
    count: number,
    level: number,
    sections: Section[],
    parent: number,
    limb: number,
  ): void {
    const { branch, type } = this.options;
    for (const child of this.spread(sections, count, branch.start[level], branch.angle[level])) {
      this.queue.push({
        origin: child.section.origin,
        orientation: toEuler(child.orientation),
        // An evergreen's branches are the shorter the higher up they grow.
        length: branch.length[level] * (type === 'evergreen' ? 1 - child.at : 1),
        radius: branch.radius[level] * child.section.radius,
        level,
        sectionCount: branch.sections[level],
        parent,
        limb: level === 1 ? -1 : limb,
      });
    }
  }

  private growLeaves(sections: Section[], branch: number): void {
    const leaves = this.options.leaves;
    if (leaves.count <= 0) {
      return;
    }
    for (const leaf of this.spread(sections, leaves.count, leaves.start, leaves.angle)) {
      this.recordLeaf(leaf.section.origin, leaf.orientation, branch);
    }
  }

  private recordLeaf(origin: Vec3, orientation: Quat, branch: number): void {
    const leaves = this.options.leaves;
    if (leaves.count <= 0) {
      return;
    }
    const size = leaves.size * (1 + this.between(-leaves.sizeVariance, leaves.sizeVariance));
    this.skeleton.leaves.push({ origin, orientation, size, branch });
  }
}
