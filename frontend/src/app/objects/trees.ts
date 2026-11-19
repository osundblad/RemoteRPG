import { between, perlin, random, Random, wholeBetween } from './noise';
import {
  flag,
  mixColors,
  number,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  rgba,
  Settings,
  shade,
  text,
} from './object-generator';
import { foliage } from './foliage';
import { drawLayered, mottle, softInk, withCastShadow } from './realism';
import { cloud, Point, traceLobed, tracePolygon } from './shapes';

/** Trees and bushes seen from above, round objects as wide as they are tall. */

/** The colors of a tree's leaves in a season or setting. */
interface Scheme {
  /** The shaded underside of the leaves. */
  dark: string;
  base: string;
  light: string;
  /** Outlines. */
  ink: string;
  /** Blossoms, berries, odd leaves or snow, sprinkled on top; none when null. */
  accent: string | null;
  /** Bare branches. */
  bark: string;
}

export const TREE_SCHEMES: Record<string, Scheme> = {
  summer: {
    dark: '#2a5520',
    base: '#3f7a2f',
    light: '#7cc456',
    ink: '#1d3315',
    accent: null,
    bark: '#6b5240',
  },
  spring: {
    dark: '#3b7428',
    base: '#5aa03c',
    light: '#a8e070',
    ink: '#24451a',
    accent: '#f4c2d7',
    bark: '#6b5240',
  },
  autumn: {
    dark: '#7a3412',
    base: '#b3541e',
    light: '#f2b84b',
    ink: '#4a2410',
    accent: '#d8402a',
    bark: '#5e4635',
  },
  winter: {
    dark: '#2f4a3c',
    base: '#4d6b5a',
    light: '#9fb8a8',
    ink: '#22332a',
    accent: '#f4f8fb',
    bark: '#7a6e66',
  },
  dark: {
    dark: '#132619',
    base: '#1f3d2b',
    light: '#47704f',
    ink: '#0b150e',
    accent: null,
    bark: '#3f3129',
  },
};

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
  ],
  defaults: { type: 'leafy', scheme: 'summer', size: 3, blocksVision: false },

  spec(settings: Settings): ObjectSpec {
    const size = number(settings, 'size', 3, 0.5, 12);
    const colors = scheme(settings);
    return {
      name: TYPES.find((t) => t.value === text(settings, 'type'))?.name ?? 'Tree',
      description: '',
      width: size,
      height: size,
      round: true,
      color: colors.base,
      opacity: 1,
      blocksVision: flag(settings, 'blocksVision'),
      visionLimit: null,
      image: true,
    };
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const size = number(settings, 'size', 3, 0.5, 12) * PX_PER_SQUARE;
    const tree: Tree = {
      ctx,
      c: size / 2,
      r: size * 0.44,
      scheme: scheme(settings),
      seed,
      rand: random(seed),
    };
    switch (text(settings, 'type', 'leafy')) {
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
  },
};

function scheme(settings: Settings): Scheme {
  return TREE_SCHEMES[text(settings, 'scheme', 'summer')] ?? TREE_SCHEMES['summer'];
}

interface Tree {
  ctx: CanvasRenderingContext2D;
  /** The centre, both across and down. */
  c: number;
  /** The radius of the crown. */
  r: number;
  scheme: Scheme;
  seed: number;
  rand: Random;
}

/** An outline width that suits the picture's size. */
const inkWidth = (r: number) => Math.max(1.5, r * 0.02);

/** A fill lit from the top left: light there, the base color in the middle, dark at the lower right. */
function litFill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  scheme: Scheme,
): CanvasGradient {
  const gradient = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.15);
  gradient.addColorStop(0, scheme.light);
  gradient.addColorStop(0.5, scheme.base);
  gradient.addColorStop(1, scheme.dark);
  return gradient;
}

/** The colours the pixel-drawn foliage takes from a scheme; snow lies on the lit tops in winter. */
const foliageColours = (scheme: Scheme) => ({
  ...scheme,
  snow: scheme === TREE_SCHEMES['winter'],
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
 * A broadleaf crown: clumps of leaves lit from the top left, drawn pixel by pixel; as shapes (a lobed outline full of
 * lit clumps) where that cannot be done.
 */
function leafy({ ctx, c, r, scheme, seed, rand }: Tree): void {
  if (drawFoliage(ctx, foliage('leafy', c * 2, r * 0.95, foliageColours(scheme), seed), c, r)) {
    return;
  }
  const lobes = wholeBetween(rand, 9, 13);
  const outline = cloud(c, c, r * 0.88, lobes, 1, rand);
  // The crown's soft shadow on the ground.
  withCastShadow(ctx, r * 0.1, () => {
    traceLobed(ctx, outline);
    ctx.fillStyle = scheme.dark;
    ctx.fill();
  });

  ctx.save();
  traceLobed(ctx, outline);
  ctx.clip();
  const clumps = Array.from({ length: wholeBetween(rand, 8, 13) }, () => {
    const angle = rand() * Math.PI * 2;
    const distance = Math.sqrt(rand()) * r * 0.58;
    return {
      x: c + Math.cos(angle) * distance,
      y: c + Math.sin(angle) * distance,
      r: r * between(rand, 0.26, 0.42),
    };
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  // Each clump of leaves stands out by the shadow it casts on those under it, not by an outline.
  for (const clump of clumps) {
    const shape = cloud(clump.x, clump.y, clump.r, wholeBetween(rand, 6, 9), 1.05, rand);
    withCastShadow(
      ctx,
      r * 0.05,
      () => {
        traceLobed(ctx, shape);
        ctx.fillStyle = litFill(ctx, clump.x, clump.y, clump.r, scheme);
        ctx.fill();
      },
      0.7,
    );
  }
  mottle(ctx, c - r, c - r, r * 2, r * 2, seed + 5, { scale: r * 0.12, light: 45, dark: 60 });
  speckle(ctx, c, c, r, scheme, seed, rand, r * r * 0.03);
  ctx.restore();

  traceLobed(ctx, outline);
  ctx.strokeStyle = softInk(scheme.ink, 0.35);
  ctx.lineWidth = inkWidth(r) * 0.7;
  ctx.stroke();
}

/** Small leaves light and dark over the crown, and the scheme's blossoms, berries or snow in patches. */
function speckle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  scheme: Scheme,
  seed: number,
  rand: Random,
  count: number,
): void {
  for (let i = 0; i < count; i++) {
    const angle = rand() * Math.PI * 2;
    const distance = Math.sqrt(rand()) * r;
    const x = cx + Math.cos(angle) * distance;
    const y = cy + Math.sin(angle) * distance;
    const patch = perlin(x, y, r * 0.5, seed + 7);
    let color: string;
    if (scheme.accent && patch > 0.25) {
      color = scheme.accent;
    } else {
      color = rand() < 0.55 ? shade(scheme.light, 0.15) : shade(scheme.dark, -0.2);
    }
    // Accents (blossoms, snow) stand out; leaves only hint at texture.
    ctx.fillStyle = rgba(
      color,
      color === scheme.accent ? between(rand, 0.7, 0.95) : between(rand, 0.25, 0.55),
    );
    ctx.beginPath();
    ctx.ellipse(
      x,
      y,
      r * between(rand, 0.007, 0.018),
      r * between(rand, 0.004, 0.011),
      angle,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
}

/** A star of needles in tiers, each smaller and lighter than the one below, around a small top. */
function pine({ ctx, c, r, scheme, seed, rand }: Tree): void {
  if (drawFoliage(ctx, foliage('pine', c * 2, r * 0.97, foliageColours(scheme), seed), c, r)) {
    return;
  }
  const tiers = 4;
  const star = (
    radius: number,
    spikes: number,
    dx: number,
    dy: number,
    jitter: Random,
  ): Point[] => {
    const start = jitter() * Math.PI;
    return Array.from({ length: spikes * 2 }, (_, k) => {
      const angle = start + (k * Math.PI) / spikes;
      const rr =
        k % 2 === 0 ? radius * between(jitter, 0.92, 1.05) : radius * between(jitter, 0.6, 0.74);
      return { x: c + dx + Math.cos(angle) * rr, y: c + dy + Math.sin(angle) * rr };
    });
  };
  for (let tier = 0; tier < tiers; tier++) {
    const radius = r * 0.95 * (1 - tier * 0.23);
    const spikes = wholeBetween(rand, 13, 17) - tier * 2;
    const points = star(radius, spikes, 0, 0, rand);
    const lit = {
      ...scheme,
      base: shade(scheme.base, tier * 0.05),
      light: shade(scheme.light, tier * 0.05),
    };
    // The lowest tier casts its shadow on the ground, each higher one on the tier under it.
    withCastShadow(
      ctx,
      tier === 0 ? r * 0.1 : r * 0.04,
      () => {
        tracePolygon(ctx, points);
        ctx.fillStyle = litFill(ctx, c, c, radius, lit);
        ctx.fill();
      },
      tier === 0 ? 1 : 0.6,
    );
    tracePolygon(ctx, points);
    ctx.strokeStyle = softInk(scheme.ink, 0.35);
    ctx.lineWidth = inkWidth(r) * 0.5;
    ctx.stroke();
    // Needles: a light line from near the middle out to each spike.
    ctx.strokeStyle = rgba(scheme.light, 0.5);
    ctx.lineWidth = inkWidth(r) * 0.5;
    points.forEach((p, k) => {
      if (k % 2 === 0) {
        ctx.beginPath();
        ctx.moveTo(c + (p.x - c) * 0.35, c + (p.y - c) * 0.35);
        ctx.lineTo(c + (p.x - c) * 0.85, c + (p.y - c) * 0.85);
        ctx.stroke();
      }
    });
  }
  if (scheme.accent) {
    ctx.save();
    tracePolygon(ctx, star(r * 0.95, 14, 0, 0, random(seed + 2)));
    ctx.clip();
    speckle(ctx, c, c, r * 0.9, scheme, seed, rand, r * r * 0.004);
    ctx.restore();
  }
  ctx.fillStyle = shade(scheme.bark, -0.1);
  ctx.beginPath();
  ctx.arc(c, c, r * 0.05, 0, Math.PI * 2);
  ctx.fill();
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
function dead({ ctx, c, r, scheme, seed, rand }: Tree): void {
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
    // The top of the trunk: a sawn-off look, with rings.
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

/** A few overlapping rounded clumps of leaves, low and dense. */
function bush({ ctx, c, r, scheme, seed, rand }: Tree): void {
  const clumps = Array.from({ length: wholeBetween(rand, 3, 6) }, (_, i) => {
    const angle = rand() * Math.PI * 2;
    const distance = i === 0 ? 0 : r * between(rand, 0.25, 0.48);
    return {
      x: c + Math.cos(angle) * distance,
      y: c + Math.sin(angle) * distance,
      r: r * between(rand, 0.4, 0.55),
    };
  }).sort((a, b) => a.y - b.y || a.x - b.x);
  // Kept inside the picture: a clump never reaches past the crown's radius.
  for (const clump of clumps) {
    const reach = Math.hypot(clump.x - c, clump.y - c) + clump.r * 1.05;
    if (reach > r) {
      clump.r *= r / reach;
    }
  }
  if (drawFoliage(ctx, foliage('bush', c * 2, r, foliageColours(scheme), seed, clumps), c, r)) {
    return;
  }
  for (const clump of clumps) {
    const shape = cloud(clump.x, clump.y, clump.r, wholeBetween(rand, 7, 10), 1, rand);
    withCastShadow(ctx, r * 0.08, () => {
      traceLobed(ctx, shape);
      ctx.fillStyle = litFill(ctx, clump.x, clump.y, clump.r, scheme);
      ctx.fill();
    });
    traceLobed(ctx, shape);
    ctx.strokeStyle = softInk(scheme.ink, 0.35);
    ctx.lineWidth = inkWidth(r) * 0.6;
    ctx.stroke();
    // Leaves and blossoms on this clump only, so none float beside the bush.
    ctx.save();
    traceLobed(ctx, shape);
    ctx.clip();
    mottle(ctx, clump.x - clump.r, clump.y - clump.r, clump.r * 2, clump.r * 2, seed + 5, {
      scale: r * 0.12,
      light: 45,
      dark: 60,
    });
    speckle(ctx, clump.x, clump.y, clump.r, scheme, seed, rand, clump.r * clump.r * 0.03);
    ctx.restore();
  }
}
