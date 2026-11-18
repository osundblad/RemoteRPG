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
  warrior: { label: 'Warrior with a weapon and shield', name: 'warrior' },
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

/** What a warrior may hold; "any" picks one at random for each design. */
export const WEAPONS: Record<string, string> = {
  any: 'Any, at random',
  sword: 'Sword',
  spear: 'Spear',
  mace: 'Mace',
  axe: 'Axe',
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
      key: 'weapon',
      label: 'Weapon',
      type: 'select',
      options: Object.entries(WEAPONS).map(([value, label]) => ({ value, label })),
      showIf: (s) => figureOf(s) === 'warrior',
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
    weapon: 'any',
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
      weapon: text(settings, 'weapon', 'any'),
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
  /** A warrior's weapon: one of {@link WEAPONS}, "any" (the default) for one at random. */
  weapon?: string;
}

/** What a held thing is, from its butt (0) to its tip (1), in the figure's units. */
type Held = 'sword' | 'spear' | 'mace' | 'axe' | 'staff' | 'sceptre';

/** Where a held thing is: its butt, the way it points (radians, 0 to the right, π/2 down) and its length. */
interface Placed {
  kind: Held;
  x: number;
  y: number;
  angle: number;
  length: number;
}

/** How far along a held thing the hand grips it. */
const GRIP: Record<Held, number> = {
  sword: 0.08,
  spear: 0.35,
  mace: 0.12,
  axe: 0.12,
  staff: 0.4,
  sceptre: 0.25,
};

/** A held thing gripped at (hx, hy), pointing at {@code angle}. */
function held(kind: Held, hx: number, hy: number, angle: number, length: number): Placed {
  const back = GRIP[kind] * length;
  return {
    kind,
    x: hx - Math.cos(angle) * back,
    y: hy - Math.sin(angle) * back,
    angle,
    length,
  };
}

/**
 * A figure seen from above, facing down (the GM turns the object to face it another way): shoulders, arms, head and
 * what it holds, shaded as one material lit from the top left. A broken one has lost its head, or what it held has
 * snapped, or both, and the pieces lie about it.
 */
export function drawFigure(ctx: CanvasRenderingContext2D, f: FigureDrawing): void {
  const { x, y, u, color, ink, rand } = f;
  const broken = f.condition === 'ruined';
  // Each statue is carved a little differently: what it holds leans, and its head turns, a little.
  const sway = between(rand, -0.05, 0.05);
  // What a broken statue has lost, and where the pieces fell.
  const headOff = broken && rand() < 0.5;
  const heldBroken = broken && (!headOff || rand() < 0.4);
  const headFall = rand() * Math.PI * 2;
  const pieceFall = headFall + Math.PI + between(rand, -1, 1);
  const snap = between(rand, 0.4, 0.65);
  const weapon =
    f.weapon && f.weapon !== 'any' && WEAPONS[f.weapon]
      ? f.weapon
      : (['sword', 'spear', 'mace', 'axe'] as const)[Math.floor(rand() * 4)];
  const emblem = Math.floor(rand() * 3);

  const at = (px: number, py: number) => ({ x: x + px * u, y: y + py * u });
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
      points.map(([px, py]) => at(px, py)),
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
  /** A thin carved line: folds, seams and the like. */
  const groove = (x0: number, y0: number, x1: number, y1: number, alpha = 0.55) => {
    ctx.beginPath();
    ctx.moveTo(x + x0 * u, y + y0 * u);
    ctx.lineTo(x + x1 * u, y + y1 * u);
    ctx.strokeStyle = rgba(shade(color, -0.6), alpha);
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
  };
  const dot = (cx: number, cy: number, r: number, tone: number) => {
    ctx.beginPath();
    ctx.arc(x + cx * u, y + cy * u, r * u, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, tone);
    ctx.fill();
  };

  /** The part of a held thing from {@code from} to {@code to} along it, with a jagged end where it broke. */
  const drawHeld = (p: Placed, from = 0, to = 1) => {
    const dx = Math.cos(p.angle);
    const dy = Math.sin(p.angle);
    // A point {@code along} the thing (0 to 1) and {@code across} it (in the figure's units).
    const pt = (along: number, across: number): [number, number] => [
      p.x + dx * along * p.length - dy * across,
      p.y + dy * along * p.length + dx * across,
    ];
    const shaft = (a: number, b: number, width: number, tone = 0) => {
      const s = Math.max(a, from);
      const e = Math.min(b, to);
      if (e > s) {
        line(...pt(s, 0), ...pt(e, 0), width, tone);
      }
    };
    const within = (t: number) => t >= from && t <= to;
    const jag = (t: number, half: number): [number, number][] => [
      pt(t, -half),
      pt(t + 0.03, -half * 0.3),
      pt(t - 0.02, half * 0.3),
      pt(t + 0.02, half),
    ];
    switch (p.kind) {
      case 'sword': {
        if (within(0)) {
          part(ellipse(...pt(0, 0), 0.025, 0.025), 0.15);
        }
        shaft(0, 0.15, 0.022, -0.1);
        if (within(0.16)) {
          line(...pt(0.16, -0.075), ...pt(0.16, 0.075), 0.022, 0.1);
        }
        const s = Math.max(0.17, from);
        const e = Math.min(1, to);
        if (e > s) {
          const half = 0.026;
          // The blade tapers to its point over its last part; a snapped blade ends jagged.
          const edge = (t: number) => (t < 0.82 ? half : half * Math.max(0, (1 - t) / 0.18));
          const left: [number, number][] = [];
          const right: [number, number][] = [];
          for (const t of [s, ...[0.82].filter((k) => k > s && k < e), e]) {
            left.push(pt(t, -edge(t)));
            right.push(pt(t, edge(t)));
          }
          const outline: [number, number][] = [
            ...(s > 0.17 ? jag(s, half).reverse() : []),
            ...left,
            ...(e < 1 ? jag(e, half) : []),
            ...right.reverse(),
          ];
          part(polygon(outline), 0.2);
          // The fuller down the middle of the blade.
          const fs = Math.max(s, 0.2);
          const fe = Math.min(e, 0.75);
          if (fe > fs) {
            groove(...pt(fs, 0), ...pt(fe, 0));
          }
        }
        break;
      }
      case 'spear': {
        if (within(0)) {
          part(ellipse(...pt(0, 0), 0.018, 0.018), -0.1);
        }
        shaft(0, 0.8, 0.02, -0.15);
        if (to >= 0.8) {
          const s = Math.max(0.8, from);
          const outline: [number, number][] =
            s > 0.8
              ? [...jag(s, 0.02), pt(0.9, 0.045), pt(1, 0), pt(0.9, -0.045)]
              : [pt(0.8, -0.015), pt(0.9, -0.045), pt(1, 0), pt(0.9, 0.045), pt(0.8, 0.015)];
          part(polygon(outline), 0.2);
          groove(...pt(Math.max(s, 0.82), 0), ...pt(0.97, 0));
        }
        break;
      }
      case 'mace': {
        shaft(0, 0.75, 0.024, -0.1);
        if (within(0.82)) {
          const [hx, hy] = pt(0.82, 0);
          const flanges: [number, number][] = [];
          for (let k = 0; k < 14; k++) {
            const a = (k / 14) * Math.PI * 2;
            const r = k % 2 ? 0.05 : 0.075;
            flanges.push([hx + Math.cos(a) * r, hy + Math.sin(a) * r]);
          }
          part(polygon(flanges), 0.1);
          part(ellipse(hx, hy, 0.03, 0.03), 0.25);
        }
        break;
      }
      case 'axe': {
        shaft(0, 0.98, 0.024, -0.15);
        if (within(0.82)) {
          // A bearded blade on one side, its cutting edge curved, and a short spike on the other.
          const blade: [number, number][] = [pt(0.9, 0.015), pt(0.72, 0.015)];
          for (let k = 0; k <= 6; k++) {
            const t = 0.6 + (k / 6) * 0.38;
            blade.push(pt(t, 0.1 + 0.06 * Math.sin((k / 6) * Math.PI)));
          }
          part(polygon(blade), 0.2);
          groove(...pt(0.64, 0.105), ...pt(0.95, 0.105), 0.4);
          part(polygon([pt(0.78, -0.015), pt(0.82, -0.07), pt(0.86, -0.015)]), 0.1);
        }
        break;
      }
      case 'staff': {
        shaft(0, 0.9, 0.026, -0.2);
        for (const knot of [0.3, 0.6]) {
          if (within(knot)) {
            dot(...pt(knot, 0), 0.016, -0.35);
          }
        }
        if (within(1)) {
          part(ellipse(...pt(0.95, 0), 0.055, 0.055), 0.35);
          dot(...pt(0.95, -0.02), 0.015, 0.6);
        }
        break;
      }
      case 'sceptre': {
        shaft(0, 0.88, 0.02, 0.05);
        if (within(1)) {
          part(ellipse(...pt(0.93, 0), 0.038, 0.038), 0.3);
          groove(...pt(0.93, -0.03), ...pt(0.93, 0.03));
        }
        break;
      }
    }
  };
  /** What the figure holds: whole, or snapped with the end lying where it fell. */
  const drawWhole = (p: Placed) => {
    if (!heldBroken) {
      drawHeld(p);
      return;
    }
    drawHeld(p, 0, snap);
    // The broken-off end lies across the radius it fell along, so it stays near the figure.
    const middle = (snap + 1) / 2;
    const angle = pieceFall + Math.PI / 2 + between(rand, -0.4, 0.4);
    const lx = Math.cos(pieceFall) * 0.3;
    const ly = Math.sin(pieceFall) * 0.3;
    drawHeld(
      {
        ...p,
        angle,
        x: lx - Math.cos(angle) * middle * p.length,
        y: ly - Math.sin(angle) * middle * p.length,
      },
      snap,
      1,
    );
  };
  const robeFolds = () => {
    for (let k = 0; k < 7; k++) {
      const a = Math.PI * (0.15 + (k / 6) * 0.7) + between(rand, -0.05, 0.05);
      groove(
        Math.cos(a) * 0.17,
        0.03 + Math.sin(a) * 0.17,
        Math.cos(a) * 0.29,
        0.03 + Math.sin(a) * 0.29,
      );
    }
  };
  const pauldrons = () => {
    for (const side of [-1, 1]) {
      part(ellipse(side * 0.24, -0.01, 0.085, 0.07), 0.1);
      groove(side * 0.18, -0.03, side * 0.3, -0.03, 0.4);
      dot(side * 0.24, 0.02, 0.008, -0.5);
    }
  };

  // The shadow of the whole figure.
  ctx.beginPath();
  ctx.ellipse(x + u * 0.05, y + u * 0.06, u * 0.36, u * 0.3, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.fill();

  const robed = ['mage', 'priest', 'king', 'angel'].includes(f.figure);
  if (f.figure === 'angel') {
    // Wings spread behind the shoulders: long feathers fanning out and back, the outer ones longest. A broken angel has
    // lost most of one wing; a feather of it lies beside it.
    const lostWing = broken && !headOff ? (rand() < 0.5 ? -1 : 1) : 0;
    for (const side of [-1, 1]) {
      for (let k = 4; k >= 0; k--) {
        if (side === lostWing && k < 3) {
          continue;
        }
        const angle = -0.25 - k * 0.22;
        const length = 0.36 - k * 0.035;
        const dx = Math.cos(angle) * side;
        const dy = Math.sin(angle);
        const cx = side * 0.12 + (dx * length) / 2;
        const cy = -0.04 + (dy * length) / 2;
        part(ellipse(cx, cy, length / 2, 0.05, Math.atan2(dy, dx)), 0.12 - k * 0.04);
        groove(
          cx - (dx * length) / 2.6,
          cy - (dy * length) / 2.6,
          cx + (dx * length) / 2.6,
          cy + (dy * length) / 2.6,
          0.4,
        );
      }
    }
    if (lostWing) {
      const fx = Math.cos(pieceFall) * 0.32;
      const fy = Math.sin(pieceFall) * 0.32;
      part(ellipse(fx, fy, 0.12, 0.045, pieceFall + Math.PI / 2), 0.05);
    }
  }
  if (f.figure === 'knight' || f.figure === 'king') {
    // A cape falling down the back, in folds; a king's trimmed with ermine.
    part(() => {
      ctx.beginPath();
      ctx.ellipse(x, y - u * 0.02, u * 0.34, u * 0.32, 0, Math.PI, Math.PI * 2);
      ctx.closePath();
    }, -0.15);
    for (const fold of [-0.18, 0, 0.18]) {
      line(fold * 0.6, -0.08, fold, -0.3 + Math.abs(fold) * 0.3, 0.006, -0.35);
    }
    if (f.figure === 'king') {
      for (let k = 1; k < 12; k++) {
        const a = Math.PI + (k / 12) * Math.PI;
        dot(Math.cos(a) * 0.31, -0.02 + Math.sin(a) * 0.29, 0.012, 0.45);
        dot(Math.cos(a) * 0.31, -0.02 + Math.sin(a) * 0.29, 0.004, -0.6);
      }
    }
  }
  if (robed) {
    part(ellipse(0, 0.03, 0.3, 0.3), -0.05);
    robeFolds();
  }
  part(ellipse(0, 0, 0.29, 0.15));
  if (f.figure === 'priest') {
    // A stole hanging down the front.
    for (const side of [-1, 1]) {
      line(side * 0.07, 0.02, side * 0.06, 0.3, 0.025, 0.15);
    }
  }

  switch (f.figure) {
    case 'warrior': {
      pauldrons();
      part(ellipse(-0.26, 0.08, 0.07, 0.12));
      const lengths = {
        sword: [0.3, 0.42],
        spear: [0.48, 0.58],
        mace: [0.28, 0.38],
        axe: [0.3, 0.42],
      };
      const [shortest, longest] = lengths[weapon as keyof typeof lengths];
      drawWhole(
        held(
          weapon as Held,
          -0.27,
          0.12,
          Math.PI / 2 + between(rand, 0, 0.3) + sway,
          between(rand, shortest, longest),
        ),
      );
      part(ellipse(-0.27, 0.12, 0.04, 0.04), 0.05);
      // The shield on the other arm: a rim, and a boss, a cross or a star on it.
      part(ellipse(0.27, 0.1, 0.15, 0.15));
      part(ellipse(0.27, 0.1, 0.125, 0.125), 0.08);
      if (emblem === 0) {
        part(ellipse(0.27, 0.1, 0.045, 0.045), 0.25);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          dot(0.27 + Math.cos(a) * 0.137, 0.1 + Math.sin(a) * 0.137, 0.008, 0.4);
        }
      } else if (emblem === 1) {
        line(0.27, -0.02, 0.27, 0.22, 0.025, 0.2);
        line(0.15, 0.1, 0.39, 0.1, 0.025, 0.2);
      } else {
        const star: [number, number][] = [];
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k / 10) * Math.PI * 2;
          const r = k % 2 ? 0.035 : 0.09;
          star.push([0.27 + Math.cos(a) * r, 0.1 + Math.sin(a) * r]);
        }
        part(polygon(star), 0.25);
      }
      break;
    }
    case 'knight':
      pauldrons();
      part(ellipse(-0.12, 0.12, 0.06, 0.11, 0.6));
      part(ellipse(0.12, 0.12, 0.06, 0.11, -0.6));
      drawWhole(held('sword', 0, 0.17, Math.PI / 2 + sway, 0.36));
      part(ellipse(0, 0.17, 0.05, 0.035), 0.05);
      break;
    case 'mage':
      part(ellipse(0.24, 0.1, 0.07, 0.12, -0.3));
      drawWhole(held('staff', 0.28, 0.18, -Math.PI / 2 + 0.35 + sway, 0.7));
      part(ellipse(0.28, 0.18, 0.035, 0.035), 0.05);
      part(ellipse(-0.24, 0.1, 0.07, 0.12, 0.3));
      break;
    case 'priest': {
      part(ellipse(-0.1, 0.13, 0.06, 0.1, 0.5));
      part(ellipse(0.1, 0.13, 0.06, 0.1, -0.5));
      // The book: held open in both hands, or fallen beside a broken statue.
      const fallen = heldBroken;
      const bx = fallen ? Math.cos(pieceFall) * 0.32 : 0;
      const by = fallen ? Math.sin(pieceFall) * 0.32 : 0.21;
      part(
        polygon([
          [bx - 0.11, by - 0.06],
          [bx + 0.11, by - 0.06],
          [bx + 0.11, by + 0.06],
          [bx - 0.11, by + 0.06],
        ]),
        0.15,
      );
      line(bx, by - 0.06, bx, by + 0.06, 0.006, -0.3);
      for (const side of [-1, 1]) {
        for (let k = 1; k < 4; k++) {
          groove(
            bx + side * 0.02,
            by - 0.06 + k * 0.03,
            bx + side * 0.09,
            by - 0.06 + k * 0.03,
            0.35,
          );
        }
      }
      break;
    }
    case 'king':
      part(ellipse(0.24, 0.1, 0.07, 0.12, -0.3));
      drawWhole(held('sceptre', 0.27, 0.16, Math.PI / 2 - 0.35 + sway, 0.32));
      part(ellipse(0.27, 0.16, 0.035, 0.035), 0.05);
      part(ellipse(-0.24, 0.1, 0.07, 0.12, 0.3));
      break;
    case 'angel':
      part(ellipse(-0.05, 0.15, 0.05, 0.1, 0.3));
      part(ellipse(0.05, 0.15, 0.05, 0.1, -0.3));
      break;
  }

  // The head: on the neck, or lying where it fell when broken off.
  if (headOff) {
    part(ellipse(0, 0.03, 0.06, 0.06), -0.25);
  }
  // A mage's broad hat lands closer in, so it stays on the plinth.
  const fall = f.figure === 'mage' ? 0.28 : 0.36;
  const hx = headOff ? Math.cos(headFall) * fall : sway * 0.4;
  const hy = headOff ? Math.sin(headFall) * fall : 0.03;
  if (f.figure === 'priest') {
    // A hood, its opening towards the face.
    part(ellipse(hx, hy - 0.03, 0.15, 0.15), -0.1);
    groove(hx - 0.1, hy + 0.04, hx + 0.1, hy + 0.04, 0.5);
  }
  if (f.figure === 'mage') {
    part(ellipse(hx, hy, 0.2, 0.2), -0.05);
    part(ellipse(hx, hy, 0.1, 0.1), 0.05);
    ctx.beginPath();
    ctx.arc(x + hx * u, y + hy * u, u * 0.1, 0, Math.PI * 2);
    ctx.strokeStyle = shade(color, -0.4);
    ctx.lineWidth = u * 0.015;
    ctx.stroke();
    part(ellipse(hx + 0.03, hy + 0.04, 0.03, 0.03), 0.2);
  } else {
    if (f.figure === 'angel') {
      // Curls round the head.
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        part(ellipse(hx + Math.cos(a) * 0.1, hy + Math.sin(a) * 0.1, 0.03, 0.03), 0.1);
      }
    }
    part(ellipse(hx, hy, 0.11, 0.11), 0.05);
  }
  if (f.figure === 'warrior') {
    // A crested helmet with a nose guard.
    line(hx, hy - 0.12, hx, hy + 0.06, 0.03, -0.2);
    line(hx, hy + 0.06, hx, hy + 0.12, 0.012, -0.1);
    groove(hx - 0.1, hy + 0.03, hx + 0.1, hy + 0.03, 0.5);
  } else if (f.figure === 'knight') {
    // A great helm: the visor's slit and breathing holes at the front.
    line(hx - 0.07, hy + 0.06, hx + 0.07, hy + 0.06, 0.012, -0.4);
    groove(hx, hy - 0.11, hx, hy + 0.11, 0.4);
    for (const side of [-1, 1]) {
      dot(hx + side * 0.04, hy + 0.09, 0.006, -0.5);
    }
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
      dot(hx + Math.cos(a + Math.PI / 6) * 0.1, hy + Math.sin(a + Math.PI / 6) * 0.1, 0.012, 0.5);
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
    // Chips of the figure round its feet.
    for (let i = 0, n = wholeBetween(rand, 3, 5); i < n; i++) {
      const a = rand() * Math.PI * 2;
      const d = between(rand, 0.3, 0.4);
      const cx = x + Math.cos(a) * d * u;
      const cy = y + Math.sin(a) * d * u;
      const r = u * between(rand, 0.015, 0.035);
      tracePolygon(
        ctx,
        [0, 1, 2, 3, 4].map((k) => {
          const b = (k / 5) * Math.PI * 2 + rand();
          return { x: cx + Math.cos(b) * r, y: cy + Math.sin(b) * r };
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
