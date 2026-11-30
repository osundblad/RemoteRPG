import { grow, LeafType, Skeleton, TreeOptions } from './ez-tree/skeleton';
import { normalize, Quat, rotate, multiply, axisAngle, Vec3, vec3, dot } from './ez-tree/math';
import {
  ASH_LARGE,
  ASH_MEDIUM,
  ASPEN_LARGE,
  BUSH_1,
  BUSH_2,
  BUSH_3,
  OAK_LARGE,
  OAK_MEDIUM,
  PINE_LARGE,
  PINE_MEDIUM,
} from './ez-tree/presets';
import { hash, random } from './noise';
import { mixColors, rgba, shade } from './object-generator';
import { drawLayered, softInk } from './realism';
import { Point, tracePolygon } from './shapes';
import { leafTones, Scheme, Tone, TREE_SCHEMES } from './tree-schemes';
import { Tree } from './trees-classic';

/**
 * Trees grown as EZ-Tree grows them (ez-tree/skeleton.ts) and seen from straight above: the branches as tapering bark,
 * the leaves as small leaves (or tufts of needles) at their places and angles, each lit by which way it faces and
 * shaded by how deep under the canopy it lies, the highest drawn last. A real structure of branches shows through the
 * gaps, and a dead tree is the same tree with its leaves gone and some branches broken off.
 */

/** The kinds of trees grown; a palm is drawn as before (trees.ts). */
export type GrownKind = 'leafy' | 'pine' | 'dead' | 'bush';

/** The species each kind grows as, one picked by the seed. */
const SPECIES: Record<GrownKind, readonly TreeOptions[]> = {
  leafy: [OAK_MEDIUM, OAK_LARGE, ASH_MEDIUM, ASH_LARGE, ASPEN_LARGE],
  pine: [PINE_MEDIUM, PINE_LARGE],
  bush: [BUSH_1, BUSH_2, BUSH_3],
  dead: [OAK_MEDIUM, OAK_LARGE, ASH_MEDIUM, ASH_LARGE],
};

/** A dead tree: the species without its leaves, its branches broken off now and then, the thin ones most. */
function dead(options: TreeOptions): TreeOptions {
  return {
    ...options,
    branch: { ...options.branch, broken: [0, 0.08, 0.18, 0.4] },
    leaves: { ...options.leaves, count: 0 },
  };
}

/** The options a tree of {@code kind} grows with, picked by its seed. */
export function speciesOf(kind: GrownKind, seed: number): TreeOptions {
  const species = SPECIES[kind];
  const options = species[hash(seed, 3, 0x9e3779b9) % species.length];
  return kind === 'dead' ? dead(options) : options;
}

/** The light, in the tree's space (x across, y up, z down the picture): from the top left and above. */
const LIGHT = normalize(vec3(-0.55, 0.55, -0.65));

/** A part of the tree to draw, the lowest first. */
type Part =
  | {
      kind: 'bark';
      height: number;
      from: Point;
      to: Point;
      r0: number;
      r1: number;
      lit: number;
      depth: number;
      end: 'none' | 'joint' | 'broken';
      snow: number;
      /** Whether it is of the trunk rather than a branch. */
      trunk: boolean;
    }
  | {
      kind: 'leaf';
      height: number;
      base: Point;
      across: Point;
      along: Point;
      /** Pulls the points of the leaf that lie far out in, within the picture (see {@link fitWithin}). */
      warp: (p: Point) => Point;
      tone: Tone;
      shade: number;
      accent: boolean;
    };

/**
 * Pulls points that lie far from the middle (c, c) in, smoothly, so that none lies farther than {@code r}: those within
 * most of the radius stay where they are.
 */
export function fitWithin(c: number, r: number): (p: Point) => Point {
  const knee = r * 0.8;
  const room = r - knee;
  return (p) => {
    const dx = p.x - c;
    const dy = p.y - c;
    const d = Math.hypot(dx, dy);
    if (d <= knee) {
      return p;
    }
    const k = (knee + room * Math.tanh((d - knee) / room)) / d;
    return { x: c + dx * k, y: c + dy * k };
  };
}

/** How far below the canopy a point lies, from the heights of the highest leaves and branches over it. */
class Canopy {
  private readonly top: Float32Array;

  constructor(
    private readonly cells: number,
    private readonly reach: number,
  ) {
    this.top = new Float32Array(cells * cells).fill(-Infinity);
  }

  private cell(x: number, z: number): number {
    const n = this.cells;
    const i = Math.min(n - 1, Math.max(0, Math.floor(((x / this.reach + 1) / 2) * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(((z / this.reach + 1) / 2) * n)));
    return j * n + i;
  }

  raise(p: Vec3): void {
    const k = this.cell(p.x, p.z);
    this.top[k] = Math.max(this.top[k], p.y);
  }

  /** How far below the canopy the point lies; the highest of it and its neighbours counts, so hollows are shaded. */
  depth(p: Vec3): number {
    const n = this.cells;
    const k = this.cell(p.x, p.z);
    const i = k % n;
    const j = Math.floor(k / n);
    let top = p.y;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii >= 0 && jj >= 0 && ii < n && jj < n) {
          top = Math.max(top, this.top[jj * n + ii]);
        }
      }
    }
    return top - p.y;
  }
}

/** Draws a tree of {@code kind}, grown from its seed as one of the kind's species, from above (see {@link drawGrown}). */
export function grownTree(tree: Tree, kind: GrownKind): void {
  // A dead tree's wood is weathered grey.
  const wood = kind === 'dead' ? mixColors(tree.scheme.bark, '#8f887c', 0.4) : tree.scheme.bark;
  drawGrown(tree, speciesOf(kind, tree.seed), wood);
}

/** The most leaves drawn: a tree that grows more has fewer, larger ones drawn, so it draws in good time. */
export const MAX_LEAVES = 8000;

/**
 * Draws a tree grown with {@code options} from its seed, from above, its bark {@code wood}: fitted round the middle of
 * the picture so that most of its leaves (or twigs, when it has none) lie within the crown's radius, the rest pulled in.
 * A tree without leaves is drawn with thicker limbs than it grew: bare, they are all there is to see. Only its trunk, or
 * all but its trunk, when the tree's {@link Tree.part} says so.
 */
export function drawGrown(tree: Tree, options: TreeOptions, wood: string): void {
  const { ctx, c, r, scheme, seed } = tree;
  const skeleton = grow(options, seed);
  const needles = options.leaves.type === 'pine';
  const rand = random(seed ^ 0x2545f491);
  // The tree turned about its trunk, so the light falls on each from a side of its own.
  const turn = axisAngle(vec3(0, 1, 0), rand() * Math.PI * 2);
  const turned = (p: Vec3) => rotate(p, turn);
  const branches = skeleton.branches.map((b) => ({
    ...b,
    sections: b.sections.map((s) => ({ ...s, origin: turned(s.origin) })),
  }));
  // Very many leaves are thinned out evenly, the rest larger so the crown stays as full.
  const stride = Math.ceil(skeleton.leaves.length / MAX_LEAVES);
  const leaves = skeleton.leaves
    .filter((_, i) => i % stride === 0)
    .map((l) => ({
      ...l,
      origin: turned(l.origin),
      orientation: multiply(turn, l.orientation),
      size: l.size * Math.sqrt(stride),
    }));
  const quads = leaves.flatMap((leaf) =>
    leafQuads(leaf.orientation, leaf.size * (needles ? 1 : SPRIG_SCALE), options.leaves.double).map(
      (q) => ({
        leaf,
        ...q,
      }),
    ),
  );

  // How far the tree reaches from its trunk, seen from above: most of it, so a stray sprig does not shrink the rest.
  const reaches = quads.length
    ? quads.map((q) => Math.max(...q.corners(q.leaf.origin).map((p) => Math.hypot(p.x, p.z))))
    : branches.flatMap((b) => b.sections.map((s) => Math.hypot(s.origin.x, s.origin.z) + s.radius));
  reaches.sort((a, b) => a - b);
  const reach = reaches[Math.floor((reaches.length - 1) * (quads.length ? 0.95 : 0.9))] || 1;
  const k = (r * 0.94) / reach;
  const at = (p: Vec3): Point => ({ x: c + p.x * k, y: c + p.z * k });
  const flat = (v: Vec3): Point => ({ x: v.x * k, y: v.z * k });
  const warp = fitWithin(c, r);

  // The canopy's top, from every leaf and branch.
  const canopy = new Canopy(24, reach);
  for (const b of branches) {
    b.sections.forEach((s) => canopy.raise(s.origin));
  }
  quads.forEach((q) => canopy.raise(q.leaf.origin));
  const leafSize = skeleton.leaves.length
    ? skeleton.leaves.reduce((sum, l) => sum + l.size, 0) / skeleton.leaves.length
    : reach * 0.05;

  const tones = clumpTones(scheme, seed, skeleton);
  const bare = quads.length === 0;
  const thickness = bare ? 1.8 : 1.2;
  const parts: Part[] = [];
  const winter = scheme === TREE_SCHEMES['winter'];
  for (const b of branches) {
    const last = b.sections.length - 1;
    for (let i = 0; i < last; i++) {
      const s0 = b.sections[i];
      const s1 = b.sections[i + 1];
      const along = normalize({
        x: s1.origin.x - s0.origin.x,
        y: s1.origin.y - s0.origin.y,
        z: s1.origin.z - s0.origin.z,
      });
      // A cylinder's lit side: the more it lies across the light, the brighter.
      const lit = Math.sqrt(Math.max(0, 1 - dot(along, LIGHT) ** 2));
      const mid = {
        x: (s0.origin.x + s1.origin.x) / 2,
        y: (s0.origin.y + s1.origin.y) / 2,
        z: (s0.origin.z + s1.origin.z) / 2,
      };
      parts.push({
        kind: 'bark',
        height: Math.max(s0.origin.y, s1.origin.y),
        from: warp(at(s0.origin)),
        to: warp(at(s1.origin)),
        r0: s0.radius * k * thickness,
        r1: s1.radius * k * thickness,
        lit,
        depth: canopy.depth(mid) / (leafSize * 4),
        end: i === last - 1 ? (b.broken ? 'broken' : 'none') : 'joint',
        // Snow lies on the branches that lie flattest.
        snow: winter ? Math.max(0, 1 - Math.abs(along.y) * 1.6) : 0,
        trunk: b.level === 0,
      });
    }
  }
  for (const q of quads) {
    const leaf = q.leaf;
    // Both sides of a leaf are lit alike: the one facing up counts.
    const normal = q.normal.y < 0 ? { x: -q.normal.x, y: -q.normal.y, z: -q.normal.z } : q.normal;
    const facing = Math.max(0, dot(normal, LIGHT));
    const depth = canopy.depth(leaf.origin) / (leafSize * 3);
    // Lit by how it faces the light, and by how near the top of the canopy it is: deep in the crown is in shade.
    const shadeValue =
      0.08 + facing * 0.42 + Math.exp(-depth * 1.4) * 0.45 + (rand() - 0.5) * 0.14 - 0.1;
    parts.push({
      kind: 'leaf',
      height: leaf.origin.y,
      base: at(leaf.origin),
      across: flat(q.across),
      along: flat(q.along),
      warp,
      tone: tones(leaf.branch),
      shade: Math.min(1, Math.max(0, shadeValue)),
      accent: !!scheme.accent && depth < 0.6 && rand() < (winter ? 0.3 : 0.12),
    });
  }
  parts.sort((a, b) => a.height - b.height);
  // The trunk alone, or all but the trunk (the tree's part): fitted as the whole tree is, so the two line up.
  const part = tree.part ?? 'whole';
  const trunk = (p: Part) => p.kind === 'bark' && p.trunk;
  const shown = part === 'whole' ? parts : parts.filter((p) => trunk(p) === (part === 'trunk'));

  const sprig = SPRIGS[options.leaves.type];
  const colors = new Colors();
  drawLayered(ctx, r * (bare ? 0.07 : 0.09), (g) => {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    for (const part of shown) {
      if (part.kind === 'bark') {
        bark(g, part, wood, scheme.accent, colors);
      } else if (needles) {
        needleTuft(g, part, scheme, colors);
      } else {
        broadLeaf(g, part, scheme, colors, sprig);
      }
    }
  });
}

/** A leaf's squares (two at right angles, or one): their sides across and along it, and the way they face. */
function leafQuads(orientation: Quat, size: number, double: boolean) {
  const turns = double ? [0, Math.PI / 2] : [0];
  return turns.map((turn) => {
    const q = multiply(orientation, axisAngle(vec3(0, 1, 0), turn));
    const across = rotate(vec3(size, 0, 0), q);
    const along = rotate(vec3(0, size, 0), q);
    const normal = rotate(vec3(0, 0, 1), q);
    return {
      across,
      along,
      normal,
      corners: (o: Vec3): Vec3[] => [
        { x: o.x - across.x / 2, y: o.y - across.y / 2, z: o.z - across.z / 2 },
        { x: o.x + across.x / 2, y: o.y + across.y / 2, z: o.z + across.z / 2 },
        {
          x: o.x + across.x / 2 + along.x,
          y: o.y + across.y / 2 + along.y,
          z: o.z + across.z / 2 + along.z,
        },
        {
          x: o.x - across.x / 2 + along.x,
          y: o.y - across.y / 2 + along.y,
          z: o.z - across.z / 2 + along.z,
        },
      ],
    };
  });
}

/**
 * The color of each branch's leaves: the scheme's own, or in autumn one of the tree's colors for all the twigs of a
 * branch (those growing from the same parent), so the crown turns in clumps.
 */
export function clumpTones(
  scheme: Scheme,
  seed: number,
  skeleton: Skeleton,
): (branch: number) => Tone {
  const tones = leafTones(scheme, seed);
  if (!tones) {
    return () => scheme;
  }
  return (branch) => {
    const parent = skeleton.branches[branch].parent;
    return tones[hash(parent >= 0 ? parent : branch, 11, seed) % tones.length];
  };
}

/** Colors made once each: a tone's shade at a few steps of light, as text for the canvas. */
class Colors {
  private readonly made = new Map<string, string>();

  /** The tone at {@code t} from its dark (0) through its middle to its light (1), in 24 steps. */
  of(tone: Tone, t: number): string {
    const step = Math.round(Math.min(1, Math.max(0, t)) * 24);
    const key = `${tone.dark}${tone.base}${tone.light}${step}`;
    let color = this.made.get(key);
    if (!color) {
      const s = step / 24;
      color =
        s < 0.5
          ? mixColors(tone.dark, tone.base, s * 2)
          : mixColors(tone.base, tone.light, (s - 0.5) * 2);
      this.made.set(key, color);
    }
    return color;
  }
}

/** A leaf's point at (u across, from -1/2 to 1/2; v along, from 0 at its stalk to 1 at its tip). */
const leafPoint = (p: Extract<Part, { kind: 'leaf' }>, u: number, v: number): Point =>
  p.warp({
    x: p.base.x + p.across.x * u + p.along.x * v,
    y: p.base.y + p.across.y * u + p.along.y * v,
  });

/** A leaf of a sprig, in the sprig's square: where it leaves the twig, the way it points, and its length. */
interface SprigLeaf {
  u: number;
  v: number;
  du: number;
  dv: number;
  length: number;
}

/**
 * The leaves of a sprig, in the sprig's square (u across, from -1/2 to 1/2; v along, from 0 to 1), alternating along
 * its twig with one at its tip, and how wide they are for their length.
 */
interface Sprig {
  leaves: readonly SprigLeaf[];
  width: number;
}

/** The sprigs of the kinds of broad leaves: an ash's many narrow leaflets, an oak's broad leaves, an aspen's round ones. */
const SPRIGS: Record<LeafType, Sprig> = {
  ash: {
    width: 0.34,
    leaves: [
      { u: 0, v: 0.1, du: -0.85, dv: 0.5, length: 0.34 },
      { u: 0, v: 0.18, du: 0.85, dv: 0.5, length: 0.36 },
      { u: 0, v: 0.3, du: -0.8, dv: 0.6, length: 0.4 },
      { u: 0, v: 0.4, du: 0.8, dv: 0.6, length: 0.42 },
      { u: 0, v: 0.52, du: -0.75, dv: 0.66, length: 0.4 },
      { u: 0, v: 0.62, du: 0.75, dv: 0.66, length: 0.38 },
      { u: 0, v: 0.7, du: 0, dv: 1, length: 0.3 },
    ],
  },
  oak: {
    width: 0.62,
    leaves: [
      { u: 0, v: 0.12, du: -0.8, dv: 0.6, length: 0.42 },
      { u: 0, v: 0.28, du: 0.8, dv: 0.6, length: 0.46 },
      { u: 0, v: 0.44, du: -0.7, dv: 0.71, length: 0.44 },
      { u: 0, v: 0.56, du: 0.7, dv: 0.71, length: 0.4 },
      { u: 0, v: 0.62, du: 0, dv: 1, length: 0.38 },
    ],
  },
  aspen: {
    width: 0.85,
    leaves: [
      { u: 0, v: 0.18, du: -0.75, dv: 0.66, length: 0.36 },
      { u: 0, v: 0.36, du: 0.75, dv: 0.66, length: 0.38 },
      { u: 0, v: 0.52, du: -0.6, dv: 0.8, length: 0.34 },
      { u: 0, v: 0.66, du: 0.6, dv: 0.8, length: 0.32 },
      { u: 0, v: 0.7, du: 0, dv: 1, length: 0.3 },
    ],
  },
  // A pine's needles are drawn as tufts (see needleTuft); this is used where its leaves are drawn as broad ones.
  pine: { width: 0.2, leaves: [{ u: 0, v: 0.05, du: 0, dv: 1, length: 0.9 }] },
};

/** How much bigger a sprig is drawn than EZ-Tree's leaf: its leaves are a picture of a sprig filling the square. */
const SPRIG_SCALE = 1.5;

/**
 * A sprig of broad leaves: a few pointed ovals alternating along a twig, foreshortened as the sprig is turned, in its
 * tone lit as it faces; blossoms, or snow, on some.
 */
function broadLeaf(
  g: CanvasRenderingContext2D,
  p: Extract<Part, { kind: 'leaf' }>,
  scheme: Scheme,
  colors: Colors,
  sprig: Sprig,
): void {
  const at = (u: number, v: number) => leafPoint(p, u, v);
  g.beginPath();
  for (const leaf of sprig.leaves) {
    const tipU = leaf.u + leaf.du * leaf.length;
    const tipV = leaf.v + leaf.dv * leaf.length;
    // Half the leaf's width, across it.
    const wu = -leaf.dv * leaf.length * sprig.width;
    const wv = leaf.du * leaf.length * sprig.width;
    const midU = (leaf.u + tipU) / 2;
    const midV = (leaf.v + tipV) / 2;
    const base = at(leaf.u, leaf.v);
    const tip = at(tipU, tipV);
    const side1 = at(midU + wu, midV + wv);
    const side2 = at(midU - wu, midV - wv);
    g.moveTo(base.x, base.y);
    g.quadraticCurveTo(side1.x, side1.y, tip.x, tip.y);
    g.quadraticCurveTo(side2.x, side2.y, base.x, base.y);
  }
  let color = colors.of(p.tone, p.shade);
  if (p.accent && scheme.accent) {
    color = mixColors(color, scheme.accent, scheme === TREE_SCHEMES['winter'] ? 0.55 : 0.85);
  }
  g.fillStyle = color;
  g.fill();
}

/** A tuft of needles: thin strokes fanning out from the twig, in the needles' tone lit as they face. */
function needleTuft(
  g: CanvasRenderingContext2D,
  p: Extract<Part, { kind: 'leaf' }>,
  scheme: Scheme,
  colors: Colors,
): void {
  const width = Math.max(0.7, Math.hypot(p.across.x, p.across.y) * 0.08);
  let color = colors.of(p.tone, p.shade);
  if (p.accent && scheme.accent) {
    color = mixColors(color, scheme.accent, 0.7);
  }
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  for (const u of [-0.45, -0.2, 0.05, 0.3, 0.5]) {
    const from = leafPoint(p, u * 0.15, 0);
    const to = leafPoint(p, u, 0.95 - Math.abs(u) * 0.3);
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
  }
  g.stroke();
}

/** How much lighter than its branch the end of a broken one is: a little, so the break shows but matches the bark. */
export const BROKEN_LIGHTER = 0.12;

/**
 * A piece of a branch between two of its sections: tapering bark lit along its side towards the light, darker the
 * deeper under the canopy it lies; its far end rounded to join the next piece, or broken off.
 */
function bark(
  g: CanvasRenderingContext2D,
  p: Extract<Part, { kind: 'bark' }>,
  wood: string,
  snow: string | null,
  colors: Colors,
): void {
  // Even the thinnest twig shows.
  const r0 = Math.max(0.35, p.r0);
  const r1 = Math.max(0.3, p.r1);
  const dx = p.to.x - p.from.x;
  const dy = p.to.y - p.from.y;
  const len = Math.hypot(dx, dy);
  const tone = barkTone(wood, 0.15 + Math.exp(-p.depth) * 0.4 + p.lit * 0.25);
  if (len < 0.01) {
    g.fillStyle = colors.of(tone, 0.5);
    g.beginPath();
    g.arc(p.to.x, p.to.y, Math.max(r0, r1), 0, Math.PI * 2);
    g.fill();
    return;
  }
  const nx = -dy / len;
  const ny = dx / len;
  const outline = [
    { x: p.from.x + nx * r0, y: p.from.y + ny * r0 },
    { x: p.to.x + nx * r1, y: p.to.y + ny * r1 },
    { x: p.to.x - nx * r1, y: p.to.y - ny * r1 },
    { x: p.from.x - nx * r0, y: p.from.y - ny * r0 },
  ];
  tracePolygon(g, outline);
  g.fillStyle = colors.of(tone, 0.5);
  g.fill();
  if (p.end !== 'none') {
    g.beginPath();
    g.arc(p.to.x, p.to.y, r1, 0, Math.PI * 2);
    g.fill();
  }
  // The side towards the light catches it; the other is in shade.
  const lit = nx * LIGHT.x + ny * LIGHT.z > 0 ? 1 : -1;
  if (r0 > 1.5) {
    const edge = (side: number, inset: number, color: string, width: number) => {
      g.beginPath();
      g.moveTo(p.from.x + nx * r0 * side * inset, p.from.y + ny * r0 * side * inset);
      g.lineTo(p.to.x + nx * r1 * side * inset, p.to.y + ny * r1 * side * inset);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.stroke();
    };
    edge(-lit, 0.55, rgba(shade(wood, -0.5), 0.5), Math.max(0.6, r1 * 0.5));
    edge(lit, 0.5, rgba(colors.of(tone, 0.9), 0.55), Math.max(0.6, r1 * 0.35));
    if (p.snow > 0 && snow) {
      edge(lit, 0.35, rgba(snow, 0.85 * p.snow), Math.max(0.8, r1 * 0.6));
    }
  }
  if (p.end === 'broken') {
    // Where it broke off: the branch's own color, a little lighter, within a soft rim of its bark.
    g.beginPath();
    g.arc(p.to.x, p.to.y, r1 * 0.85, 0, Math.PI * 2);
    g.fillStyle = shade(colors.of(tone, 0.5), BROKEN_LIGHTER);
    g.fill();
    g.strokeStyle = softInk(shade(wood, -0.5), 0.3);
    g.lineWidth = 0.6;
    g.stroke();
  }
}

/** The bark's shades as a tone, lighter where more light reaches it ({@code light} from 0 to 1). */
function barkTone(bark: string, light: number): Tone {
  // In fine steps, so a branch's pieces darken smoothly as it goes deeper into the crown.
  const l = Math.round(Math.min(1, Math.max(0, light)) * 32) / 32;
  return {
    dark: shade(bark, -0.55),
    base: shade(bark, -0.35 + l * 0.45),
    light: shade(bark, 0.35),
  };
}

/** For tests: the grown skeleton a tree of {@code kind} draws. */
export function skeletonOf(kind: GrownKind, seed: number): Skeleton {
  return grow(speciesOf(kind, seed), seed);
}
