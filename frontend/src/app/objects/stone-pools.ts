import { inPolygon } from '../board/floor-geometry';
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
import { offset, Point, tracePolygon } from './shapes';
import { mottle, softInk, withCastShadow } from './realism';
import { loadStatueParts } from './statue-part-library';
import { CONDITION_OPTIONS, CONDITIONS, cracks, drawStatue, FIGURES } from './statues';

/**
 * Pools made by people: a basin with a rim of dressed stone, round, rectangular or eight-sided, with water or dry,
 * perhaps with a fountain in the middle. An old and broken one has lost stones from its rim and most of its water.
 */

export const POOL_STONES: Record<string, { label: string; color: string }> = {
  granite: { label: 'Granite', color: '#8a8a86' },
  sandstone: { label: 'Sandstone', color: '#c9a878' },
  marble: { label: 'Marble', color: '#e4e1da' },
  basalt: { label: 'Basalt', color: '#55565b' },
  brick: { label: 'Red brick', color: '#9c4a32' },
};

interface Water {
  label: string;
  deep: string;
  shallow: string;
  glint: string;
}

export const POOL_WATERS: Record<string, Water | null> = {
  clear: { label: 'Clear water', deep: '#1f6390', shallow: '#6fb8d8', glint: '#e8f8ff' },
  murky: { label: 'Murky water', deep: '#33421f', shallow: '#6d7a40', glint: '#c4cf93' },
  dry: null,
};

const WATER_OPTIONS = [
  { value: 'clear', label: 'Clear water' },
  { value: 'murky', label: 'Murky water' },
  { value: 'dry', label: 'Dry' },
];

const shapeOf = (s: Settings) =>
  ['round', 'octagon'].includes(text(s, 'shape')) ? text(s, 'shape') : 'rectangle';
const rimOf = (s: Settings) =>
  ['small', 'concrete'].includes(text(s, 'rim')) ? text(s, 'rim') : 'large';
/** Concrete is its own gray; stones are the chosen stone. */
const stoneOf = (s: Settings) =>
  rimOf(s) === 'concrete'
    ? CONCRETE
    : (POOL_STONES[text(s, 'stone')] ?? POOL_STONES['granite']).color;
const CONCRETE = '#a7a39b';
/** How wide the rim is, in squares. */
const RIM_WIDTHS: Record<string, number> = { narrow: 0.18, medium: 0.3, wide: 0.45 };
const waterOf = (s: Settings) =>
  text(s, 'water') in POOL_WATERS ? POOL_WATERS[text(s, 'water')] : POOL_WATERS['clear'];
/** The figures standing up, the only ones that make a fountain (a bust or a face lying flat does not). */
const STANDING_FIGURES = Object.keys(FIGURES).filter((figure) => FIGURES[figure].standing);

/**
 * The fountain's statue: the figure chosen, when it is one standing up; otherwise (any, at random) one of those the
 * design picks, from a stream of its own so the rest of the design stays as the seed makes it.
 */
export function fountainFigureOf(s: Settings, seed: number): string {
  const chosen = text(s, 'figure');
  if (FIGURES[chosen]?.standing) {
    return chosen;
  }
  return STANDING_FIGURES[Math.floor(random(seed ^ 0x2c1b3c6d)() * STANDING_FIGURES.length)];
}
const fountainOf = (s: Settings) =>
  ['spout', 'tiered', 'statue'].includes(text(s, 'fountain')) ? text(s, 'fountain') : 'none';
const conditionOf = (s: Settings) =>
  CONDITIONS[text(s, 'condition')] ? text(s, 'condition') : 'kept';

export const STONE_POOLS: ObjectGenerator = {
  id: 'stonePool',
  label: 'Pools',
  fields: [
    {
      key: 'shape',
      label: 'Shape',
      type: 'select',
      options: [
        { value: 'rectangle', label: 'Rectangular' },
        { value: 'round', label: 'Round' },
        { value: 'octagon', label: 'Eight-sided' },
      ],
    },
    { key: 'width', label: 'Width (squares)', type: 'number', min: 1, max: 12, step: 0.5 },
    {
      key: 'height',
      label: 'Height (squares)',
      type: 'number',
      min: 1,
      max: 12,
      step: 0.5,
      showIf: (s) => shapeOf(s) === 'rectangle',
    },
    {
      key: 'rim',
      label: 'Rim',
      type: 'select',
      options: [
        { value: 'large', label: 'Large dressed stones' },
        { value: 'small', label: 'Small stones' },
        { value: 'concrete', label: 'Concrete, cast in one piece' },
      ],
    },
    {
      key: 'rimWidth',
      label: 'Rim width',
      type: 'select',
      options: [
        { value: 'narrow', label: 'Narrow' },
        { value: 'medium', label: 'Medium' },
        { value: 'wide', label: 'Wide' },
      ],
    },
    {
      key: 'stone',
      label: 'Stone',
      type: 'select',
      options: Object.entries(POOL_STONES).map(([value, st]) => ({ value, label: st.label })),
      showIf: (s) => rimOf(s) !== 'concrete',
    },
    { key: 'water', label: 'Water', type: 'select', options: WATER_OPTIONS },
    {
      key: 'fountain',
      label: 'Fountain',
      type: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'spout', label: 'A spout in the middle' },
        { value: 'tiered', label: 'Tiered bowls' },
        { value: 'statue', label: 'A statue' },
      ],
    },
    {
      key: 'figure',
      label: 'Statue',
      type: 'select',
      // Only figures standing up: a bust or a face lying flat makes no fountain.
      options: [
        { value: 'any', label: 'Any, at random' },
        ...STANDING_FIGURES.map((value) => ({ value, label: FIGURES[value].label })),
      ],
      showIf: (s) => fountainOf(s) === 'statue',
    },
    { key: 'condition', label: 'Condition', type: 'select', options: CONDITION_OPTIONS },
    {
      key: 'coins',
      label: 'Coins in the water',
      type: 'checkbox',
      showIf: (s) => waterOf(s) !== null,
    },
  ],
  defaults: {
    shape: 'rectangle',
    width: 3,
    height: 2,
    rim: 'large',
    rimWidth: 'medium',
    stone: 'granite',
    water: 'clear',
    fountain: 'none',
    figure: 'any',
    condition: 'kept',
    coins: false,
  },

  // The statue in a fountain is drawn from the statue parts.
  prepare: loadStatueParts,

  spec(settings: Settings): ObjectSpec {
    const shape = shapeOf(settings);
    const width = numberSetting(STONE_POOLS, 'width', settings);
    const water = waterOf(settings);
    const fountain = fountainOf(settings) !== 'none';
    const what = fountain ? 'fountain' : 'pool';
    const base = water ? what : `dry ${what}`;
    const condition = conditionOf(settings);
    return baseSpec({
      name: condition === 'ruined' ? `ruined ${base}` : base,
      width,
      height: shape === 'rectangle' ? numberSetting(STONE_POOLS, 'height', settings) : width,
      round: shape === 'round',
      color: water ? water.shallow : stoneOf(settings),
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const spec = STONE_POOLS.spec(settings);
    const w = spec.width * PX_PER_SQUARE;
    const h = spec.height * PX_PER_SQUARE;
    const size = Math.min(w, h);
    const rand = random(seed);
    const pool: Basin = {
      ctx,
      w,
      h,
      size,
      shape: shapeOf(settings),
      stone: stoneOf(settings),
      water: waterOf(settings),
      condition: conditionOf(settings),
      seed,
      rand,
      ink: Math.max(1.5, size * 0.012),
      margin: size * 0.05,
      rim: Math.min(
        PX_PER_SQUARE * (RIM_WIDTHS[text(settings, 'rimWidth')] ?? RIM_WIDTHS['medium']),
        size * 0.2,
      ),
      rimKind: rimOf(settings),
    };
    const outer = outline(pool, 0);
    const inner = outline(pool, pool.rim);

    // The bedding under the rim shows in the joints, and where a stone is missing; it casts the pool's soft shadow.
    withCastShadow(ctx, size * 0.035, () => {
      tracePolygon(ctx, outer);
      ctx.fillStyle =
        pool.condition === 'ruined'
          ? '#5a4a36'
          : shade(pool.stone, pool.rimKind === 'concrete' ? -0.3 : -0.55);
      ctx.fill();
    });

    basin(pool, inner);
    if (pool.water && flag(settings, 'coins')) {
      coins(pool, inner);
    }
    rimStones(pool);
    // The rim's stone mottled.
    ctx.save();
    ctx.beginPath();
    for (const ring of [outer, inner]) {
      ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    }
    ctx.clip('evenodd');
    mottle(ctx, 0, 0, w, h, seed + 11, { scale: size * 0.06, light: 55, dark: 70 });
    ctx.restore();
    tracePolygon(ctx, outer);
    ctx.strokeStyle = softInk(shade(pool.stone, -0.6), 0.5);
    ctx.lineWidth = pool.ink * 0.6;
    ctx.stroke();

    const fountain = fountainOf(settings);
    if (fountain !== 'none') {
      drawFountain(pool, inner, fountain, fountainFigureOf(settings, seed));
    }
    if (pool.condition === 'ruined') {
      rubble(pool, inner);
    }
  },
};

interface Basin {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  size: number;
  shape: string;
  stone: string;
  water: Water | null;
  condition: string;
  seed: number;
  rand: Random;
  ink: number;
  /** Room left round the pool for its shadow. */
  margin: number;
  /** How wide the rim is. */
  rim: number;
  /** Large dressed stones, small stones in courses, or concrete. */
  rimKind: string;
}

/** The pool's corners, or for a round one many points on its circle, {@code inset} in from the outside. */
function outline(pool: Basin, inset: number): Point[] {
  const cx = pool.w / 2;
  const cy = pool.h / 2;
  const rx = pool.w / 2 - pool.margin - inset;
  const ry = pool.h / 2 - pool.margin - inset;
  if (pool.shape === 'round') {
    return Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2 - Math.PI / 2;
      return { x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry };
    });
  }
  if (pool.shape === 'octagon') {
    const r = rx / Math.cos(Math.PI / 8);
    return Array.from({ length: 8 }, (_, i) => {
      const a = ((i + 0.5) / 8) * Math.PI * 2 - Math.PI / 2;
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    });
  }
  return [
    { x: cx - rx, y: cy - ry },
    { x: cx + rx, y: cy - ry },
    { x: cx + rx, y: cy + ry },
    { x: cx - rx, y: cy + ry },
  ];
}

/** The water, or the dry floor of the basin, with the rim's shadow along its upper left side. */
function basin(pool: Basin, inner: Point[]): void {
  const { ctx, w, h, size, rand, water, condition } = pool;
  // An old pool has lost water: what is left lies lower, below a wet stain on the basin's wall.
  const low = condition === 'ruined' && water !== null;
  tracePolygon(ctx, inner);
  ctx.fillStyle = shade(pool.stone, -0.35);
  ctx.fill();
  ctx.save();
  tracePolygon(ctx, inner);
  ctx.clip();
  if (water) {
    const surface = low ? offset(inner, -size * 0.06) : inner;
    if (low) {
      tracePolygon(ctx, offset(inner, -size * 0.03));
      ctx.strokeStyle = rgba(shade(water.deep, -0.3), 0.5);
      ctx.lineWidth = pool.ink * 1.5;
      ctx.stroke();
    }
    tracePolygon(ctx, surface);
    const depth = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
    depth.addColorStop(0, water.deep);
    depth.addColorStop(1, water.shallow);
    ctx.fillStyle = depth;
    ctx.fill();
    if (condition !== 'kept') {
      // Scum and leaves drifting.
      for (let i = 0, n = Math.round(((w * h) / (size * size)) * 8); i < n; i++) {
        const p = pointIn(surface, w, h, rand);
        if (p) {
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, size * 0.02, size * 0.01, rand() * Math.PI, 0, Math.PI * 2);
          ctx.fillStyle = rand() < 0.5 ? '#6b5a2a' : '#4f6a2a';
          ctx.fill();
        }
      }
    }
    // Ripples: short light arcs.
    ctx.strokeStyle = rgba(water.glint, 0.4);
    ctx.lineWidth = pool.ink * 0.5;
    for (let i = 0, n = Math.round(((w * h) / (size * size)) * 8); i < n; i++) {
      const p = pointIn(surface, w, h, rand);
      if (p) {
        const r = size * between(rand, 0.03, 0.07);
        const start = between(rand, Math.PI * 1.05, Math.PI * 1.4);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, start, start + between(rand, 0.6, 1.2));
        ctx.stroke();
      }
    }
  } else {
    flagstones(pool, inner);
  }
  // The rim's shadow, the light coming from the top left: soft, in two widths.
  for (const [width, alpha] of [
    [0.1, 0.2],
    [0.05, 0.28],
  ] as const) {
    tracePolygon(
      ctx,
      inner.map((p) => ({ x: p.x + size * 0.03, y: p.y + size * 0.035 })),
    );
    ctx.strokeStyle = rgba('#000000', alpha);
    ctx.lineWidth = size * width;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

/** A random point inside the polygon, or null after a few misses. */
function pointIn(polygon: Point[], w: number, h: number, rand: Random): Point | null {
  for (let attempt = 0; attempt < 30; attempt++) {
    const x = rand() * w;
    const y = rand() * h;
    if (inPolygon(polygon, { x, y })) {
      return { x, y };
    }
  }
  return null;
}

/** The floor of a dry basin: courses of flagstones, with leaves, a puddle and, in an old one, weeds. */
function flagstones(pool: Basin, inner: Point[]): void {
  const { ctx, w, h, size, rand, stone } = pool;
  const course = PX_PER_SQUARE * 0.35;
  for (let y = 0, row = 0; y < h; y += course, row++) {
    for (let x = row % 2 ? -course * 0.5 : 0; x < w;) {
      const length = course * between(rand, 0.8, 1.6);
      ctx.beginPath();
      ctx.rect(x, y, length, course);
      ctx.fillStyle = shade(stone, between(rand, -0.4, -0.2));
      ctx.fill();
      ctx.strokeStyle = softInk(shade(stone, -0.65), 0.55);
      ctx.lineWidth = pool.ink * 0.5;
      ctx.stroke();
      x += length;
    }
  }
  if (pool.condition === 'kept') {
    return;
  }
  for (let i = 0, n = Math.round(((w * h) / (size * size)) * 6); i < n; i++) {
    const p = pointIn(inner, w, h, rand);
    if (!p) {
      continue;
    }
    if (pool.condition === 'ruined' && rand() < 0.4) {
      // A tuft of weeds out of a joint.
      ctx.strokeStyle = rand() < 0.5 ? '#5f7d33' : '#7f8f45';
      ctx.lineWidth = pool.ink * 0.7;
      for (let k = 0; k < 5; k++) {
        const a = rand() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(a) * size * 0.04, p.y + Math.sin(a) * size * 0.04);
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, size * 0.022, size * 0.011, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fillStyle = rand() < 0.5 ? '#8a5a2a' : '#a8742f';
      ctx.fill();
    }
  }
  const puddle = pointIn(offset(inner, -size * 0.12), w, h, rand);
  if (puddle) {
    ctx.beginPath();
    ctx.ellipse(puddle.x, puddle.y, size * 0.1, size * 0.06, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(70, 110, 140, 0.55)';
    ctx.fill();
  }
}

/**
 * The rim: dressed stones, each a little different, the bedding showing between them; large ones across the whole
 * rim, about as long as the design makes them, or small ones in courses with their joints staggered. Concrete is cast
 * in one piece instead. An old rim has stones knocked askew, cracked or gone.
 */
function rimStones(pool: Basin): void {
  if (pool.rimKind === 'concrete') {
    concreteRim(pool);
    return;
  }
  const { ctx, rand, stone, condition } = pool;
  const small = pool.rimKind === 'small';
  const block = PX_PER_SQUARE * (small ? between(rand, 0.17, 0.26) : between(rand, 0.4, 0.75));
  const courses = small ? Math.max(2, Math.round(pool.rim / (PX_PER_SQUARE * 0.15))) : 1;
  // Where the joints fall along a run of {@code count} stones, from 0 to 1: staggered by half a stone in every other
  // course, and each a little off, so no two stones are quite the same length.
  const joints = (count: number, course: number): number[] => {
    const offset = course % 2 ? 0.5 : 0;
    const inner: number[] = [];
    for (let k = 1; k <= count; k++) {
      const t = (k - offset + between(rand, -0.22, 0.22)) / count;
      if (t > 0.02 && t < 0.98) {
        inner.push(t);
      }
    }
    return [0, ...inner.sort((a, b) => a - b), 1];
  };
  const blocks: Point[][] = [];
  if (pool.shape === 'round') {
    const cx = pool.w / 2;
    const r0 = pool.w / 2 - pool.margin;
    const start = rand() * Math.PI * 2;
    for (let c = 0; c < courses; c++) {
      const ro = r0 - (pool.rim * c) / courses;
      const ri = r0 - (pool.rim * (c + 1)) / courses;
      const count = Math.max(6, Math.round((2 * Math.PI * (ro + ri)) / 2 / block));
      const ts = joints(count, c);
      for (let k = 0; k < ts.length - 1; k++) {
        const a0 = start + ts[k] * Math.PI * 2;
        const a1 = start + ts[k + 1] * Math.PI * 2;
        const arc = (r: number, from: number, to: number) =>
          [0, 1, 2, 3].map((n) => {
            const a = from + ((to - from) * n) / 3;
            return { x: cx + Math.cos(a) * r, y: cx + Math.sin(a) * r };
          });
        blocks.push([...arc(ro, a0, a1), ...arc(ri, a1, a0)]);
      }
    }
  } else {
    const outer = outline(pool, 0);
    const inner = outline(pool, pool.rim);
    const lerp = (a: Point, b: Point, t: number) => ({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
    outer.forEach((o0, i) => {
      const j = (i + 1) % outer.length;
      // A point {@code t} along this side and {@code f} of the way in across the rim.
      const at = (t: number, f: number) =>
        lerp(lerp(o0, outer[j], t), lerp(inner[i], inner[j], t), f);
      for (let c = 0; c < courses; c++) {
        const f0 = c / courses;
        const f1 = (c + 1) / courses;
        const a = at(0, (f0 + f1) / 2);
        const b = at(1, (f0 + f1) / 2);
        const count = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / block));
        const ts = joints(count, c + i);
        for (let k = 0; k < ts.length - 1; k++) {
          blocks.push([at(ts[k], f0), at(ts[k + 1], f0), at(ts[k + 1], f1), at(ts[k], f1)]);
        }
      }
    });
  }
  const joint = pool.ink * 0.35;
  for (const corners of blocks) {
    if (condition === 'ruined' && rand() < 0.15) {
      continue; // fallen in, or carried off
    }
    const cx = corners.reduce((s, p) => s + p.x, 0) / corners.length;
    const cy = corners.reduce((s, p) => s + p.y, 0) / corners.length;
    // Shrunk towards its middle, so the bedding shows as a joint; an old stone sits askew.
    const askew = condition === 'ruined' ? between(rand, -0.08, 0.08) : 0;
    const shrunk = corners.map((p) => {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.max(0, d - joint) / d;
      const rx = dx * k;
      const ry = dy * k;
      return {
        x: cx + rx * Math.cos(askew) - ry * Math.sin(askew),
        y: cy + rx * Math.sin(askew) + ry * Math.cos(askew),
      };
    });
    tracePolygon(ctx, shrunk);
    const lit = ctx.createLinearGradient(
      cx - pool.rim,
      cy - pool.rim,
      cx + pool.rim,
      cy + pool.rim,
    );
    const tone = between(rand, -0.12, 0.1);
    lit.addColorStop(0, shade(stone, 0.18 + tone));
    lit.addColorStop(1, shade(stone, -0.12 + tone));
    ctx.fillStyle = lit;
    ctx.fill();
    ctx.strokeStyle = softInk(shade(stone, -0.6), 0.45);
    ctx.lineWidth = pool.ink * 0.35;
    ctx.stroke();
    if (condition !== 'kept' && rand() < 0.35) {
      const patch = small ? pool.rim / courses : pool.rim;
      ctx.beginPath();
      ctx.ellipse(
        cx,
        cy,
        patch * between(rand, 0.15, 0.3),
        patch * between(rand, 0.1, 0.2),
        rand() * Math.PI,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = rgba(rand() < 0.7 ? '#5f7a3a' : '#7f8f45', 0.55);
      ctx.fill();
    }
    if (condition !== 'kept' && rand() < 0.25) {
      cracks(ctx, cx, cy, pool.rim * 0.45, shade(stone, -0.7), rand, pool.ink, 1);
    }
  }
}

/**
 * A rim of concrete cast in one piece: smooth, lightly mottled, with hairline cracks when weathered; an old one has
 * spalled, chunks gone showing the coarse stones it was mixed with.
 */
function concreteRim(pool: Basin): void {
  const { ctx, w, h, size, rand, stone, condition, seed } = pool;
  const outer = outline(pool, 0);
  const inner = outline(pool, pool.rim);
  const ring = () => {
    ctx.beginPath();
    outer.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    inner.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
  };
  // A random point on the rim, {@code f} of the way in from its outer edge (random when not given).
  const onRim = (f = rand()): Point => {
    const i = Math.floor(rand() * outer.length);
    const j = (i + 1) % outer.length;
    const t = rand();
    const along = (a: Point[]) => ({
      x: a[i].x + (a[j].x - a[i].x) * t,
      y: a[i].y + (a[j].y - a[i].y) * t,
    });
    const o = along(outer);
    const n = along(inner);
    return { x: o.x + (n.x - o.x) * f, y: o.y + (n.y - o.y) * f };
  };
  ring();
  const lit = ctx.createLinearGradient(0, 0, w, h);
  lit.addColorStop(0, shade(stone, 0.18));
  lit.addColorStop(1, shade(stone, -0.12));
  ctx.fillStyle = lit;
  ctx.fill('evenodd');
  ctx.save();
  ring();
  ctx.clip('evenodd');
  // Mottling: specks lighter and darker, following the noise.
  for (let i = 0, n = Math.round(((w + h) / PX_PER_SQUARE) * 30); i < n; i++) {
    const { x, y } = onRim();
    ctx.beginPath();
    ctx.arc(x, y, size * between(rand, 0.003, 0.008), 0, Math.PI * 2);
    ctx.fillStyle = rgba(shade(stone, perlin(x, y, size * 0.3, seed) > 0 ? 0.3 : -0.35), 0.45);
    ctx.fill();
  }
  if (condition === 'ruined') {
    // Spalled patches: the surface gone, the aggregate showing.
    for (let i = 0, n = wholeBetween(rand, 3, 6); i < n; i++) {
      const { x: cx, y: cy } = onRim(0.5);
      const r = pool.rim * between(rand, 0.4, 0.8);
      tracePolygon(
        ctx,
        Array.from({ length: 7 }, (_, k) => {
          const a = (k / 7) * Math.PI * 2;
          const d = r * between(rand, 0.6, 1);
          return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * 0.8 };
        }),
      );
      ctx.fillStyle = shade(stone, -0.35);
      ctx.fill();
      for (let k = 0; k < 6; k++) {
        ctx.beginPath();
        ctx.arc(
          cx + between(rand, -0.6, 0.6) * r,
          cy + between(rand, -0.5, 0.5) * r,
          r * between(rand, 0.08, 0.16),
          0,
          Math.PI * 2,
        );
        ctx.fillStyle = shade('#8a8680', between(rand, -0.2, 0.2));
        ctx.fill();
      }
    }
  }
  if (condition !== 'kept') {
    for (let i = 0, n = condition === 'ruined' ? 6 : 3; i < n; i++) {
      // Hairline cracks across the rim, kept within it.
      const c = onRim(0.5);
      cracks(ctx, c.x, c.y, pool.rim * 0.5, shade(stone, -0.6), rand, pool.ink, 1);
    }
  }
  ctx.restore();
  ring();
  ctx.strokeStyle = softInk(shade(stone, -0.55), 0.5);
  ctx.lineWidth = pool.ink * 0.5;
  ctx.stroke();
}

/** The fountain in the middle: a spout on a pedestal, tiered bowls or a statue, with splashes where water falls. */
function drawFountain(pool: Basin, inner: Point[], fountain: string, figure: string): void {
  const { ctx, w, h, rand, stone, water, condition } = pool;
  const cx = w / 2;
  const cy = h / 2;
  // How far the basin reaches from its middle: to its nearest side, not its corners.
  const room = Math.min(
    ...inner.map((p, i) => {
      const q = inner[(i + 1) % inner.length];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const t = Math.max(
        0,
        Math.min(1, ((cx - p.x) * dx + (cy - p.y) * dy) / (dx * dx + dy * dy || 1)),
      );
      return Math.hypot(p.x + dx * t - cx, p.y + dy * t - cy);
    }),
  );
  const flowing = water !== null && condition !== 'ruined';
  const ring = (r: number, tone: number, filled: Water | null) => {
    // Each bowl casts its soft shadow on what lies under it.
    withCastShadow(ctx, r * 0.12, () => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      const lit = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.4, r * 0.1, cx, cy, r);
      lit.addColorStop(0, shade(stone, 0.25 + tone));
      lit.addColorStop(1, shade(stone, -0.2 + tone));
      ctx.fillStyle = lit;
      ctx.fill();
    });
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = softInk(shade(stone, -0.7), 0.5);
    ctx.lineWidth = pool.ink * 0.5;
    ctx.stroke();
    if (filled) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = filled.shallow;
      ctx.fill();
      ctx.strokeStyle = rgba(filled.glint, 0.5);
      ctx.lineWidth = pool.ink * 0.4;
      ctx.stroke();
    } else if (condition !== 'kept') {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = shade(stone, -0.35);
      ctx.fill();
    }
  };
  const splashes = (r: number) => {
    if (!flowing || !water) {
      return;
    }
    // Short broken arcs round where the water falls, as ripples spreading.
    ctx.strokeStyle = rgba(water.glint, 0.65);
    ctx.lineWidth = pool.ink * 0.45;
    for (const spread of [1.04, 1.12]) {
      for (let i = 0, n = wholeBetween(rand, 5, 8); i < n; i++) {
        const a = (i / n) * Math.PI * 2 + between(rand, -0.2, 0.2);
        ctx.beginPath();
        ctx.arc(cx, cy, r * spread, a, a + between(rand, 0.25, 0.5));
        ctx.stroke();
      }
    }
  };
  if (fountain === 'spout') {
    const r = room * 0.28;
    ring(r, 0, null);
    ring(r * 0.45, 0.1, flowing ? water : null);
    if (flowing && water) {
      // Jets arching out from the spout into the pool.
      ctx.strokeStyle = rgba(water.glint, 0.75);
      ctx.lineWidth = pool.ink * 0.6;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
        ctx.quadraticCurveTo(
          cx + Math.cos(a + 0.25) * r * 1.6,
          cy + Math.sin(a + 0.25) * r * 1.6,
          cx + Math.cos(a) * r * 2.2,
          cy + Math.sin(a) * r * 2.2,
        );
        ctx.stroke();
      }
    }
    splashes(r * 2.2);
  } else if (fountain === 'tiered') {
    const r = room * 0.4;
    splashes(r * 1.08);
    ring(r, 0, flowing ? water : null);
    if (condition === 'ruined') {
      // The upper bowl has broken off and lies in pieces in the lower one.
      for (let i = 0; i < 3; i++) {
        const a = rand() * Math.PI * 2;
        const d = r * between(rand, 0.3, 0.6);
        const s = r * between(rand, 0.12, 0.2);
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, a, a + Math.PI * 1.1);
        ctx.closePath();
        ctx.fillStyle = shade(stone, between(rand, -0.15, 0.1));
        ctx.fill();
        ctx.strokeStyle = softInk(shade(stone, -0.7), 0.5);
        ctx.stroke();
      }
      ring(r * 0.14, -0.1, null);
    } else {
      splashes(r * 0.62);
      ring(r * 0.55, 0.08, flowing ? water : null);
      ring(r * 0.16, 0.2, null);
    }
  } else {
    const r = room * 0.42;
    splashes(r * 1.05);
    ring(r, -0.05, null);
    drawStatue(ctx, {
      x: cx,
      y: cy,
      u: r * 1.6,
      figure,
      color: shade(stone, 0.1),
      weathered: '#5f7a3a',
      condition,
      seed: Math.floor(rand() * 2 ** 32),
      // Broken pieces lie in the basin.
      reach: r,
    });
  }
}

/** Stones from the rim lying about, tumbled into the basin. */
function rubble(pool: Basin, inner: Point[]): void {
  const { ctx, w, h, size, rand, stone, seed } = pool;
  for (let i = 0, n = Math.round(((w * h) / (size * size)) * 3) + 2; i < n; i++) {
    const p = pointIn(offset(inner, -size * 0.04), w, h, rand);
    if (!p || perlin(p.x, p.y, size * 0.5, seed + 3) < -0.3) {
      continue;
    }
    const r = pool.rim * between(rand, 0.25, 0.45);
    const turn = rand() * Math.PI;
    const piece = [0, 1, 2, 3].map((k) => {
      const a = turn + (k / 4) * Math.PI * 2 + between(rand, -0.2, 0.2);
      return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r * 0.7 };
    });
    const tone = between(rand, -0.15, 0.1);
    withCastShadow(ctx, r * 0.3, () => {
      tracePolygon(ctx, piece);
      ctx.fillStyle = shade(stone, tone);
      ctx.fill();
    });
    tracePolygon(ctx, piece);
    ctx.strokeStyle = softInk(shade(stone, -0.7), 0.5);
    ctx.lineWidth = pool.ink * 0.4;
    ctx.stroke();
  }
}

/** Coins tossed in for luck, glinting under the water. */
function coins(pool: Basin, inner: Point[]): void {
  const { ctx, w, h, size, rand } = pool;
  for (let i = 0, n = Math.round(((w * h) / (size * size)) * 10) + 4; i < n; i++) {
    const p = pointIn(offset(inner, -size * 0.05), w, h, rand);
    if (!p) {
      continue;
    }
    const r = size * between(rand, 0.012, 0.018);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * between(rand, 0.6, 1), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = rgba(rand() < 0.75 ? '#e2b84a' : '#c0c4c8', 0.75);
    ctx.fill();
    ctx.strokeStyle = rgba('#5a4a1a', 0.5);
    ctx.lineWidth = pool.ink * 0.3;
    ctx.stroke();
  }
}
