import { between, perlin, random, Random, wholeBetween } from './noise';
import {
  baseSpec,
  detailLevel,
  flag,
  mixColors,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  rgba,
  Settings,
  shade,
  text,
} from './object-generator';
import { foliage } from './foliage';
import * as classic from './trees-classic';
import { Tree, TreePart, trunkFoot } from './trees-classic';
import { leafTones, Scheme, schemeFor, TREE_SCHEMES } from './tree-schemes';
import { drawLayered, softInk, withCastShadow } from './realism';
import { grownTree } from './trees-grown';
import { Point, tracePolygon } from './shapes';

/** Trees and bushes seen from above, round objects as wide as they are tall. */

export { TREE_SCHEMES } from './tree-schemes';

const TYPES = [
  { value: 'leafy', label: 'Leafy tree', name: 'Tree' },
  { value: 'pine', label: 'Pine', name: 'Pine' },
  { value: 'palm', label: 'Palm', name: 'Palm' },
  { value: 'dead', label: 'Dead tree', name: 'Dead tree' },
  { value: 'bush', label: 'Bush', name: 'Bush' },
];

export const TREES: ObjectGenerator = {
  id: 'tree',
  label: 'Trees',
  fields: [
    { key: 'type', label: 'Type', type: 'select', options: TYPES },
    {
      key: 'scheme',
      label: 'Colors',
      type: 'select',
      options: [
        { value: 'summer', label: 'Summer' },
        { value: 'spring', label: 'Spring, in bloom' },
        { value: 'autumn', label: 'Autumn' },
        { value: 'winter', label: 'Winter, snowy' },
        { value: 'dark', label: 'Dark forest' },
      ],
    },
    { key: 'size', label: 'Size (squares across)', type: 'number', min: 0.5, max: 12, step: 0.5 },
    {
      key: 'blocksVision',
      label: 'Blocks vision',
      type: 'checkbox',
      title: 'With fog of war, the PCs cannot see past it',
    },
    {
      key: 'overhead',
      label: 'Over the tokens',
      type: 'checkbox',
      title:
        'The crown drawn over the tokens, and see-through while a token is under it; the trunk beneath them',
    },
  ],
  defaults: { type: 'leafy', scheme: 'summer', size: 3, blocksVision: false, overhead: true },

  spec(settings: Settings): ObjectSpec {
    const size = numberSetting(TREES, 'size', settings);
    const colors = scheme(settings);
    return baseSpec({
      name: TYPES.find((t) => t.value === text(settings, 'type'))?.name ?? 'Tree',
      width: size,
      height: size,
      round: true,
      color: colors.base,
      blocksVision: flag(settings, 'blocksVision'),
      // Over the tokens, its crown is over them and its trunk beneath them; a bush has no trunk to show.
      image: !flag(settings, 'overhead') || hasTrunk(settings),
      overhead: flag(settings, 'overhead'),
    });
  },

  detailLevels: 3,

  /** The tree over the tokens: all but its trunk, which is beneath them (a bush whole). */
  drawOverhead(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    drawTree(ctx, settings, seed, hasTrunk(settings) ? 'crown' : 'whole');
  },

  /** The tree beneath the tokens: the whole tree, or only its trunk when the rest is over them. */
  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    drawTree(ctx, settings, seed, flag(settings, 'overhead') ? 'trunk' : 'whole');
  },
};

/** Whether the tree has a trunk to draw beneath the tokens: every kind but a bush. */
const hasTrunk = (settings: Settings) => text(settings, 'type', 'leafy') !== 'bush';

/** How wide the foot of each kind's trunk is drawn, as a share of the crown's radius (see {@link trunkFoot}). */
const FOOT: Record<string, number> = { leafy: 0.08, pine: 0.06, palm: 0.06 };

/**
 * Draws {@code part} of the tree the settings describe (see {@link TreePart}). The trees drawn as shapes or pixel by
 * pixel have no trunk of their own under their crowns: theirs is drawn as its foot; a dead tree's is the disc its
 * branches fork from.
 */
function drawTree(
  ctx: CanvasRenderingContext2D,
  settings: Settings,
  seed: number,
  part: TreePart,
): void {
  const size = numberSetting(TREES, 'size', settings) * PX_PER_SQUARE;
  const tree: Tree = {
    ctx,
    c: size / 2,
    r: size * 0.44,
    scheme: scheme(settings),
    seed,
    rand: random(seed),
    part,
  };
  const type = text(settings, 'type', 'leafy');
  // The level of detail: 1 for the trees drawn as shapes, 2 for the detailed ones, 3 (the default) for the trees
  // grown branch by branch (trees-grown.ts; a palm as at the second level).
  const level = detailLevel(TREES, settings);
  if (level === 3 && type !== 'palm') {
    return grownTree(tree, type === 'pine' || type === 'dead' || type === 'bush' ? type : 'leafy');
  }
  if (part === 'trunk' && type !== 'dead') {
    return trunkFoot(tree, tree.r * (FOOT[type] ?? FOOT['leafy']));
  }
  if (level === 1) {
    // The first level: the trees drawn as shapes, as they were.
    switch (type) {
      case 'pine':
        return classic.pine(tree);
      case 'palm':
        return classic.palm(tree);
      case 'dead':
        return classic.dead(tree);
      case 'bush':
        return classic.bush(tree, classic.bushClumps(tree.c, tree.r, tree.rand));
      default:
        return classic.leafy(tree);
    }
  }
  switch (type) {
    case 'pine':
      return pine(tree);
    case 'palm':
      return palm(tree);
    case 'dead':
      return dead(tree);
    case 'bush':
      return bush(tree);
    default:
      return leafy(tree);
  }
}

function scheme(settings: Settings): Scheme {
  const chosen = TREE_SCHEMES[text(settings, 'scheme', 'summer')] ?? TREE_SCHEMES['summer'];
  return schemeFor(chosen, text(settings, 'type', 'leafy'));
}

/**
 * The colors the pixel-drawn foliage takes from a scheme: snow lies on the lit tops in winter, and in autumn each
 * clump of leaves turns a color of its own.
 */
const foliageColors = (scheme: Scheme, seed: number) => ({
  ...scheme,
  snow: scheme === TREE_SCHEMES['winter'],
  tones: leafTones(scheme, seed),
});

/**
 * Draws pixel-drawn foliage (see foliage.ts) with its soft shadow on the ground; false where it cannot be made
 * (tests), so the caller draws the crown as shapes instead.
 */
function drawFoliage(
  ctx: CanvasRenderingContext2D,
  canopy: OffscreenCanvas | null,
  c: number,
  r: number,
): boolean {
  if (!canopy) {
    return false;
  }
  withCastShadow(ctx, r * 0.1, () => ctx.drawImage(canopy, 0, 0, c * 2, c * 2));
  return true;
}

/**
 * A broadleaf crown: clumps of leaves lit from the top left, drawn pixel by pixel; as shapes (the first level's crown)
 * where that cannot be done.
 */
function leafy(tree: Tree): void {
  const { ctx, c, r, scheme, seed } = tree;
  if (
    !drawFoliage(ctx, foliage('leafy', c * 2, r * 0.95, foliageColors(scheme, seed), seed), c, r)
  ) {
    classic.leafy(tree);
  }
}

/** A pine: a dense star of branch tips drawn pixel by pixel; as shapes where that cannot be done. */
function pine(tree: Tree): void {
  const { ctx, c, r, scheme, seed } = tree;
  if (
    !drawFoliage(ctx, foliage('pine', c * 2, r * 0.97, foliageColors(scheme, seed), seed), c, r)
  ) {
    classic.pine(tree);
  }
}

/** A bush: a few clumps of foliage drawn pixel by pixel; as shapes where that cannot be done. */
function bush(tree: Tree): void {
  const { ctx, c, r, scheme, seed, rand } = tree;
  const clumps = classic.bushClumps(c, r, rand);
  if (
    !drawFoliage(ctx, foliage('bush', c * 2, r, foliageColors(scheme, seed), seed, clumps), c, r)
  ) {
    classic.bush(tree, clumps);
  }
}

/** The direction the light comes from, on the picture: the top left. */
const TOWARDS_LIGHT = { x: -Math.SQRT1_2, y: -Math.SQRT1_2 };

/** A frond of a palm: its direction, length, sideways bend, and whether it is a dry one hanging below the rest. */
interface Frond {
  angle: number;
  length: number;
  bend: number;
  dry: boolean;
}

/**
 * A palm from above: feathered fronds radiating from the top of the trunk, each a curved midrib with many narrow
 * leaflets angled forward along it, lit by which way they face; a dry brown frond or two below the green ones, and
 * coconuts in the middle. The fronds cast one soft shadow on the ground.
 */
function palm({ ctx, c, r, scheme, rand }: Tree): void {
  const count = wholeBetween(rand, 12, 16);
  const start = rand() * Math.PI * 2;
  const fronds: Frond[] = Array.from({ length: count }, (_, i) => ({
    angle: start + (i / count) * Math.PI * 2 + between(rand, -0.3, 0.3),
    // Some fronds young and short, or broken off.
    length: r * (rand() < 0.2 ? between(rand, 0.45, 0.65) : between(rand, 0.75, 0.97)),
    bend: between(rand, -0.35, 0.35),
    dry: i < 3 && rand() < 0.6,
  }));
  // Dry fronds hang lowest, then the green ones in a random order of height.
  const order = fronds
    .map((f) => ({ f, height: f.dry ? -1 : rand() }))
    .sort((a, b) => a.height - b.height);
  drawLayered(ctx, r * 0.09, (g) => {
    order.forEach(({ f }, k) => frond(g, c, f, scheme, rand, k / order.length));
    palmCrown(g, c, r, scheme, rand);
  });
}

/** A point along a frond's midrib, t from 0 at the trunk to 1 at its tip, and the way the midrib runs there. */
function midrib(c: number, f: Frond, t: number): { x: number; y: number; tx: number; ty: number } {
  const dx = Math.cos(f.angle);
  const dy = Math.sin(f.angle);
  const along = t * f.length;
  const sideways = f.bend * f.length * t * t;
  // The tangent: along the frond, turning with its bend.
  const tx = dx * f.length - dy * 2 * f.bend * f.length * t;
  const ty = dy * f.length + dx * 2 * f.bend * f.length * t;
  const len = Math.hypot(tx, ty) || 1;
  return {
    x: c + dx * along - dy * sideways,
    y: c + dy * along + dx * sideways,
    tx: tx / len,
    ty: ty / len,
  };
}

/**
 * One frond: its leaflets on both sides of the midrib, angled forward and shortening towards the tip, a few missing;
 * each shaded by how much it faces the light, higher fronds lighter; then the midrib over them.
 */
function frond(
  g: CanvasRenderingContext2D,
  c: number,
  f: Frond,
  scheme: Scheme,
  rand: Random,
  height: number,
): void {
  const dark = f.dry ? '#5e4a2c' : scheme.dark;
  const light = f.dry ? '#b89a62' : scheme.light;
  const steps = 40;
  for (let k = 2; k <= steps; k++) {
    const t = k / steps;
    const p = midrib(c, f, t);
    for (const side of [-1, 1]) {
      if (rand() < (f.dry ? 0.25 : 0.07)) {
        continue; // a leaflet torn off
      }
      const length =
        f.length *
        0.27 *
        Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.6 *
        between(rand, 0.75, 1.1);
      // Leaflets droop: they leave the midrib at a slant and hang forward, those near the tip more.
      const spread = side * (0.85 - t * 0.4 + between(rand, -0.1, 0.1));
      const dx = p.tx * Math.cos(spread) - p.ty * Math.sin(spread);
      const dy = p.tx * Math.sin(spread) + p.ty * Math.cos(spread);
      // The leaflet curves back a little towards the frond's tip.
      const tip = {
        x: p.x + dx * length + p.tx * length * 0.45,
        y: p.y + dy * length + p.ty * length * 0.45,
      };
      const bendAt = { x: p.x + dx * length * 0.6, y: p.y + dy * length * 0.6 };
      const nx = -dy * length * 0.09;
      const ny = dx * length * 0.09;
      g.beginPath();
      g.moveTo(p.x + nx * 0.3, p.y + ny * 0.3);
      g.quadraticCurveTo(bendAt.x + nx, bendAt.y + ny, tip.x, tip.y);
      g.quadraticCurveTo(bendAt.x - nx, bendAt.y - ny, p.x - nx * 0.3, p.y - ny * 0.3);
      g.closePath();
      const facing = 0.5 + 0.5 * (dx * TOWARDS_LIGHT.x + dy * TOWARDS_LIGHT.y);
      const tone = Math.min(
        1,
        Math.max(0, facing * 0.65 + height * 0.3 + between(rand, -0.08, 0.08)),
      );
      let color = mixColors(dark, light, tone);
      if (
        scheme.accent &&
        scheme === TREE_SCHEMES['winter'] &&
        !f.dry &&
        facing > 0.6 &&
        rand() < 0.4
      ) {
        color = mixColors(color, scheme.accent, 0.6);
      }
      g.fillStyle = color;
      g.fill();
      g.strokeStyle = softInk(shade(dark, -0.4), 0.25);
      g.lineWidth = 0.6;
      g.stroke();
    }
  }
  // The midrib, thick at the trunk and thin at the tip, a pale yellow-green.
  g.lineCap = 'round';
  for (let k = 0; k < steps; k++) {
    const a = midrib(c, f, k / steps);
    const b = midrib(c, f, (k + 1) / steps);
    g.strokeStyle = rgba(mixColors(f.dry ? '#8a7448' : scheme.base, '#d8d098', 0.35), 0.75);
    g.lineWidth = Math.max(0.6, f.length * 0.016 * (1 - k / steps));
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(b.x, b.y);
    g.stroke();
  }
}

/** The top of a palm's trunk: a fibrous knob, and a cluster of coconuts round it. */
function palmCrown(
  g: CanvasRenderingContext2D,
  c: number,
  r: number,
  scheme: Scheme,
  rand: Random,
): void {
  g.beginPath();
  g.arc(c, c, r * 0.07, 0, Math.PI * 2);
  const knob = g.createRadialGradient(c - r * 0.025, c - r * 0.025, r * 0.01, c, c, r * 0.07);
  knob.addColorStop(0, shade(scheme.bark, 0.25));
  knob.addColorStop(1, shade(scheme.bark, -0.35));
  g.fillStyle = knob;
  g.fill();
  g.strokeStyle = rgba(shade(scheme.bark, -0.5), 0.5);
  g.lineWidth = 0.7;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * r * 0.02, c + Math.sin(a) * r * 0.02);
    g.lineTo(c + Math.cos(a) * r * 0.068, c + Math.sin(a) * r * 0.068);
    g.stroke();
  }
  const nuts = wholeBetween(rand, 3, 6);
  const turn = rand() * Math.PI * 2;
  for (let k = 0; k < nuts; k++) {
    const a = turn + (k / nuts) * Math.PI * 2;
    const x = c + Math.cos(a) * r * 0.075;
    const y = c + Math.sin(a) * r * 0.075;
    const nr = r * between(rand, 0.03, 0.038);
    g.beginPath();
    g.arc(x, y, nr, 0, Math.PI * 2);
    const nut = g.createRadialGradient(x - nr * 0.4, y - nr * 0.4, nr * 0.1, x, y, nr);
    nut.addColorStop(0, '#a88a4a');
    nut.addColorStop(0.6, '#6b5226');
    nut.addColorStop(1, '#3e2e14');
    g.fillStyle = nut;
    g.fill();
  }
}

/** A branch of a dead tree: a curve from where it forks off to its end, thick at the start and thinner at the end. */
interface Limb {
  from: Point;
  control: Point;
  to: Point;
  w0: number;
  w1: number;
}

/**
 * A dead tree from above: bare branches forking out from the trunk, tapering to fine twigs, some ending in a snapped
 * stub; each lit along its top-left edge and shaded along the other, the thicker ones with bark grain, and snow along
 * their tops in winter. The branches cast one soft shadow on the ground.
 */
function dead({ ctx, c, r, scheme, seed, rand, part = 'whole' }: Tree): void {
  /** The trunk: its top in the middle, sawn off, with rings. */
  const trunk = (g: CanvasRenderingContext2D) => {
    g.beginPath();
    g.arc(c, c, r * 0.11, 0, Math.PI * 2);
    const top = g.createRadialGradient(c - r * 0.04, c - r * 0.04, r * 0.01, c, c, r * 0.11);
    top.addColorStop(0, shade(scheme.bark, 0.3));
    top.addColorStop(1, shade(scheme.bark, -0.25));
    g.fillStyle = top;
    g.fill();
    g.strokeStyle = rgba(shade(scheme.bark, -0.5), 0.4);
    g.lineWidth = 0.7;
    for (const k of [0.35, 0.6, 0.85]) {
      g.beginPath();
      g.arc(c, c, r * 0.11 * k, 0, Math.PI * 2);
      g.stroke();
    }
  };
  if (part === 'trunk') {
    drawLayered(ctx, r * 0.07, trunk);
    return;
  }
  const limbs: Limb[] = [];
  const grow = (from: Point, angle: number, length: number, width: number, depth: number) => {
    let to = { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
    // Kept within the crown's reach, so no twig runs off the picture.
    const reach = Math.hypot(to.x - c, to.y - c);
    let last = depth === 0;
    if (reach > r * 0.97) {
      const k = Math.max(0.1, (r * 0.97 - Math.hypot(from.x - c, from.y - c)) / length);
      to = { x: from.x + Math.cos(angle) * length * k, y: from.y + Math.sin(angle) * length * k };
      last = true;
    }
    const kink = perlin(from.x, from.y, r * 0.4, seed + 3) * length * 0.25;
    const control = {
      x: (from.x + to.x) / 2 + Math.cos(angle + Math.PI / 2) * kink,
      y: (from.y + to.y) / 2 + Math.sin(angle + Math.PI / 2) * kink,
    };
    const end = width * between(rand, 0.55, 0.7);
    limbs.push({ from, control, to, w0: width, w1: end });
    // Short twigs off the thinner branches, along their length.
    if (width < r * 0.04) {
      for (let k = 0, n = wholeBetween(rand, 1, 2); k < n; k++) {
        const t = between(rand, 0.3, 0.8);
        const at = {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t,
        };
        const side = angle + (rand() < 0.5 ? -1 : 1) * between(rand, 0.6, 1.1);
        const twig = length * between(rand, 0.2, 0.35);
        const tip = { x: at.x + Math.cos(side) * twig, y: at.y + Math.sin(side) * twig };
        if (Math.hypot(tip.x - c, tip.y - c) < r * 0.97) {
          limbs.push({
            from: at,
            control: { x: (at.x + tip.x) / 2, y: (at.y + tip.y) / 2 },
            to: tip,
            w0: end * 0.7,
            w1: end * 0.35,
          });
        }
      }
    }
    // A snapped stub ends here; the others fork into two or three.
    if (last || rand() < 0.1) {
      return;
    }
    for (let k = 0, n = wholeBetween(rand, 2, 3); k < n; k++) {
      grow(
        to,
        angle + between(rand, -0.85, 0.85),
        length * between(rand, 0.68, 0.85),
        end,
        depth - 1,
      );
    }
  };
  const count = wholeBetween(rand, 6, 9);
  const start = rand() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    grow(
      { x: c, y: c },
      start + (i / count) * Math.PI * 2 + between(rand, -0.25, 0.25),
      r * between(rand, 0.2, 0.3),
      r * between(rand, 0.07, 0.095),
      4,
    );
  }
  drawLayered(ctx, r * 0.07, (g) => {
    // The thinnest first, so the thick branches lie over the twigs they carry.
    for (const limb of [...limbs].sort((a, b) => a.w0 - b.w0)) {
      branch(g, limb, scheme, rand);
    }
    if (part === 'whole') {
      trunk(g);
    }
  });
}

/** One branch: a tapering curve of bark, lit along one edge and shaded along the other, grained if thick enough. */
function branch(g: CanvasRenderingContext2D, limb: Limb, scheme: Scheme, rand: Random): void {
  const steps = 8;
  const at = (t: number) => {
    const u = 1 - t;
    const x = u * u * limb.from.x + 2 * u * t * limb.control.x + t * t * limb.to.x;
    const y = u * u * limb.from.y + 2 * u * t * limb.control.y + t * t * limb.to.y;
    const tx = 2 * u * (limb.control.x - limb.from.x) + 2 * t * (limb.to.x - limb.control.x);
    const ty = 2 * u * (limb.control.y - limb.from.y) + 2 * t * (limb.to.y - limb.control.y);
    const len = Math.hypot(tx, ty) || 1;
    const half = (limb.w0 + (limb.w1 - limb.w0) * t) / 2;
    return { x, y, nx: (-ty / len) * half, ny: (tx / len) * half };
  };
  const points = Array.from({ length: steps + 1 }, (_, k) => at(k / steps));
  const edge = (side: number, inset = 1) =>
    points.map((p) => ({ x: p.x + p.nx * side * inset, y: p.y + p.ny * side * inset }));
  tracePolygon(g, [...edge(1), ...edge(-1).reverse()]);
  g.fillStyle = shade(scheme.bark, between(rand, -0.08, 0.06));
  g.fill();
  // Which edge faces the light: the one whose outward side points to the top left.
  const mid = points[steps >> 1];
  const litSide = mid.nx * TOWARDS_LIGHT.x + mid.ny * TOWARDS_LIGHT.y > 0 ? 1 : -1;
  const line = (side: number, inset: number, color: string, width: number) => {
    const pts = edge(side, inset);
    g.beginPath();
    pts.forEach((p, k) => (k ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  };
  const thick = limb.w0 > 3;
  if (thick) {
    line(-litSide, 0.6, rgba(shade(scheme.bark, -0.5), 0.55), limb.w1 * 0.5);
    line(litSide, 0.55, rgba(shade(scheme.bark, 0.45), 0.6), Math.max(0.6, limb.w1 * 0.3));
    // Bark grain along the branch.
    for (const k of [-0.2, 0.25]) {
      line(1, k, rgba(shade(scheme.bark, -0.45), 0.3), 0.6);
    }
    if (scheme === TREE_SCHEMES['winter'] && scheme.accent) {
      line(litSide, 0.45, rgba(scheme.accent, 0.85), Math.max(0.8, limb.w1 * 0.35));
    }
  }
  g.lineJoin = 'round';
  tracePolygon(g, [...edge(1), ...edge(-1).reverse()]);
  g.strokeStyle = softInk(shade(scheme.bark, -0.55), thick ? 0.45 : 0.3);
  g.lineWidth = 0.6;
  g.stroke();
}
