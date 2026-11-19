import { between, fbm, perlin, random, Random, wholeBetween } from './noise';
import {
  channels,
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
import { Point } from './shapes';
import { statuePartImage, loadStatueParts } from './statue-part-library';
import { FIGURE_CENTRE, FIGURE_UNITS, statuePart } from './statue-parts';
import { apply, composeStatue, Matrix, multiply, Placed } from './statue-templates';

/**
 * Statues of people seen from above, on a plinth or not: warriors, knights, mages, priests, kings and angels, put
 * together from drawn parts (statue-parts.ts, statue-templates.ts) and varied a little by the seed.
 */

export const FIGURES: Record<string, { label: string; name: string; standing: boolean }> = {
  warrior: {
    label: 'Warrior with a weapon and shield',
    name: 'statue of a warrior',
    standing: true,
  },
  knight: { label: 'Knight resting on a sword', name: 'statue of a knight', standing: true },
  mage: { label: 'Mage with a staff', name: 'statue of a mage', standing: true },
  priest: { label: 'Priest with a book', name: 'statue of a priest', standing: true },
  king: { label: 'King with crown and sceptre', name: 'statue of a king', standing: true },
  angel: { label: 'Angel', name: 'statue of an angel', standing: true },
  bust: { label: 'Bust', name: 'bust', standing: false },
  face: { label: 'Giant face lying flat', name: 'giant stone face', standing: false },
  'hooded-face': {
    label: 'Giant hooded face lying flat',
    name: 'giant hooded face',
    standing: false,
  },
  lion: { label: 'Lion lying down', name: 'statue of a lion', standing: false },
  gargoyle: { label: 'Gargoyle', name: 'gargoyle', standing: false },
  dragon: { label: 'Dragon', name: 'statue of a dragon', standing: false },
  serpent: { label: 'Coiled serpent', name: 'statue of a serpent', standing: false },
  pieces: {
    label: 'Broken pieces: a head, hands, feet',
    name: 'broken statue pieces',
    standing: false,
  },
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
    const name = `${CONDITIONS[conditionOf(settings)].prefix}${FIGURES[figureOf(settings)].name}`;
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

  prepare: loadStatueParts,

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
    drawStatue(ctx, {
      x: size / 2,
      y: size / 2,
      u: size * (plinth === 'none' ? 0.95 : 0.82),
      figure: figureOf(settings),
      // Each statue's stone or metal is a shade lighter or darker than the next.
      color: shade(material.color, between(rand, -0.04, 0.04)),
      weathered: material.weathered,
      condition,
      seed: Math.floor(rand() * 2 ** 32),
      weapon: text(settings, 'weapon', 'any'),
      // Broken pieces stay on the picture: within its edge, less the margin round the plinth.
      reach: size * 0.45,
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
  // The plinth's own soft shadow on the ground, to the bottom right.
  ctx.save();
  ctx.shadowColor = 'rgba(25, 32, 45, 0.45)';
  ctx.shadowBlur = size * 0.035;
  ctx.shadowOffsetX = size * 0.025;
  ctx.shadowOffsetY = size * 0.035;
  slab(0);
  ctx.fillStyle = shade(color, -0.15);
  ctx.fill();
  ctx.restore();
  slab(0);
  ctx.strokeStyle = rgba(shade(color, -0.6), 0.7);
  ctx.lineWidth = ink * 0.7;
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
  // The stone mottled, and on an old plinth moss and grime, over the whole slab.
  const texture = stoneTexture(size, Math.floor(rand() * 2 ** 32), condition);
  if (texture) {
    ctx.save();
    slab(0);
    ctx.clip();
    ctx.drawImage(texture, 0, 0, size, size);
    ctx.restore();
  }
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
  } else if (condition === 'weathered') {
    cracks(ctx, size / 2, size / 2, size * 0.42, rgba(shade(color, -0.6), 0.6), rand, ink * 0.7, 2);
  }
}

/**
 * Mottling for a plinth {@code size} pixels across: lighter and darker patches of the stone, at half the resolution
 * (they are soft anyway), and on a weathered or broken one moss and grime in patches. Null where there is no
 * offscreen canvas (tests).
 */
function stoneTexture(size: number, seed: number, condition: string): OffscreenCanvas | null {
  const half = Math.max(1, Math.round(size / 2));
  const ctx = scratchCanvas(half, half);
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(half, half);
  const moss = condition === 'ruined' ? 0.12 : condition === 'weathered' ? 0.25 : 2;
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const n = fbm(x, y, half * 0.18, seed, 4) + perlin(x, y, half * 0.025, seed + 9) * 0.25;
      const i = (y * half + x) * 4;
      const green = fbm(x, y, half * 0.25, seed + 21, 3);
      if (green > moss) {
        image.data[i] = 80;
        image.data[i + 1] = 100;
        image.data[i + 2] = 50;
        image.data[i + 3] = Math.min(150, (green - moss) * 700);
      } else {
        const v = n > 0 ? 255 : 20;
        image.data[i] = v;
        image.data[i + 1] = v;
        image.data[i + 2] = v + (n > 0 ? 0 : 10);
        image.data[i + 3] = Math.min(255, Math.abs(n) * (n > 0 ? 60 : 75));
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return ctx.canvas;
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
/** What {@link drawStatue} draws, and where: a figure {@code u} across, centred on (x, y), facing down. */
export interface StatueDrawing {
  x: number;
  y: number;
  u: number;
  /** The kind of statue: one of {@link FIGURES}. */
  figure: string;
  /** The material's colour, which the grey parts take. */
  color: string;
  /** Moss, verdigris or tarnish, for a weathered or broken statue. */
  weathered: string;
  condition: string;
  seed: number;
  /** A warrior's weapon: one of {@link WEAPONS}, "any" (the default) for one at random. */
  weapon?: string;
  /** How far from the centre broken pieces may lie, in pixels; half the figure's width and a little more by default. */
  reach?: number;
}

/** A canvas to draw a statue on before it is tinted; null where there is none (tests, very old browsers). */
function scratchCanvas(width: number, height: number): OffscreenCanvasRenderingContext2D | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  return new OffscreenCanvas(Math.max(1, width), Math.max(1, height)).getContext('2d');
}

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Draws placed parts with the transform from figure units to the picture's pixels. */
function drawParts(ctx: Context, placed: readonly Placed[], toPicture: Matrix): void {
  for (const p of placed) {
    const image = statuePartImage(p.part);
    if (!image) {
      continue;
    }
    const part = statuePart(p.part);
    const m = multiply(toPicture, p.transform);
    // Points of the clip and the break, kept on the canvas: what lies beyond its edge is never drawn anyway.
    const onCanvas = (q: { x: number; y: number }) => {
      const r = apply(m, q);
      return {
        x: Math.min(ctx.canvas.width, Math.max(0, r.x)),
        y: Math.min(ctx.canvas.height, Math.max(0, r.y)),
      };
    };
    ctx.save();
    if (p.cut) {
      // Only the side of the jagged line that is kept, to the edge of the part's box, in the picture's pixels.
      const edge = p.cut.keep === 'before' ? 0 : part.height;
      const line = p.cut.line;
      const outline = [
        { x: 0, y: edge },
        { x: 0, y: line[0].y },
        ...line,
        { x: part.width, y: line[line.length - 1].y },
        { x: part.width, y: edge },
      ].map(onCanvas);
      ctx.beginPath();
      outline.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.clip();
    }
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    ctx.drawImage(image, 0, 0, part.width, part.height);
    ctx.restore();
    if (p.cut) {
      // Ink along the break, only where the part is (the line runs across its whole box).
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      ctx.strokeStyle = '#22272d';
      ctx.lineWidth = Math.max(1, Math.hypot(m[0], m[1]) * 1.6);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      p.cut.line.map(onCanvas).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
      ctx.restore();
    }
  }
}

/**
 * Moss, verdigris or tarnish over the statue: the weathering colour where fractal noise is high, more of it on a
 * broken statue than on a weathered one.
 */
function weathering(
  width: number,
  height: number,
  color: string,
  amount: number,
  seed: number,
  scale: number,
): ImageData | null {
  const ctx = scratchCanvas(1, 1);
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(width, height);
  const [r, g, b] = channels(color);
  // Higher amounts lower the noise level the patches start at, so they cover more.
  const threshold = 0.3 - amount * 0.4;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = fbm(x, y, scale, seed, 4) + perlin(x, y, scale * 0.08, seed + 5) * 0.12;
      const cover = Math.max(0, Math.min(1, (n - threshold) * 4));
      const i = (y * width + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = cover * 200;
    }
  }
  return image;
}

/**
 * A statue put together from parts (see statue-templates.ts), facing down: the parts are drawn in grey, then the whole
 * statue is tinted to its material and, when weathered or broken, mottled with moss, verdigris or tarnish. A broken one
 * also has cracks. Without an offscreen canvas (tests) the parts are drawn untinted, straight onto the picture.
 */
export function drawStatue(ctx: CanvasRenderingContext2D, s: StatueDrawing): void {
  const scale = s.u / FIGURE_UNITS;
  const reach = s.reach ?? s.u * 0.6;
  const composition = composeStatue(
    s.figure,
    { settings: { weapon: s.weapon ?? 'any' }, condition: s.condition, bound: reach / scale },
    s.seed,
  );
  const placed = [...composition.fallen, ...composition.parts];
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  const toPicture: Matrix = [
    scale,
    0,
    0,
    scale,
    s.x - FIGURE_CENTRE.x * scale,
    s.y - FIGURE_CENTRE.y * scale,
  ];
  const grey = scratchCanvas(width, height);
  const tinted = scratchCanvas(width, height);
  if (!grey || !tinted) {
    drawParts(ctx, placed, toPicture);
  } else {
    drawParts(grey, placed, toPicture);
    // The material: multiplied over the greys, kept to the statue's shape. The parts' middle greys are about 0.8, so
    // the colour is lightened to match: they come out as the material itself, black stays ink.
    tinted.drawImage(grey.canvas, 0, 0);
    tinted.globalCompositeOperation = 'multiply';
    tinted.fillStyle = shade(s.color, 0.25);
    tinted.fillRect(0, 0, width, height);
    tinted.globalCompositeOperation = 'destination-in';
    tinted.drawImage(grey.canvas, 0, 0);
    if (s.condition !== 'kept') {
      const moss = weathering(
        width,
        height,
        s.weathered,
        s.condition === 'ruined' ? 0.5 : 0.3,
        s.seed + 17,
        s.u * 0.3,
      );
      const layer = moss && scratchCanvas(width, height);
      if (moss && layer) {
        layer.putImageData(moss, 0, 0);
        tinted.globalCompositeOperation = 'source-atop';
        tinted.globalAlpha = 0.6;
        tinted.drawImage(layer.canvas, 0, 0);
      }
    }
    // The statue's shadow on the ground, falling to the bottom right, a cool grey whatever its material.
    ctx.save();
    ctx.shadowColor = 'rgba(25, 34, 48, 0.5)';
    ctx.shadowBlur = s.u * 0.045;
    ctx.shadowOffsetX = s.u * 0.055;
    ctx.shadowOffsetY = s.u * 0.075;
    ctx.drawImage(tinted.canvas, 0, 0);
    ctx.restore();
  }
  if (s.condition === 'ruined') {
    cracks(
      ctx,
      s.x,
      s.y,
      s.u * 0.3,
      shade(s.color, -0.6),
      random(s.seed + 29),
      Math.max(1, s.u * 0.006),
      2,
    );
  }
}
