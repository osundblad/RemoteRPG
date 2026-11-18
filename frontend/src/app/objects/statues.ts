import { between, random, Random, wholeBetween } from './noise';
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
import { Point, tracePolygon } from './shapes';

/** Statues of people seen from above, on a plinth or not: warriors, knights, mages, priests, kings and angels. */

export const FIGURES: Record<string, { label: string; name: string }> = {
  warrior: { label: 'Warrior with sword and shield', name: 'warrior' },
  knight: { label: 'Knight resting on a sword', name: 'knight' },
  mage: { label: 'Mage with a staff', name: 'mage' },
  priest: { label: 'Priest with a book', name: 'priest' },
  king: { label: 'King with crown and sceptre', name: 'king' },
  angel: { label: 'Angel', name: 'angel' },
};

export const STATUE_MATERIALS: Record<string, { label: string; color: string; weathered: string }> =
  {
    stone: { label: 'Stone', color: '#a9a397', weathered: '#5f7a3a' },
    marble: { label: 'Marble', color: '#e6e2da', weathered: '#7d8a5a' },
    bronze: { label: 'Bronze', color: '#9a6b35', weathered: '#4f9a86' },
    gold: { label: 'Gold', color: '#d9b043', weathered: '#6e5a2a' },
  };

export const CONDITIONS: Record<string, { label: string; prefix: string }> = {
  kept: { label: 'Well kept', prefix: '' },
  weathered: { label: 'Weathered', prefix: 'Weathered ' },
  ruined: { label: 'Old and broken', prefix: 'Broken ' },
};

/** The condition's options, for the generators that offer one. */
export const CONDITION_OPTIONS = Object.entries(CONDITIONS).map(([value, c]) => ({
  value,
  label: c.label,
}));

const figureOf = (settings: Settings) =>
  FIGURES[text(settings, 'figure')] ? text(settings, 'figure') : 'warrior';
const materialOf = (settings: Settings) =>
  STATUE_MATERIALS[text(settings, 'material')] ?? STATUE_MATERIALS['stone'];
const conditionOf = (settings: Settings) =>
  CONDITIONS[text(settings, 'condition')] ? text(settings, 'condition') : 'kept';

export const STATUES: ObjectGenerator = {
  id: 'statue',
  label: 'Statues',
  fields: [
    {
      key: 'figure',
      label: 'Figure',
      type: 'select',
      options: Object.entries(FIGURES).map(([value, f]) => ({ value, label: f.label })),
    },
    {
      key: 'material',
      label: 'Material',
      type: 'select',
      options: Object.entries(STATUE_MATERIALS).map(([value, m]) => ({ value, label: m.label })),
    },
    {
      key: 'plinth',
      label: 'Plinth',
      type: 'select',
      options: [
        { value: 'square', label: 'Square' },
        { value: 'round', label: 'Round' },
        { value: 'none', label: 'None' },
      ],
    },
    { key: 'size', label: 'Size (squares across)', type: 'number', min: 1, max: 4, step: 0.5 },
    { key: 'condition', label: 'Condition', type: 'select', options: CONDITION_OPTIONS },
    {
      key: 'blocksVision',
      label: 'Blocks vision',
      title: 'With fog of war, the PCs cannot see past it',
      type: 'checkbox',
    },
  ],
  defaults: {
    figure: 'warrior',
    material: 'stone',
    plinth: 'square',
    size: 1.5,
    condition: 'kept',
    blocksVision: false,
  },

  spec(settings: Settings): ObjectSpec {
    const size = number(settings, 'size', 1.5, 1, 4);
    const name = `${CONDITIONS[conditionOf(settings)].prefix}statue of a ${FIGURES[figureOf(settings)].name}`;
    return {
      name: name.charAt(0).toUpperCase() + name.slice(1),
      description: '',
      width: size,
      height: size,
      round: text(settings, 'plinth') === 'round',
      color: materialOf(settings).color,
      opacity: 1,
      blocksVision: flag(settings, 'blocksVision'),
      visionLimit: null,
      image: true,
    };
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const size = number(settings, 'size', 1.5, 1, 4) * PX_PER_SQUARE;
    const rand = random(seed);
    const ink = Math.max(1.5, size * 0.012);
    const material = materialOf(settings);
    const condition = conditionOf(settings);
    const plinth = text(settings, 'plinth', 'square');
    const metal = material === STATUE_MATERIALS['bronze'] || material === STATUE_MATERIALS['gold'];
    // Metal stands on granite; stone and marble on a plinth of their own stone, a little darker.
    const plinthColor = metal ? '#7d7b76' : shade(material.color, -0.12);
    if (plinth !== 'none') {
      drawPlinth(ctx, size, plinth === 'round', plinthColor, condition, rand, ink);
    }
    drawFigure(ctx, {
      x: size / 2,
      y: size / 2,
      u: size * (plinth === 'none' ? 0.95 : 0.82),
      figure: figureOf(settings),
      color: material.color,
      weathered: material.weathered,
      condition,
      rand,
      ink,
    });
  },
};

/** A plinth filling the picture: a slab with a bevelled top and a plaque at the front. */
function drawPlinth(
  ctx: CanvasRenderingContext2D,
  size: number,
  round: boolean,
  color: string,
  condition: string,
  rand: Random,
  ink: number,
): void {
  const margin = size * 0.05;
  const slab = (inset: number, dx = 0, dy = 0) => {
    ctx.beginPath();
    if (round) {
      ctx.arc(size / 2 + dx, size / 2 + dy, size / 2 - margin - inset, 0, Math.PI * 2);
    } else {
      ctx.rect(
        margin + inset + dx,
        margin + inset + dy,
        size - 2 * (margin + inset),
        size - 2 * (margin + inset),
      );
    }
  };
  slab(0, size * 0.03, size * 0.035);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fill();
  slab(0);
  ctx.fillStyle = shade(color, -0.15);
  ctx.fill();
  ctx.strokeStyle = shade(color, -0.6);
  ctx.lineWidth = ink;
  ctx.stroke();
  slab(size * 0.06);
  const lit = ctx.createLinearGradient(0, 0, size, size);
  lit.addColorStop(0, shade(color, 0.2));
  lit.addColorStop(1, shade(color, -0.05));
  ctx.fillStyle = lit;
  ctx.fill();
  ctx.strokeStyle = rgba(shade(color, -0.5), 0.6);
  ctx.lineWidth = ink * 0.6;
  ctx.stroke();
  // The grain of the stone: specks lighter and darker.
  for (let i = 0; i < 40; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * (size / 2 - margin - size * 0.08);
    const sx = round
      ? size / 2 + Math.cos(a) * d
      : between(rand, margin + size * 0.07, size - margin - size * 0.07);
    const sy = round
      ? size / 2 + Math.sin(a) * d
      : between(rand, margin + size * 0.07, size - margin - size * 0.07);
    ctx.beginPath();
    ctx.arc(sx, sy, size * between(rand, 0.004, 0.01), 0, Math.PI * 2);
    ctx.fillStyle = rgba(shade(color, rand() < 0.5 ? 0.4 : -0.4), 0.5);
    ctx.fill();
  }
  // A bronze plaque at the front.
  ctx.fillStyle = '#7a5a2e';
  ctx.strokeStyle = '#3a2a14';
  ctx.beginPath();
  ctx.rect(size * 0.4, size - margin - size * 0.05, size * 0.2, size * 0.035);
  ctx.fill();
  ctx.stroke();
  if (condition === 'ruined') {
    // Chips out of the edge, and cracks running in from it.
    for (let i = 0, n = wholeBetween(rand, 2, 4); i < n; i++) {
      const p = edgePoint(size, margin, round, rand);
      const r = size * between(rand, 0.03, 0.06);
      // Cut out of the edge, so the chip is a notch rather than a lump.
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    cracks(ctx, size / 2, size / 2, size * 0.42, shade(color, -0.6), rand, ink, 3);
  }
}

/** A random point on the plinth's edge. */
function edgePoint(size: number, margin: number, round: boolean, rand: Random): Point {
  if (round) {
    const a = rand() * Math.PI * 2;
    const r = size / 2 - margin;
    return { x: size / 2 + Math.cos(a) * r, y: size / 2 + Math.sin(a) * r };
  }
  const t = margin + rand() * (size - 2 * margin);
  const side = Math.floor(rand() * 4);
  return [
    { x: t, y: margin },
    { x: size - margin, y: t },
    { x: t, y: size - margin },
    { x: margin, y: t },
  ][side];
}

/** Jagged dark lines starting within {@code radius} of (x, y). */
export function cracks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  rand: Random,
  ink: number,
  count: number,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = ink * 0.6;
  for (let i = 0; i < count; i++) {
    const a0 = rand() * Math.PI * 2;
    let px = x + Math.cos(a0) * radius * between(rand, 0.2, 0.9);
    let py = y + Math.sin(a0) * radius * between(rand, 0.2, 0.9);
    let angle = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let step = 0; step < 4; step++) {
      angle += between(rand, -0.8, 0.8);
      const nx = px + Math.cos(angle) * radius * 0.15;
      const ny = py + Math.sin(angle) * radius * 0.15;
      if (Math.hypot(nx - x, ny - y) > radius) {
        break;
      }
      px = nx;
      py = ny;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
}

/** What {@link drawFigure} draws, and where: a figure {@code u} across, centred on (x, y), facing down. */
export interface FigureDrawing {
  x: number;
  y: number;
  u: number;
  figure: string;
  color: string;
  /** Moss, verdigris or tarnish, for a weathered or broken figure. */
  weathered: string;
  condition: string;
  rand: Random;
  ink: number;
}

/**
 * A figure seen from above, facing down (the GM turns the object to face it another way): shoulders, arms, head and
 * what it holds, shaded as one material lit from the top left. A broken one has lost its head (lying beside it) and
 * the end of what it held.
 */
export function drawFigure(ctx: CanvasRenderingContext2D, f: FigureDrawing): void {
  const { x, y, u, color, ink, rand } = f;
  // Each statue is carved a little differently: what it holds leans, and its head turns, a little.
  const sway = between(rand, -0.05, 0.05);
  const broken = f.condition === 'ruined';
  const part = (draw: () => void, tone = 0) => {
    draw();
    const lit = ctx.createRadialGradient(x - u * 0.25, y - u * 0.25, u * 0.02, x, y, u * 0.6);
    lit.addColorStop(0, shade(color, 0.35 + tone));
    lit.addColorStop(1, shade(color, -0.3 + tone));
    ctx.fillStyle = lit;
    ctx.fill();
    ctx.strokeStyle = shade(color, -0.65);
    ctx.lineWidth = ink * 0.7;
    ctx.stroke();
  };
  const ellipse =
    (cx: number, cy: number, rx: number, ry: number, angle = 0) =>
    () => {
      ctx.beginPath();
      ctx.ellipse(x + cx * u, y + cy * u, rx * u, ry * u, angle, 0, Math.PI * 2);
    };
  const polygon = (points: [number, number][]) => () =>
    tracePolygon(
      ctx,
      points.map(([px, py]) => ({ x: x + px * u, y: y + py * u })),
    );
  const line = (x0: number, y0: number, x1: number, y1: number, width: number, tone = 0) => {
    ctx.beginPath();
    ctx.moveTo(x + x0 * u, y + y0 * u);
    ctx.lineTo(x + x1 * u, y + y1 * u);
    ctx.strokeStyle = shade(color, -0.65);
    ctx.lineWidth = width * u + ink * 1.4;
    ctx.stroke();
    ctx.strokeStyle = shade(color, 0.1 + tone);
    ctx.lineWidth = width * u;
    ctx.stroke();
  };

  // The shadow of the whole figure.
  ctx.beginPath();
  ctx.ellipse(x + u * 0.05, y + u * 0.06, u * 0.36, u * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fill();

  const robed = ['mage', 'priest', 'king', 'angel'].includes(f.figure);
  if (f.figure === 'angel') {
    // Wings spread behind the shoulders: long feathers fanning out and back, the outer ones longest.
    for (const side of [-1, 1]) {
      for (let k = 4; k >= 0; k--) {
        const angle = -0.25 - k * 0.22;
        const length = 0.36 - k * 0.035;
        const dx = Math.cos(angle) * side;
        const dy = Math.sin(angle);
        part(
          ellipse(
            side * 0.12 + (dx * length) / 2,
            -0.04 + (dy * length) / 2,
            length / 2,
            0.05,
            Math.atan2(dy, dx),
          ),
          0.12 - k * 0.04,
        );
      }
    }
  }
  if (f.figure === 'knight' || f.figure === 'king') {
    // A cape falling down the back, in folds.
    part(() => {
      ctx.beginPath();
      ctx.ellipse(x, y - u * 0.02, u * 0.34, u * 0.32, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
    }, -0.15);
    for (const fold of [-0.18, 0, 0.18]) {
      line(fold * 0.6, -0.08, fold, -0.3 + Math.abs(fold) * 0.3, 0.006, -0.35);
    }
  }
  if (robed) {
    part(ellipse(0, 0.03, 0.3, 0.3), -0.05);
  }
  part(ellipse(0, 0, 0.29, 0.15));

  switch (f.figure) {
    case 'warrior':
      part(ellipse(-0.26, 0.08, 0.07, 0.12));
      line(-0.27, 0.16, -0.27 + sway, broken ? 0.28 : 0.44, 0.045, 0.25);
      line(-0.35, 0.17, -0.19, 0.17, 0.03);
      part(ellipse(0.27, 0.1, 0.15, 0.15));
      part(ellipse(0.27, 0.1, 0.05, 0.05), 0.2);
      break;
    case 'knight':
      part(ellipse(-0.12, 0.12, 0.06, 0.11, 0.6));
      part(ellipse(0.12, 0.12, 0.06, 0.11, -0.6));
      line(0, 0.16, sway, broken ? 0.3 : 0.44, 0.05, 0.25);
      line(-0.09, 0.19, 0.09, 0.19, 0.03);
      break;
    case 'mage':
      part(ellipse(0.24, 0.1, 0.07, 0.12, -0.3));
      line(0.28, 0.2, (broken ? 0.35 : 0.4) + sway, broken ? 0.02 : -0.14, 0.03);
      if (!broken) {
        part(ellipse(0.41, -0.16, 0.05, 0.05), 0.3);
      }
      break;
    case 'priest':
      part(ellipse(-0.1, 0.13, 0.06, 0.1, 0.5));
      part(ellipse(0.1, 0.13, 0.06, 0.1, -0.5));
      part(
        polygon([
          [-0.1, 0.15],
          [0.1, 0.15],
          [0.1, 0.27],
          [-0.1, 0.27],
        ]),
        0.15,
      );
      line(0, 0.15, 0, 0.27, 0.006, -0.3);
      break;
    case 'king':
      part(ellipse(0.24, 0.1, 0.07, 0.12, -0.3));
      line(0.27, 0.18, 0.3 + sway, broken ? 0.24 : 0.36, 0.025);
      if (!broken) {
        part(ellipse(0.3, 0.37, 0.035, 0.035), 0.3);
      }
      part(ellipse(-0.24, 0.1, 0.07, 0.12, 0.3));
      break;
    case 'angel':
      part(ellipse(-0.05, 0.15, 0.05, 0.1, 0.3));
      part(ellipse(0.05, 0.15, 0.05, 0.1, -0.3));
      break;
  }

  // The head: on the neck, or lying beside the figure when broken off.
  const head = broken ? { cx: 0.28, cy: 0.3 } : { cx: sway * 0.4, cy: 0.03 };
  if (broken) {
    part(ellipse(0, 0.03, 0.06, 0.06), -0.25);
  }
  const hx = head.cx;
  const hy = head.cy;
  if (f.figure === 'priest') {
    part(ellipse(hx, hy - 0.03, 0.15, 0.15), -0.1);
  }
  if (f.figure === 'mage') {
    part(ellipse(hx, hy, 0.2, 0.2), -0.05);
    part(ellipse(hx, hy, 0.1, 0.1), 0.05);
    part(ellipse(hx + 0.03, hy + 0.04, 0.03, 0.03), 0.2);
  } else {
    part(ellipse(hx, hy, 0.11, 0.11), 0.05);
  }
  if (f.figure === 'warrior') {
    line(hx, hy - 0.12, hx, hy + 0.1, 0.03, -0.2);
  } else if (f.figure === 'knight') {
    line(hx - 0.07, hy + 0.06, hx + 0.07, hy + 0.06, 0.012, -0.4);
  } else if (f.figure === 'king') {
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const tip: [number, number] = [hx + Math.cos(a) * 0.15, hy + Math.sin(a) * 0.15];
      part(
        polygon([
          [hx + Math.cos(a - 0.3) * 0.1, hy + Math.sin(a - 0.3) * 0.1],
          tip,
          [hx + Math.cos(a + 0.3) * 0.1, hy + Math.sin(a + 0.3) * 0.1],
        ]),
        0.25,
      );
    }
  } else if (f.figure === 'angel') {
    ctx.beginPath();
    ctx.arc(x + hx * u, y + hy * u, u * 0.16, 0, Math.PI * 2);
    ctx.strokeStyle = shade(color, 0.4);
    ctx.lineWidth = u * 0.02;
    ctx.stroke();
  }

  if (f.condition !== 'kept') {
    // Moss, verdigris or tarnish in patches, heavier on a broken figure.
    for (let i = 0, n = broken ? 9 : 6; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * u * 0.28;
      ctx.beginPath();
      ctx.ellipse(
        x + Math.cos(a) * r,
        y + Math.sin(a) * r,
        u * between(rand, 0.03, 0.07),
        u * between(rand, 0.02, 0.05),
        rand() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = rgba(f.weathered, 0.45);
      ctx.fill();
    }
  }
  if (broken) {
    cracks(ctx, x, y, u * 0.3, shade(color, -0.7), rand, ink, 3);
    // Chips of the figure at its feet.
    for (let i = 0, n = wholeBetween(rand, 3, 5); i < n; i++) {
      const cx = x + between(rand, -0.38, 0.38) * u;
      const cy = y + between(rand, 0.25, 0.4) * u;
      const r = u * between(rand, 0.015, 0.035);
      tracePolygon(
        ctx,
        [0, 1, 2, 3, 4].map((k) => {
          const a = (k / 5) * Math.PI * 2 + rand();
          return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
        }),
      );
      ctx.fillStyle = shade(color, between(rand, -0.25, 0.1));
      ctx.fill();
      ctx.strokeStyle = shade(color, -0.65);
      ctx.lineWidth = ink * 0.5;
      ctx.stroke();
    }
  }
}
