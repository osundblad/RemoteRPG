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
import { mottle, softInk, withCastShadow } from './realism';
import { along, cloud, inside, offset, Point, shore, traceLobed, tracePolygon } from './shapes';

/** Ponds of water, lava and worse, with a natural shore: rectangular objects, see-through around the pond. */

interface Liquid {
  name: string;
  label: string;
  /** The middle of the pool; for lava, the hottest part. */
  deep: string;
  /** Near the shore. */
  shallow: string;
  bank: string;
  ink: string;
  /** Reflections and ripples. */
  glint: string;
  plants: boolean;
  bubbles: boolean;
}

export const LIQUIDS: Record<string, Liquid> = {
  water: {
    name: 'Pond',
    label: 'Water',
    deep: '#1d4e7a',
    shallow: '#5a9cc4',
    bank: '#8c7a55',
    ink: '#18324a',
    glint: '#e3f4ff',
    plants: true,
    bubbles: false,
  },
  murky: {
    name: 'Murky pond',
    label: 'Murky water',
    deep: '#2c3a1c',
    shallow: '#66733d',
    bank: '#5b4a30',
    ink: '#1f2614',
    glint: '#b8c48a',
    plants: true,
    bubbles: true,
  },
  lava: {
    name: 'Lava pool',
    label: 'Lava',
    deep: '#ffe066',
    shallow: '#e0541a',
    bank: '#3a2a24',
    ink: '#1a0d08',
    glint: '#fff6c0',
    plants: false,
    bubbles: true,
  },
  acid: {
    name: 'Acid pool',
    label: 'Acid',
    deep: '#2f7f16',
    shallow: '#a6ec4c',
    bank: '#4b4b3c',
    ink: '#1b2a10',
    glint: '#eaffb0',
    plants: false,
    bubbles: true,
  },
  blood: {
    name: 'Pool of blood',
    label: 'Blood',
    deep: '#3e0606',
    shallow: '#8e1616',
    bank: '#4a3a34',
    ink: '#1c0505',
    glint: '#e07070',
    plants: false,
    bubbles: true,
  },
  ice: {
    name: 'Frozen pond',
    label: 'Ice',
    deep: '#8fbfdc',
    shallow: '#e3f3fb',
    bank: '#7d8a94',
    ink: '#3a5566',
    glint: '#ffffff',
    plants: false,
    bubbles: false,
  },
};

const ROUGHNESS: Record<string, number> = { smooth: 0.25, natural: 0.6, ragged: 1 };

const liquidOf = (settings: Settings) =>
  LIQUIDS[text(settings, 'liquid', 'water')] ?? LIQUIDS['water'];

export const PONDS: ObjectGenerator = {
  id: 'pond',
  label: 'Ponds',
  fields: [
    {
      key: 'liquid',
      label: 'Liquid',
      type: 'select',
      options: Object.entries(LIQUIDS).map(([value, l]) => ({ value, label: l.label })),
    },
    { key: 'width', label: 'Width (squares)', type: 'number', min: 1, max: 20, step: 0.5 },
    { key: 'height', label: 'Height (squares)', type: 'number', min: 1, max: 20, step: 0.5 },
    {
      key: 'shape',
      label: 'Shore',
      type: 'select',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'natural', label: 'Natural' },
        { value: 'ragged', label: 'Ragged' },
      ],
    },
    { key: 'stones', label: 'Stones round the edge', type: 'checkbox' },
    {
      key: 'plants',
      label: 'Lily pads and reeds',
      type: 'checkbox',
      showIf: (s) => liquidOf(s).plants,
    },
    {
      key: 'bubbles',
      label: 'Bubbles',
      type: 'checkbox',
      showIf: (s) => liquidOf(s).bubbles,
    },
  ],
  defaults: {
    liquid: 'water',
    width: 4,
    height: 3,
    shape: 'natural',
    stones: true,
    plants: true,
    bubbles: true,
  },

  spec(settings: Settings): ObjectSpec {
    const liquid = liquidOf(settings);
    return {
      name: liquid.name,
      description: '',
      width: number(settings, 'width', 4, 1, 20),
      height: number(settings, 'height', 3, 1, 20),
      round: false,
      color: liquid.shallow,
      opacity: 1,
      blocksVision: false,
      visionLimit: null,
      image: true,
    };
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const liquid = liquidOf(settings);
    const w = number(settings, 'width', 4, 1, 20) * PX_PER_SQUARE;
    const h = number(settings, 'height', 3, 1, 20) * PX_PER_SQUARE;
    const size = Math.min(w, h);
    const rand = random(seed);
    const margin = size * 0.1;
    const outline = shore(
      w / 2,
      h / 2,
      w / 2 - margin,
      h / 2 - margin,
      seed,
      rand,
      ROUGHNESS[text(settings, 'shape', 'natural')] ?? 0.6,
    );
    const ink = Math.max(1.5, size * 0.012);
    const pool: Pool = { ctx, w, h, size, outline, liquid, seed, rand, ink };

    // The bank: a band of earth or rock round the liquid, mottled, its outer edge soft.
    const bank = offset(outline, size * 0.045);
    tracePolygon(ctx, bank);
    ctx.fillStyle = liquid.bank;
    ctx.fill();
    ctx.save();
    tracePolygon(ctx, bank);
    ctx.clip();
    mottle(ctx, 0, 0, w, h, seed + 3, { scale: size * 0.05, light: 55, dark: 80 });
    ctx.restore();
    tracePolygon(ctx, bank);
    ctx.strokeStyle = softInk(liquid.ink, 0.3);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();

    tracePolygon(ctx, outline);
    const depth = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
    depth.addColorStop(0, liquid.deep);
    depth.addColorStop(1, liquid.shallow);
    ctx.fillStyle = depth;
    ctx.fill();

    ctx.save();
    tracePolygon(ctx, outline);
    ctx.clip();
    texture(pool, text(settings, 'liquid', 'water'));
    mottle(ctx, 0, 0, w, h, seed + 4, { scale: size * 0.12, light: 25, dark: 35 });
    // The bank's shadow on the liquid along the upper left shore, the light coming from the top left: soft, in two
    // widths.
    for (const [width, alpha] of [
      [0.1, 0.18],
      [0.05, 0.25],
    ] as const) {
      tracePolygon(
        ctx,
        outline.map((p) => ({ x: p.x + size * 0.03, y: p.y + size * 0.035 })),
      );
      ctx.strokeStyle = rgba('#000000', alpha);
      ctx.lineWidth = size * width;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();

    // The shore's edge, soft, and the wet glint just inside it.
    tracePolygon(ctx, outline);
    ctx.strokeStyle = softInk(liquid.ink, 0.45);
    ctx.lineWidth = ink * 0.6;
    ctx.stroke();
    tracePolygon(ctx, offset(outline, -size * 0.03));
    ctx.strokeStyle = rgba(liquid.glint, 0.45);
    ctx.lineWidth = ink * 0.45;
    ctx.stroke();

    if (liquid.plants && flag(settings, 'plants')) {
      lilyPads(pool);
      reeds(pool);
    }
    if (liquid.bubbles && flag(settings, 'bubbles')) {
      bubbles(pool);
    }
    if (flag(settings, 'stones')) {
      stones(pool);
    }
  },
};

interface Pool {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** The shorter side of the picture. */
  size: number;
  outline: Point[];
  liquid: Liquid;
  seed: number;
  rand: Random;
  ink: number;
}

/** A random point inside the pool, at least {@code fromShore} (a share of the size) away from the shore. */
function pointInside(pool: Pool, fromShore: number): Point | null {
  const inner = offset(pool.outline, -pool.size * fromShore);
  for (let attempt = 0; attempt < 30; attempt++) {
    const x = pool.rand() * pool.w;
    const y = pool.rand() * pool.h;
    if (inside(inner, x, y)) {
      return { x, y };
    }
  }
  return null;
}

/** What the surface looks like: ripples, mottling, a lava crust or cracks in the ice. */
function texture(pool: Pool, liquid: string): void {
  const { ctx, w, h, size, seed, rand } = pool;
  // Mottling: soft patches lighter and darker, following the noise.
  for (let i = 0; i < 60; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const n = perlin(x, y, size * 0.4, seed + 5);
    ctx.fillStyle = rgba(n > 0 ? pool.liquid.shallow : pool.liquid.deep, 0.18);
    ctx.beginPath();
    ctx.ellipse(
      x,
      y,
      size * between(rand, 0.05, 0.14),
      size * between(rand, 0.03, 0.08),
      rand() * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  if (liquid === 'lava') {
    // Plates of cooled crust drifting on the lava, glowing at their edges.
    for (let i = 0, n = Math.round(((w * h) / (size * size)) * 7); i < n; i++) {
      const p = pointInside(pool, 0.04);
      if (!p || perlin(p.x, p.y, size * 0.5, seed + 9) < -0.1) {
        continue;
      }
      traceLobed(
        ctx,
        cloud(p.x, p.y, size * between(rand, 0.04, 0.1), wholeBetween(rand, 5, 7), 0.95, rand),
      );
      ctx.fillStyle = rgba('#2b1510', 0.9);
      ctx.fill();
      ctx.strokeStyle = rgba('#ffb030', 0.9);
      ctx.lineWidth = pool.ink * 0.6;
      ctx.stroke();
    }
    return;
  }
  if (liquid === 'ice') {
    // Cracks: jagged white lines with a blue edge.
    for (let i = 0; i < 6; i++) {
      const start = pointInside(pool, 0.05);
      if (!start) {
        continue;
      }
      let { x, y } = start;
      let angle = rand() * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let step = 0; step < 6; step++) {
        angle += between(rand, -0.7, 0.7);
        x += Math.cos(angle) * size * 0.06;
        y += Math.sin(angle) * size * 0.06;
        ctx.lineTo(x, y);
      }
      ctx.strokeStyle = rgba(pool.liquid.ink, 0.5);
      ctx.lineWidth = pool.ink * 0.9;
      ctx.stroke();
      ctx.strokeStyle = rgba('#ffffff', 0.9);
      ctx.lineWidth = pool.ink * 0.4;
      ctx.stroke();
    }
    return;
  }
  // Ripples: short light arcs.
  ctx.strokeStyle = rgba(pool.liquid.glint, 0.35);
  ctx.lineWidth = pool.ink * 0.5;
  for (let i = 0, n = Math.round(((w * h) / (size * size)) * 10); i < n; i++) {
    const p = pointInside(pool, 0.02);
    if (!p) {
      continue;
    }
    const r = size * between(rand, 0.03, 0.08);
    const start = between(rand, Math.PI * 1.05, Math.PI * 1.4);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, start, start + between(rand, 0.6, 1.2));
    ctx.stroke();
  }
}

/** Round green pads, each with a notch, some with a flower. */
function lilyPads(pool: Pool): void {
  const { ctx, size, rand } = pool;
  for (let i = 0, n = wholeBetween(rand, 3, 7); i < n; i++) {
    const p = pointInside(pool, 0.08);
    if (!p) {
      continue;
    }
    const r = size * between(rand, 0.035, 0.065);
    const notch = rand() * Math.PI * 2;
    const pad = () => {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.arc(p.x, p.y, r, notch + 0.35, notch - 0.35 + Math.PI * 2);
      ctx.closePath();
    };
    withCastShadow(
      ctx,
      r * 0.25,
      () => {
        pad();
        const leaf = ctx.createRadialGradient(p.x - r * 0.3, p.y - r * 0.3, r * 0.1, p.x, p.y, r);
        leaf.addColorStop(0, '#8ccf5a');
        leaf.addColorStop(1, '#3f7a2f');
        ctx.fillStyle = leaf;
        ctx.fill();
      },
      0.6,
    );
    pad();
    ctx.strokeStyle = softInk('#1d3315', 0.4);
    ctx.lineWidth = pool.ink * 0.4;
    ctx.stroke();
    if (rand() < 0.35) {
      ctx.fillStyle = rand() < 0.5 ? '#f7c6dc' : '#fbfbf2';
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.ellipse(
          p.x + Math.cos(a) * r * 0.25,
          p.y + Math.sin(a) * r * 0.25,
          r * 0.22,
          r * 0.1,
          a,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#f2c94c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Clumps of reeds along the shore: a fan of stalks, as Domination2 draws wetlands, with brown cattail heads. */
function reeds(pool: Pool): void {
  const { ctx, size, rand, outline } = pool;
  const spots = along(offset(outline, -pool.size * 0.02), size * 0.18).filter(() => rand() < 0.4);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(20, 28, 40, 0.35)';
  ctx.shadowBlur = size * 0.01;
  ctx.shadowOffsetX = size * 0.012;
  ctx.shadowOffsetY = size * 0.016;
  for (const spot of spots) {
    for (let k = 0, n = wholeBetween(rand, 3, 5); k < n; k++) {
      // Fanning into the pool, so the reeds never reach past the picture.
      const angle = Math.atan2(pool.h / 2 - spot.y, pool.w / 2 - spot.x) + between(rand, -0.9, 0.9);
      const length = size * between(rand, 0.08, 0.16);
      const tip = { x: spot.x + Math.cos(angle) * length, y: spot.y + Math.sin(angle) * length };
      ctx.strokeStyle = rand() < 0.5 ? '#5f7d33' : '#7f8f45';
      ctx.lineWidth = pool.ink * 0.8;
      ctx.beginPath();
      ctx.moveTo(spot.x, spot.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();
      if (rand() < 0.4) {
        ctx.fillStyle = '#6b4a2b';
        ctx.beginPath();
        ctx.ellipse(
          tip.x,
          tip.y,
          pool.ink * 0.9,
          pool.ink * 2.2,
          angle + Math.PI / 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/** Bubbles rising: rings with a highlight. */
function bubbles(pool: Pool): void {
  const { ctx, size, rand } = pool;
  for (let i = 0, n = wholeBetween(rand, 6, 14); i < n; i++) {
    const p = pointInside(pool, 0.04);
    if (!p) {
      continue;
    }
    const r = size * between(rand, 0.008, 0.025);
    ctx.strokeStyle = rgba(pool.liquid.glint, 0.75);
    ctx.lineWidth = pool.ink * 0.4;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = rgba(pool.liquid.glint, 0.8);
    ctx.beginPath();
    ctx.arc(p.x - r * 0.35, p.y - r * 0.35, r * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Stones along the bank, of different sizes, lit from the top left. */
function stones(pool: Pool): void {
  const { ctx, size, rand, outline } = pool;
  const spots = along(offset(outline, size * 0.045), size * 0.07).filter(() => rand() < 0.6);
  for (const spot of spots) {
    const r = size * between(rand, 0.022, 0.05);
    const x = spot.x + between(rand, -0.3, 0.3) * r;
    const y = spot.y + between(rand, -0.3, 0.3) * r;
    const grey = shade('#8a8680', between(rand, -0.25, 0.15));
    const ry = r * between(rand, 0.65, 0.95);
    const turn = rand() * Math.PI;
    withCastShadow(ctx, r * 0.35, () => {
      ctx.beginPath();
      ctx.ellipse(x, y, r, ry, turn, 0, Math.PI * 2);
      const lit = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r * 1.1);
      lit.addColorStop(0, shade(grey, 0.4));
      lit.addColorStop(1, shade(grey, -0.3));
      ctx.fillStyle = lit;
      ctx.fill();
    });
    ctx.beginPath();
    ctx.ellipse(x, y, r, ry, turn, 0, Math.PI * 2);
    ctx.strokeStyle = softInk('#2a2b28', 0.3);
    ctx.lineWidth = pool.ink * 0.35;
    ctx.stroke();
  }
}
