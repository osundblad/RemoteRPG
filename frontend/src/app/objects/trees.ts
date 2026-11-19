import { between, perlin, random, Random, wholeBetween } from './noise';
import {
  flag,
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
import { mottle, softInk, withCastShadow } from './realism';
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

/** Long feathered fronds from a round top of the trunk. */
function palm({ ctx, c, r, scheme, seed, rand }: Tree): void {
  const count = wholeBetween(rand, 7, 10);
  const start = rand() * Math.PI * 2;
  const fronds = Array.from({ length: count }, (_, i) => ({
    angle: start + (i / count) * Math.PI * 2 + between(rand, -0.15, 0.15),
    length: r * between(rand, 0.82, 1),
    bend: between(rand, -0.35, 0.35),
  }));
  const frondShape = (
    angle: number,
    length: number,
    bend: number,
    dx: number,
    dy: number,
  ): Point[] => {
    const side = (sign: number) =>
      Array.from({ length: 13 }, (_, k) => {
        const t = k / 12;
        // A curved midrib, and leaflets that make the edge saw-toothed.
        const along = t * length;
        const sideways = bend * length * t * t;
        const width =
          length * 0.17 * Math.sin(Math.PI * Math.min(1, t * 1.1)) ** 0.8 * (k % 2 ? 0.65 : 1);
        const a = angle + Math.PI / 2;
        return {
          x: c + dx + Math.cos(angle) * along + Math.cos(a) * (sideways + sign * width),
          y: c + dy + Math.sin(angle) * along + Math.sin(a) * (sideways + sign * width),
        };
      });
    return [...side(1), ...side(-1).reverse()];
  };
  for (const f of fronds) {
    // Each frond casts its shadow on the ground and on the fronds under it.
    withCastShadow(ctx, r * 0.08, () => {
      tracePolygon(ctx, frondShape(f.angle, f.length, f.bend, 0, 0));
      ctx.fillStyle = litFill(ctx, c, c, r, scheme);
      ctx.fill();
    });
    tracePolygon(ctx, frondShape(f.angle, f.length, f.bend, 0, 0));
    ctx.strokeStyle = softInk(scheme.ink, 0.35);
    ctx.lineWidth = inkWidth(r) * 0.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(c, c);
    const a = f.angle + Math.PI / 2;
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const sideways = f.bend * f.length * t * t;
      ctx.lineTo(
        c + Math.cos(f.angle) * t * f.length + Math.cos(a) * sideways,
        c + Math.sin(f.angle) * t * f.length + Math.sin(a) * sideways,
      );
    }
    ctx.strokeStyle = rgba(scheme.light, 0.8);
    ctx.lineWidth = inkWidth(r) * 0.6;
    ctx.stroke();
  }
  if (scheme.accent) {
    speckle(ctx, c, c, r * 0.5, scheme, seed, rand, r * 0.4);
  }
  ctx.fillStyle = scheme.bark;
  ctx.strokeStyle = softInk(shade(scheme.bark, -0.5), 0.5);
  ctx.lineWidth = inkWidth(r) * 0.5;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/** Bare branches forking out from the trunk. */
function dead({ ctx, c, r, scheme, seed, rand }: Tree): void {
  interface Branch {
    x: number;
    y: number;
    angle: number;
    length: number;
    width: number;
    depth: number;
  }
  const segments: { from: Point; control: Point; to: Point; width: number }[] = [];
  const grow = (b: Branch) => {
    const to = { x: b.x + Math.cos(b.angle) * b.length, y: b.y + Math.sin(b.angle) * b.length };
    const kink = perlin(b.x, b.y, r * 0.4, seed + 3) * b.length * 0.25;
    const control = {
      x: (b.x + to.x) / 2 + Math.cos(b.angle + Math.PI / 2) * kink,
      y: (b.y + to.y) / 2 + Math.sin(b.angle + Math.PI / 2) * kink,
    };
    segments.push({ from: { x: b.x, y: b.y }, control, to, width: b.width });
    if (b.depth > 0) {
      for (let k = 0, n = wholeBetween(rand, 2, 3); k < n; k++) {
        grow({
          ...to,
          angle: b.angle + between(rand, -0.75, 0.75),
          length: b.length * between(rand, 0.55, 0.72),
          width: b.width * 0.62,
          depth: b.depth - 1,
        });
      }
    }
  };
  const count = wholeBetween(rand, 5, 7);
  const start = rand() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    grow({
      x: c,
      y: c,
      angle: start + (i / count) * Math.PI * 2 + between(rand, -0.25, 0.25),
      length: r * between(rand, 0.42, 0.52),
      width: r * 0.075,
      depth: 3,
    });
  }
  const strokeAll = (color: string, dx: number, dy: number, widen: number) => {
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    for (const s of segments) {
      ctx.beginPath();
      ctx.moveTo(s.from.x + dx, s.from.y + dy);
      ctx.quadraticCurveTo(s.control.x + dx, s.control.y + dy, s.to.x + dx, s.to.y + dy);
      ctx.lineWidth = Math.max(1, s.width * widen);
      ctx.stroke();
    }
  };
  // The branches' soft shadow on the ground, cast by their dark edge.
  ctx.save();
  ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
  ctx.shadowBlur = r * 0.04;
  ctx.shadowOffsetX = r * 0.05;
  ctx.shadowOffsetY = r * 0.07;
  strokeAll(rgba(shade(scheme.bark, -0.45), 0.7), 0, 0, 1.2);
  ctx.restore();
  strokeAll(scheme.bark, 0, 0, 1);
  strokeAll(rgba(shade(scheme.bark, 0.35), 0.7), -r * 0.004, -r * 0.004, 0.35);
  if (scheme.accent && scheme === TREE_SCHEMES['winter']) {
    strokeAll(rgba(scheme.accent, 0.85), -r * 0.006, -r * 0.008, 0.3);
  }
  ctx.fillStyle = scheme.bark;
  ctx.strokeStyle = softInk(shade(scheme.bark, -0.55), 0.6);
  ctx.lineWidth = inkWidth(r) * 0.6;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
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
