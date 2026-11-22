import { between, perlin, random, Random, wholeBetween } from './noise';
import {
  baseSpec,
  flag,
  numberSetting,
  ObjectGenerator,
  ObjectSpec,
  PX_PER_SQUARE,
  rgba,
  Settings,
  shade,
  text,
} from './object-generator';
import { mottle, softInk, withCastShadow } from './realism';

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

/** The table's shorter side in squares: chairs need at least a square, or the top would be gone. */
const shorterSide = (settings: Settings) => {
  const width = numberSetting(TABLES, 'width', settings);
  return isRound(settings) ? width : Math.min(width, numberSetting(TABLES, 'height', settings));
};
const hasChairs = (settings: Settings) => flag(settings, 'chairs') && shorterSide(settings) >= 1;

/** How deep a chair is, and how much room it takes beside the next, in squares. */
const CHAIR = 0.3;
const CHAIR_SPACING = 0.75;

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
    {
      key: 'chairs',
      label: 'Chairs round it',
      title: 'Within the size: the top gets smaller to make room',
      type: 'checkbox',
      showIf: (s) => shorterSide(s) >= 1,
    },
  ],
  defaults: {
    shape: 'rectangle',
    width: 2,
    height: 1,
    wood: 'oak',
    cloth: 'none',
    things: false,
    chairs: false,
  },

  spec(settings: Settings): ObjectSpec {
    const round = isRound(settings);
    const width = numberSetting(TABLES, 'width', settings);
    return baseSpec({
      name: round ? 'Round table' : 'Table',
      width,
      height: round ? width : numberSetting(TABLES, 'height', settings),
      round,
      color: (WOODS[text(settings, 'wood')] ?? WOODS['oak']).color,
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const spec = TABLES.spec(settings);
    const w = spec.width * PX_PER_SQUARE;
    const h = spec.height * PX_PER_SQUARE;
    const size = Math.min(w, h);
    const rand = random(seed);
    const wood = spec.color;
    const ink = Math.max(1.5, size * 0.015);
    const chairs = hasChairs(settings);
    const margin = size * 0.07 + (chairs ? CHAIR * PX_PER_SQUARE : 0);
    if (chairs) {
      drawChairs(ctx, w, h, margin, spec.round, wood, rand, ink);
    }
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

    // The table's soft shadow on the floor.
    withCastShadow(ctx, size * 0.05, () => {
      top();
      ctx.fillStyle = wood;
      ctx.fill();
    });

    ctx.save();
    top();
    ctx.clip();
    if (spec.round) {
      // A round top's planks run any way: the square they are drawn on is turned about the middle, still covering
      // the disc. The angle comes from a stream of its own, so the rest of the design stays as the seed makes it.
      ctx.translate(w / 2, h / 2);
      ctx.rotate(random(seed ^ 0x5bd1e995)() * Math.PI);
      ctx.translate(-w / 2, -h / 2);
    }
    planks(ctx, w, h, size, wood, seed, rand, ink);
    mottle(ctx, 0, 0, w, h, seed + 5, { scale: size * 0.15, light: 30, dark: 40 });
    ctx.restore();

    // A bevel: light along the top left of the edge, the outline inked.
    top(-ink * 0.5, -ink * 0.5, ink);
    ctx.strokeStyle = rgba(shade(wood, 0.5), 0.45);
    ctx.lineWidth = ink;
    ctx.stroke();
    top();
    ctx.strokeStyle = softInk(shade(wood, -0.65), 0.5);
    ctx.lineWidth = ink * 0.7;
    ctx.stroke();

    const cloth = (CLOTHS[text(settings, 'cloth')] ?? CLOTHS['none']).color;
    if (cloth) {
      withCastShadow(
        ctx,
        size * 0.015,
        () => {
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
        },
        0.6,
      );
      top(0, 0, size * 0.14);
      ctx.strokeStyle = softInk(shade(cloth, -0.45), 0.5);
      ctx.lineWidth = ink * 0.5;
      ctx.stroke();
    }
    if (flag(settings, 'things')) {
      things(ctx, w, h, size, margin, spec.round, rand, ink);
    }
  },
};

/** The widest a plank is meant to be, in squares; each design picks a width between half this and this. */
const WIDEST_PLANK = 0.33;

/**
 * How many planks lie side by side across a top `breadth` pixels wide: at least two, each about as wide as the width
 * the design picks, between half {@link WIDEST_PLANK} and all of it. The width comes from a stream of its own, so the
 * rest of the design stays as the seed makes it.
 */
export function plankCount(breadth: number, seed: number): number {
  const width = between(random(seed ^ 0x27d4eb2f), WIDEST_PLANK / 2, WIDEST_PLANK) * PX_PER_SQUARE;
  return Math.max(2, Math.round(breadth / width));
}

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
  const count = plankCount(breadth, seed);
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
      ctx.strokeStyle = rgba(shade(wood, -0.7), 0.55);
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
  margin: number,
  round: boolean,
  rand: Random,
  ink: number,
): void {
  const placed: { x: number; y: number; r: number }[] = [];
  const count = Math.max(2, Math.round(((w * h) / PX_PER_SQUARE ** 2) * 2.5));
  const edge = margin + size * 0.05;
  const usable = (x: number, y: number, r: number) =>
    round
      ? Math.hypot(x - w / 2, y - h / 2) + r < w / 2 - edge
      : x - r > edge && x + r < w - edge && y - r > edge && y + r < h - edge;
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
      withCastShadow(
        ctx,
        r * 0.12,
        () => {
          ctx.fillStyle = '#f1efe6';
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        },
        0.6,
      );
      ctx.strokeStyle = softInk('#6f6a5c', 0.6);
      ctx.lineWidth = ink * 0.4;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.65, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(111, 106, 92, 0.5)';
      ctx.stroke();
    } else if (kind === 'mug') {
      withCastShadow(ctx, r * 0.3, () => {
        ctx.fillStyle = '#7a5a3a';
        ctx.fillRect(x + r * 0.7, y - r * 0.25, r * 0.6, r * 0.5);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.strokeStyle = softInk('#3a2a1a', 0.5);
      ctx.lineWidth = ink * 0.4;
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
      withCastShadow(ctx, r * 0.3, () => {
        ctx.fillStyle = '#f3ead2';
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.strokeStyle = softInk('#8a7a5a', 0.6);
      ctx.lineWidth = ink * 0.4;
      ctx.stroke();
      ctx.fillStyle = '#ffcf4a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * Chairs in the band of {@code margin} round the top, facing it: round the rim of a round table, along the long sides
 * of a rectangular one and at its ends.
 */
function drawChairs(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  margin: number,
  round: boolean,
  wood: string,
  rand: Random,
  ink: number,
): void {
  const depth = CHAIR * PX_PER_SQUARE;
  const spacing = CHAIR_SPACING * PX_PER_SQUARE;
  // Where each chair's middle is, and the way it faces (towards the table), in radians.
  const seats: { x: number; y: number; facing: number }[] = [];
  const band = margin - depth / 2;
  if (round) {
    const r = w / 2 - band;
    const count = Math.max(3, Math.floor((2 * Math.PI * (r - depth)) / spacing));
    const start = rand() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = start + (i / count) * Math.PI * 2;
      seats.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r, facing: a + Math.PI });
    }
  } else {
    const side = (
      length: number,
      place: (t: number) => { x: number; y: number },
      facing: number,
    ) => {
      const count = Math.floor(length / spacing);
      for (let i = 0; i < count; i++) {
        seats.push({ ...place((i + 0.5) / count), facing });
      }
    };
    const across = w - 2 * margin;
    const down = h - 2 * margin;
    side(across, (t) => ({ x: margin + across * t, y: band }), Math.PI / 2);
    side(across, (t) => ({ x: margin + across * t, y: h - band }), -Math.PI / 2);
    side(down, (t) => ({ x: band, y: margin + down * t }), 0);
    side(down, (t) => ({ x: w - band, y: margin + down * t }), Math.PI);
  }
  const color = shade(wood, -0.2);
  for (const seat of seats) {
    ctx.save();
    ctx.translate(seat.x, seat.y);
    ctx.rotate(seat.facing + between(rand, -0.12, 0.12));
    const half = depth * 0.45;
    // The seat, then the back on the side away from the table.
    // The chair's soft shadow; shadow offsets ignore the rotation, so it falls to the bottom right anyway.
    ctx.save();
    ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
    ctx.shadowBlur = depth * 0.12;
    ctx.shadowOffsetX = depth * 0.12;
    ctx.shadowOffsetY = depth * 0.16;
    ctx.beginPath();
    ctx.roundRect(-half, -half, half * 2, half * 2, half * 0.25);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = softInk(shade(wood, -0.65), 0.5);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(-half - depth * 0.08, -half, depth * 0.16, half * 2, depth * 0.05);
    ctx.fillStyle = shade(wood, -0.35);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
