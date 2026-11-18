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

/** Wooden tables seen from above: planks with grain and knots, and perhaps a cloth and things on top. */

export const WOODS: Record<string, { label: string; color: string }> = {
  oak: { label: 'Oak', color: '#a8743f' },
  walnut: { label: 'Walnut', color: '#6b4426' },
  pine: { label: 'Pine', color: '#d2a66a' },
  weathered: { label: 'Weathered', color: '#8d8577' },
};

export const CLOTHS: Record<string, { label: string; color: string | null }> = {
  none: { label: 'None', color: null },
  red: { label: 'Red', color: '#9b2a2a' },
  green: { label: 'Green', color: '#2f6b3a' },
  blue: { label: 'Blue', color: '#2d4f8c' },
  white: { label: 'White', color: '#ece8dc' },
};

const isRound = (settings: Settings) => text(settings, 'shape') === 'round';

export const TABLES: ObjectGenerator = {
  id: 'table',
  label: 'Tables',
  fields: [
    {
      key: 'shape',
      label: 'Shape',
      type: 'select',
      options: [
        { value: 'rectangle', label: 'Rectangular' },
        { value: 'round', label: 'Round' },
      ],
    },
    { key: 'width', label: 'Width (squares)', type: 'number', min: 0.5, max: 8, step: 0.5 },
    {
      key: 'height',
      label: 'Depth (squares)',
      type: 'number',
      min: 0.5,
      max: 8,
      step: 0.5,
      showIf: (s) => !isRound(s),
    },
    {
      key: 'wood',
      label: 'Wood',
      type: 'select',
      options: Object.entries(WOODS).map(([value, w]) => ({ value, label: w.label })),
    },
    {
      key: 'cloth',
      label: 'Cloth',
      type: 'select',
      options: Object.entries(CLOTHS).map(([value, c]) => ({ value, label: c.label })),
    },
    { key: 'things', label: 'Plates, mugs and a candle', type: 'checkbox' },
  ],
  defaults: { shape: 'rectangle', width: 2, height: 1, wood: 'oak', cloth: 'none', things: false },

  spec(settings: Settings): ObjectSpec {
    const round = isRound(settings);
    const width = number(settings, 'width', 2, 0.5, 8);
    return {
      name: round ? 'Round table' : 'Table',
      description: '',
      width,
      height: round ? width : number(settings, 'height', 1, 0.5, 8),
      round,
      color: (WOODS[text(settings, 'wood')] ?? WOODS['oak']).color,
      opacity: 1,
      blocksVision: false,
      visionLimit: null,
      image: true,
    };
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const spec = TABLES.spec(settings);
    const w = spec.width * PX_PER_SQUARE;
    const h = spec.height * PX_PER_SQUARE;
    const size = Math.min(w, h);
    const rand = random(seed);
    const wood = spec.color;
    const ink = Math.max(1.5, size * 0.015);
    const margin = size * 0.07;
    const top = (dx = 0, dy = 0, inset = 0) => {
      ctx.beginPath();
      if (spec.round) {
        ctx.arc(w / 2 + dx, h / 2 + dy, w / 2 - margin - inset, 0, Math.PI * 2);
      } else {
        ctx.roundRect(
          margin + inset + dx,
          margin + inset + dy,
          w - 2 * (margin + inset),
          h - 2 * (margin + inset),
          size * 0.05,
        );
      }
    };

    top(size * 0.04, size * 0.05);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.fill();

    ctx.save();
    top();
    ctx.clip();
    planks(ctx, w, h, size, wood, seed, rand, ink);
    ctx.restore();

    // A bevel: light along the top left of the edge, the outline inked.
    top(-ink * 0.5, -ink * 0.5, ink);
    ctx.strokeStyle = rgba(shade(wood, 0.5), 0.45);
    ctx.lineWidth = ink;
    ctx.stroke();
    top();
    ctx.strokeStyle = shade(wood, -0.65);
    ctx.lineWidth = ink;
    ctx.stroke();

    const cloth = (CLOTHS[text(settings, 'cloth')] ?? CLOTHS['none']).color;
    if (cloth) {
      top(0, 0, size * 0.14);
      const lit = ctx.createRadialGradient(
        w * 0.35,
        h * 0.3,
        size * 0.05,
        w / 2,
        h / 2,
        Math.max(w, h) * 0.6,
      );
      lit.addColorStop(0, shade(cloth, 0.25));
      lit.addColorStop(1, shade(cloth, -0.15));
      ctx.fillStyle = lit;
      ctx.fill();
      ctx.strokeStyle = shade(cloth, -0.45);
      ctx.lineWidth = ink * 0.7;
      ctx.stroke();
    }
    if (flag(settings, 'things')) {
      things(ctx, w, h, size, spec.round, rand, ink);
    }
  },
};

/** Planks along the table's length, each a little different, with wavy grain, a knot or two, and gaps. */
function planks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  size: number,
  wood: string,
  seed: number,
  rand: Random,
  ink: number,
): void {
  const across = w >= h;
  const length = across ? w : h;
  const breadth = across ? h : w;
  const count = Math.max(2, Math.round(breadth / (PX_PER_SQUARE * 0.33)));
  const plank = breadth / count;
  // Draws in plank coordinates: u along the planks, v across them.
  const at = (u: number, v: number): [number, number] => (across ? [u, v] : [v, u]);
  for (let i = 0; i < count; i++) {
    const v0 = i * plank;
    const [x, y] = at(0, v0);
    const [pw, ph] = at(length, plank);
    ctx.fillStyle = shade(wood, between(rand, -0.1, 0.08));
    ctx.fillRect(x, y, pw, ph);
    ctx.strokeStyle = rgba(shade(wood, -0.5), 0.3);
    ctx.lineWidth = Math.max(1, ink * 0.35);
    for (let g = 0, lines = wholeBetween(rand, 5, 9); g < lines; g++) {
      const v = v0 + plank * between(rand, 0.1, 0.9);
      ctx.beginPath();
      for (let u = 0; u <= length; u += Math.max(4, size * 0.02)) {
        const wave = perlin(u, v, size * 0.5, seed + i * 17 + g) * plank * 0.18;
        const [px, py] = at(u, v + wave);
        if (u === 0) {
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
    }
    for (let k = 0, knots = wholeBetween(rand, 0, 2); k < knots; k++) {
      const [kx, ky] = at(between(rand, 0.1, 0.9) * length, v0 + plank * between(rand, 0.3, 0.7));
      for (let ring = 3; ring >= 1; ring--) {
        ctx.beginPath();
        ctx.ellipse(
          kx,
          ky,
          plank * 0.09 * ring,
          plank * 0.05 * ring,
          across ? 0 : Math.PI / 2,
          0,
          Math.PI * 2,
        );
        ctx.strokeStyle = rgba(shade(wood, -0.55), 0.35);
        ctx.stroke();
      }
    }
    if (i > 0) {
      ctx.strokeStyle = rgba(shade(wood, -0.7), 0.8);
      ctx.lineWidth = Math.max(1, ink * 0.6);
      ctx.beginPath();
      ctx.moveTo(...at(0, v0));
      ctx.lineTo(...at(length, v0));
      ctx.stroke();
    }
  }
}

/** Plates, mugs and a candle, spread over the table without overlapping. */
function things(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  size: number,
  round: boolean,
  rand: Random,
  ink: number,
): void {
  const placed: { x: number; y: number; r: number }[] = [];
  const count = Math.max(2, Math.round(((w * h) / PX_PER_SQUARE ** 2) * 2.5));
  const usable = (x: number, y: number, r: number) =>
    round
      ? Math.hypot(x - w / 2, y - h / 2) + r < w / 2 - size * 0.12
      : x - r > size * 0.12 &&
        x + r < w - size * 0.12 &&
        y - r > size * 0.12 &&
        y + r < h - size * 0.12;
  let candle = true;
  for (let i = 0; i < count * 6 && placed.length < count; i++) {
    const kind = candle ? 'candle' : rand() < 0.55 ? 'plate' : 'mug';
    const r = PX_PER_SQUARE * (kind === 'plate' ? 0.16 : kind === 'mug' ? 0.09 : 0.07);
    const x = rand() * w;
    const y = rand() * h;
    if (!usable(x, y, r) || placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + ink)) {
      continue;
    }
    placed.push({ x, y, r });
    candle = false;
    if (kind === 'plate') {
      ctx.fillStyle = '#f1efe6';
      ctx.strokeStyle = '#6f6a5c';
      ctx.lineWidth = ink * 0.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.65, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(111, 106, 92, 0.5)';
      ctx.stroke();
    } else if (kind === 'mug') {
      ctx.fillStyle = '#7a5a3a';
      ctx.fillRect(x + r * 0.7, y - r * 0.25, r * 0.6, r * 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3a2a1a';
      ctx.lineWidth = ink * 0.6;
      ctx.stroke();
      ctx.fillStyle = '#c99a3a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 3);
      glow.addColorStop(0, 'rgba(255, 220, 120, 0.55)');
      glow.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, r * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f3ead2';
      ctx.strokeStyle = '#8a7a5a';
      ctx.lineWidth = ink * 0.5;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffcf4a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
