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

/**
 * Wooden tables seen from above: planks with grain and knots, and perhaps a cloth, plates with food and cutlery, mugs,
 * lights, and chairs round it.
 */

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

/** The lights on or over a table. */
export const LIGHTINGS: Record<string, { label: string }> = {
  none: { label: 'None' },
  candles: { label: 'Candles' },
  lanterns: { label: 'Lanterns' },
  chandelier: { label: 'A chandelier' },
};

const isRound = (settings: Settings) => text(settings, 'shape') === 'round';
const hasChairs = (settings: Settings) => flag(settings, 'chairs');

/** How deep a chair is, and how much room it takes beside the next, in squares. */
const CHAIR = 0.3;
const CHAIR_SPACING = 0.75;

/**
 * The random streams of a design's parts, each from the seed: one part's choices (lights, say) do not move the
 * others' (the plates).
 */
const CHAIR_STREAM = 0x5f3759df;
const DISH_STREAM = 0x2545f491;
const DRESSING_STREAM = 0x68e31da4;
const LIGHT_STREAM = 0x1b873593;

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
    { key: 'things', label: 'Plates, mugs and cutlery', type: 'checkbox' },
    {
      key: 'lighting',
      label: 'Lighting',
      type: 'select',
      options: Object.entries(LIGHTINGS).map(([value, l]) => ({ value, label: l.label })),
    },
    {
      key: 'chairs',
      label: 'Chairs round it',
      title: 'Outside the size: the top keeps its width and depth, the object grows to make room',
      type: 'checkbox',
    },
  ],
  defaults: {
    shape: 'rectangle',
    width: 2,
    height: 1,
    wood: 'oak',
    cloth: 'none',
    things: false,
    lighting: 'none',
    chairs: false,
  },

  spec(settings: Settings): ObjectSpec {
    const round = isRound(settings);
    const width = numberSetting(TABLES, 'width', settings);
    const depth = round ? width : numberSetting(TABLES, 'height', settings);
    const chairs = hasChairs(settings) ? 2 * CHAIR : 0;
    return baseSpec({
      name: round ? 'Round table' : 'Table',
      width: width + chairs,
      height: depth + chairs,
      round,
      color: (WOODS[text(settings, 'wood')] ?? WOODS['oak']).color,
    });
  },

  draw(ctx: CanvasRenderingContext2D, settings: Settings, seed: number): void {
    const layout = tableLayout(settings, seed);
    const { w, h, top, size, margin, ink } = layout;
    const rand = random(seed);
    const wood = TABLES.spec(settings).color;
    // Every chair first, so the top covers those pushed in under it.
    for (const seat of layout.seats) {
      drawChair(ctx, seat, wood, ink);
    }
    const outline = (dx = 0, dy = 0, inset = 0) => {
      ctx.beginPath();
      if (layout.round) {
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
      outline();
      ctx.fillStyle = wood;
      ctx.fill();
    });

    ctx.save();
    outline();
    ctx.clip();
    if (layout.round) {
      // A round top's planks run any way: the square they are drawn on is turned about the middle, still covering
      // the disc. The angle comes from a stream of its own, so the rest of the design stays as the seed makes it.
      ctx.translate(w / 2, h / 2);
      ctx.rotate(random(seed ^ 0x5bd1e995)() * Math.PI);
      ctx.translate(-w / 2, -h / 2);
    }
    ctx.translate(top.x, top.y);
    planks(ctx, top.w, top.h, size, wood, seed, rand, ink);
    mottle(ctx, 0, 0, top.w, top.h, seed + 5, { scale: size * 0.15, light: 30, dark: 40 });
    ctx.restore();

    // A bevel: light along the top left of the edge, the outline inked.
    outline(-ink * 0.5, -ink * 0.5, ink);
    ctx.strokeStyle = rgba(shade(wood, 0.5), 0.45);
    ctx.lineWidth = ink;
    ctx.stroke();
    outline();
    ctx.strokeStyle = softInk(shade(wood, -0.65), 0.5);
    ctx.lineWidth = ink * 0.7;
    ctx.stroke();

    const cloth = (CLOTHS[text(settings, 'cloth')] ?? CLOTHS['none']).color;
    if (cloth) {
      withCastShadow(
        ctx,
        size * 0.015,
        () => {
          outline(0, 0, size * 0.14);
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
      outline(0, 0, size * 0.14);
      ctx.strokeStyle = softInk(shade(cloth, -0.45), 0.5);
      ctx.lineWidth = ink * 0.5;
      ctx.stroke();
    }
    // The dishes, then the lights, whose glow falls over them; a chandelier hangs over everything.
    for (const thing of layout.things) {
      if (thing.kind === 'plate') {
        drawPlate(ctx, thing, ink);
      } else if (thing.kind === 'mug') {
        drawMug(ctx, thing, ink);
      }
    }
    for (const thing of layout.things) {
      if (thing.kind === 'candle') {
        drawCandle(ctx, thing.x, thing.y, thing.r, ink);
      } else if (thing.kind === 'lantern') {
        drawLantern(ctx, thing, ink);
      }
    }
    if (layout.chandelier) {
      drawChandelier(ctx, layout.chandelier, ink);
    }
  },
};

/** A chair: its middle and the way it faces (towards the table, a little askew), and whether it is pushed in. */
export interface Seat {
  x: number;
  y: number;
  /** In radians. */
  facing: number;
  /** Pushed in under the top, no one sitting on it: only its back shows past the edge. */
  pushed: boolean;
}

/** A knife, fork or spoon, at its middle, pointing from its handle to its head (in radians). */
export interface Cutlery {
  kind: 'knife' | 'fork' | 'spoon';
  x: number;
  y: number;
  angle: number;
}

/** Something to eat on a plate, at its middle, turned by {@code angle}; {@code size} is about its half length. */
export interface Food {
  kind: 'bread' | 'meat' | 'cheese' | 'apple' | 'greens';
  x: number;
  y: number;
  angle: number;
  size: number;
}

/**
 * What stands on a table, at its middle, {@code r} its radius; {@code room} is the radius it keeps free of the others
 * (a plate's includes the cutlery beside it, a mug's its handle).
 */
export type Thing = { x: number; y: number; r: number; room: number } & (
  | { kind: 'plate'; food: Food[]; cutlery: Cutlery[] }
  | {
      kind: 'mug';
      /** How full it is: 1 to the brim, 0 empty. */
      fill: number;
    }
  | { kind: 'candle' }
  | { kind: 'lantern'; angle: number }
);

/** A chandelier hanging over the table: its middle, its radius, how many candles it holds and how it is turned. */
export interface Chandelier {
  x: number;
  y: number;
  r: number;
  arms: number;
  angle: number;
}

/** Where everything of a table is, in pixels on its picture, worked out before any of it is drawn. */
export interface TableLayout {
  /** The picture's size: the top, and the chairs' band round it when it has chairs. */
  w: number;
  h: number;
  round: boolean;
  /** The square the top is drawn in: the width and depth set, within the chairs' band. */
  top: { x: number; y: number; w: number; h: number };
  /** The top's shorter side. */
  size: number;
  /** From the picture's edge to the top's edge. */
  margin: number;
  ink: number;
  seats: Seat[];
  /** The dishes and the candles or lanterns, the lights first. */
  things: Thing[];
  chandelier: Chandelier | null;
}

/** The table the settings and seed describe, laid out: the same settings and seed always give the same layout. */
export function tableLayout(settings: Settings, seed: number): TableLayout {
  const round = isRound(settings);
  const width = numberSetting(TABLES, 'width', settings);
  const depth = round ? width : numberSetting(TABLES, 'height', settings);
  const pad = hasChairs(settings) ? CHAIR * PX_PER_SQUARE : 0;
  const top = { x: pad, y: pad, w: width * PX_PER_SQUARE, h: depth * PX_PER_SQUARE };
  const w = top.w + 2 * pad;
  const h = top.h + 2 * pad;
  const size = Math.min(top.w, top.h);
  const margin = pad + size * 0.07;
  const ink = Math.max(1.5, size * 0.015);
  const dishes = flag(settings, 'things');
  const seats = pad > 0 ? chairSeats(w, h, margin, round, dishes, random(seed ^ CHAIR_STREAM)) : [];

  const things: Thing[] = [];
  const edge = margin + size * 0.05;
  /** A free spot for something keeping {@code room} round it, or null when none was found in so many tries. */
  const spot = (rand: Random, room: number, tries: number): { x: number; y: number } | null => {
    for (let i = 0; i < tries; i++) {
      const x = between(rand, edge, w - edge);
      const y = between(rand, edge, h - edge);
      const inside = round
        ? Math.hypot(x - w / 2, y - h / 2) + room < w / 2 - edge
        : x - room > edge && x + room < w - edge && y - room > edge && y + room < h - edge;
      if (inside && things.every((t) => Math.hypot(t.x - x, t.y - y) >= t.room + room + ink)) {
        return { x, y };
      }
    }
    return null;
  };

  const lighting = text(settings, 'lighting', 'none');
  const lights = random(seed ^ LIGHT_STREAM);
  let chandelier: Chandelier | null = null;
  if (lighting === 'chandelier') {
    chandelier = {
      x: w / 2 + between(lights, -0.08, 0.08) * top.w,
      y: h / 2 + between(lights, -0.08, 0.08) * top.h,
      r: Math.min(PX_PER_SQUARE * 0.6, Math.max(PX_PER_SQUARE * 0.2, size * 0.3)),
      arms: wholeBetween(lights, 5, 8),
      angle: lights() * Math.PI * 2,
    };
  } else if (lighting === 'candles' || lighting === 'lanterns') {
    const area = round ? Math.PI * (width / 2) ** 2 : width * depth;
    const count = lightCount(lighting, area, lights);
    for (let i = 0; i < count; i++) {
      const candle = lighting === 'candles';
      const r = PX_PER_SQUARE * (candle ? between(lights, 0.06, 0.08) : 0.1);
      const room = r * (candle ? 1.3 : 1.5);
      const at = spot(lights, room, 40);
      if (at) {
        things.push(
          candle
            ? { kind: 'candle', ...at, r, room }
            : { kind: 'lantern', ...at, r, room, angle: lights() * Math.PI * 2 },
        );
      }
    }
  }

  if (dishes) {
    const rand = random(seed ^ DISH_STREAM);
    const dressing = random(seed ^ DRESSING_STREAM);
    const count = Math.max(2, Math.round(((top.w * top.h) / PX_PER_SQUARE ** 2) * 2.5));
    // Plates first, about half the dishes, while there are tries left for them: they need the most room, and
    // mugs fill in between.
    const plates = Math.ceil(count / 2);
    for (let i = 0, placed = 0, platesPlaced = 0; i < count * 6 && placed < count; i++) {
      const plate = platesPlaced < plates && i < count * 3;
      const r = PX_PER_SQUARE * (plate ? 0.16 : 0.09);
      const room = r * (plate ? 1.4 : 1.3);
      const at = spot(rand, room, plate ? 4 : 1);
      if (!at) {
        continue;
      }
      placed++;
      platesPlaced += plate ? 1 : 0;
      if (plate) {
        const diner = dinerSide(at.x, at.y, w, h, margin, round);
        things.push({
          kind: 'plate',
          ...at,
          r,
          room,
          food: foodOn(at.x, at.y, r, dressing),
          cutlery: cutleryBy(at.x, at.y, r, diner, dressing),
        });
      } else {
        const fill = dressing() < 0.45 ? 1 : between(dressing, 0, 0.9);
        things.push({ kind: 'mug', ...at, r, room, fill });
      }
    }
  }
  return { w, h, round, top, size, margin, ink, seats, things, chandelier };
}

/**
 * How many candles or lanterns a table of {@code area} squares gets: candles from one to one a square, as many as the
 * design rolls; lanterns one for every two squares, at least one.
 */
export function lightCount(lighting: 'candles' | 'lanterns', area: number, rand: Random): number {
  return lighting === 'candles'
    ? wholeBetween(rand, 1, Math.max(1, Math.round(area)))
    : Math.max(1, Math.round(area / 2));
}

/** The way from a plate to the one eating from it, in radians: towards the nearest edge of the top. */
function dinerSide(
  x: number,
  y: number,
  w: number,
  h: number,
  margin: number,
  round: boolean,
): number {
  if (round) {
    return Math.atan2(y - h / 2, x - w / 2);
  }
  const edges: [number, number][] = [
    [x - margin, Math.PI],
    [w - margin - x, 0],
    [y - margin, -Math.PI / 2],
    [h - margin - y, Math.PI / 2],
  ];
  return edges.reduce((nearest, e) => (e[0] < nearest[0] ? e : nearest))[1];
}

/** One to three things to eat on a plate of radius {@code r}, round its middle and within its rim. */
function foodOn(x: number, y: number, r: number, rand: Random): Food[] {
  const kinds: Food['kind'][] = ['bread', 'meat', 'cheese', 'apple', 'greens'];
  const sizes: Record<Food['kind'], number> = {
    bread: 0.42,
    meat: 0.38,
    cheese: 0.32,
    apple: 0.22,
    greens: 0.3,
  };
  const count = wholeBetween(rand, 1, 3);
  const start = rand() * Math.PI * 2;
  const food: Food[] = [];
  for (let i = 0; i < count; i++) {
    const kind = kinds[Math.floor(rand() * kinds.length)];
    const a = start + (i / count) * Math.PI * 2;
    const out = count === 1 ? between(rand, 0, 0.1) : 0.3;
    food.push({
      kind,
      x: x + Math.cos(a) * out * r,
      y: y + Math.sin(a) * out * r,
      angle: rand() * Math.PI * 2,
      size: sizes[kind] * r,
    });
  }
  return food;
}

/**
 * The cutlery of a plate of radius {@code r} whose diner sits the way {@code diner} points: perhaps a fork on their
 * left, a knife on their right and a spoon across the far side, each now and then resting on the plate instead.
 */
function cutleryBy(x: number, y: number, r: number, diner: number, rand: Random): Cutlery[] {
  const away = diner + Math.PI;
  const left = away - Math.PI / 2;
  const at = (angle: number, out: number) => ({
    x: x + Math.cos(angle) * out * r,
    y: y + Math.sin(angle) * out * r,
  });
  // Resting on the plate: turned from the diner's way, its handle on the rim, a little to one side.
  const onPlate = (kind: Cutlery['kind']): Cutlery => {
    const angle = away + between(rand, 0.5, 1.2) * (rand() < 0.5 ? -1 : 1);
    const aside = between(rand, -0.3, 0.3) * r;
    return {
      kind,
      x: x + Math.cos(left) * aside + Math.cos(angle) * 0.25 * r,
      y: y + Math.sin(left) * aside + Math.sin(angle) * 0.25 * r,
      angle,
    };
  };
  const pieces: Cutlery[] = [];
  if (rand() < 0.6) {
    pieces.push(rand() < 0.3 ? onPlate('fork') : { kind: 'fork', ...at(left, 1.15), angle: away });
  }
  if (rand() < 0.6) {
    pieces.push(
      rand() < 0.3 ? onPlate('knife') : { kind: 'knife', ...at(left + Math.PI, 1.15), angle: away },
    );
  }
  if (rand() < 0.3) {
    pieces.push(
      rand() < 0.3 ? onPlate('spoon') : { kind: 'spoon', ...at(away, 1.15), angle: left + Math.PI },
    );
  }
  return pieces;
}

/**
 * Chairs in the band of {@code margin} round the top, facing it: round the rim of a round table, along the long sides
 * of a rectangular one and at its ends. Some are pushed in, no one using them: most of them when the table has no
 * dishes on it.
 */
export function chairSeats(
  w: number,
  h: number,
  margin: number,
  round: boolean,
  dishes: boolean,
  rand: Random,
): Seat[] {
  const depth = CHAIR * PX_PER_SQUARE;
  const spacing = CHAIR_SPACING * PX_PER_SQUARE;
  const places: { x: number; y: number; facing: number }[] = [];
  const band = margin - depth / 2;
  if (round) {
    const r = w / 2 - band;
    const count = Math.max(3, Math.floor((2 * Math.PI * (r - depth)) / spacing));
    const start = rand() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = start + (i / count) * Math.PI * 2;
      places.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r, facing: a + Math.PI });
    }
  } else {
    const side = (
      length: number,
      place: (t: number) => { x: number; y: number },
      facing: number,
    ) => {
      const count = Math.max(1, Math.floor(length / spacing));
      for (let i = 0; i < count; i++) {
        places.push({ ...place((i + 0.5) / count), facing });
      }
    };
    const across = w - 2 * margin;
    const down = h - 2 * margin;
    side(across, (t) => ({ x: margin + across * t, y: band }), Math.PI / 2);
    side(across, (t) => ({ x: margin + across * t, y: h - band }), -Math.PI / 2);
    side(down, (t) => ({ x: band, y: margin + down * t }), 0);
    side(down, (t) => ({ x: w - band, y: margin + down * t }), Math.PI);
  }
  const pushedChance = dishes ? 0.3 : 0.85;
  return places.map(({ x, y, facing }) => {
    const pushed = rand() < pushedChance;
    // Pushed in, the seat goes under the top; its back stays just outside the edge.
    const inward = pushed ? depth * 0.7 : 0;
    return {
      x: x + Math.cos(facing) * inward,
      y: y + Math.sin(facing) * inward,
      facing: facing + between(rand, -0.12, 0.12),
      pushed,
    };
  });
}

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

/** A chair from above: the seat, and the back on the side away from the table. */
function drawChair(ctx: CanvasRenderingContext2D, seat: Seat, wood: string, ink: number): void {
  const depth = CHAIR * PX_PER_SQUARE;
  const half = depth * 0.45;
  ctx.save();
  ctx.translate(seat.x, seat.y);
  ctx.rotate(seat.facing);
  // The chair's soft shadow; shadow offsets ignore the rotation, so it falls to the bottom right anyway.
  ctx.save();
  ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
  ctx.shadowBlur = depth * 0.12;
  ctx.shadowOffsetX = depth * 0.12;
  ctx.shadowOffsetY = depth * 0.16;
  ctx.beginPath();
  ctx.roundRect(-half, -half, half * 2, half * 2, half * 0.25);
  ctx.fillStyle = shade(wood, -0.2);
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

/** A plate with its food, the cutlery resting on it over the food, and the cutlery beside it. */
function drawPlate(
  ctx: CanvasRenderingContext2D,
  plate: Extract<Thing, { kind: 'plate' }>,
  ink: number,
): void {
  const { x, y, r } = plate;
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
  for (const food of plate.food) {
    drawFood(ctx, food, ink);
  }
  for (const piece of plate.cutlery) {
    drawCutlery(ctx, piece, r * 1.4, ink);
  }
}

/** A point given across and along from (x, y), turned by {@code angle}, on the picture. */
type Turned = (u: number, v: number) => [number, number];

/**
 * Maps points given relative to (x, y), turned by {@code angle}, onto the picture: turned things are drawn with
 * points of the picture, not on a turned canvas, so every point drawn is where it shows.
 */
function turned(x: number, y: number, angle: number): Turned {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return (u, v) => [x + u * cos - v * sin, y + u * sin + v * cos];
}

/** Adds the rectangle from (u0, v0) to (u1, v1), in turned coordinates, to the path. */
function turnedRect(
  ctx: CanvasRenderingContext2D,
  p: Turned,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): void {
  ctx.moveTo(...p(u0, v0));
  ctx.lineTo(...p(u1, v0));
  ctx.lineTo(...p(u1, v1));
  ctx.lineTo(...p(u0, v1));
  ctx.closePath();
}

/** Adds an ellipse at (u, v) in turned coordinates, itself turned by {@code tilt} more, to the path. */
function turnedEllipse(
  ctx: CanvasRenderingContext2D,
  p: Turned,
  angle: number,
  u: number,
  v: number,
  rx: number,
  ry: number,
  tilt = 0,
): void {
  const [ex, ey] = p(u, v);
  ctx.moveTo(ex + Math.cos(angle + tilt) * rx, ey + Math.sin(angle + tilt) * rx);
  ctx.ellipse(ex, ey, rx, ry, angle + tilt, 0, Math.PI * 2);
}

/** Something to eat, from above. */
function drawFood(ctx: CanvasRenderingContext2D, food: Food, ink: number): void {
  const s = food.size;
  const a = food.angle;
  const p = turned(food.x, food.y, a);
  const ellipse = (u: number, v: number, rx: number, ry: number, tilt = 0) =>
    turnedEllipse(ctx, p, a, u, v, rx, ry, tilt);
  const circle = (u: number, v: number, r: number) => {
    const [cx, cy] = p(u, v);
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  };
  ctx.save();
  ctx.lineWidth = ink * 0.3;
  const shadowed = (color: string, shape: () => void) => {
    withCastShadow(
      ctx,
      s * 0.15,
      () => {
        ctx.beginPath();
        shape();
        ctx.fillStyle = color;
        ctx.fill();
      },
      0.5,
    );
  };
  if (food.kind === 'bread') {
    shadowed('#c48a45', () => ellipse(0, 0, s, s * 0.62));
    ctx.strokeStyle = softInk('#6a4520', 0.6);
    ctx.stroke();
    ctx.beginPath();
    ellipse(-s * 0.2, -s * 0.15, s * 0.55, s * 0.3);
    ctx.fillStyle = 'rgba(240, 200, 140, 0.35)';
    ctx.fill();
    ctx.strokeStyle = softInk('#7a4f24', 0.7);
    for (const cut of [-0.4, 0, 0.4]) {
      ctx.beginPath();
      ctx.moveTo(...p(s * (cut - 0.1), -s * 0.35));
      ctx.quadraticCurveTo(...p(s * (cut + 0.1), 0), ...p(s * (cut - 0.1), s * 0.35));
      ctx.stroke();
    }
  } else if (food.kind === 'meat') {
    // A drumstick: the meat, and the bone sticking out of it.
    ctx.strokeStyle = '#efe6d2';
    ctx.lineWidth = s * 0.18;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(...p(s * 0.2, 0));
    ctx.lineTo(...p(s * 0.8, 0));
    ctx.stroke();
    ctx.beginPath();
    circle(s * 0.85, -s * 0.07, s * 0.1);
    circle(s * 0.85, s * 0.07, s * 0.1);
    ctx.fillStyle = '#efe6d2';
    ctx.fill();
    shadowed('#8a4a2a', () => ellipse(-s * 0.15, 0, s * 0.6, s * 0.45));
    ctx.lineWidth = ink * 0.3;
    ctx.strokeStyle = softInk('#4a2412', 0.6);
    ctx.stroke();
    ctx.beginPath();
    ellipse(-s * 0.3, -s * 0.15, s * 0.25, s * 0.12);
    ctx.fillStyle = 'rgba(200, 120, 70, 0.4)';
    ctx.fill();
  } else if (food.kind === 'cheese') {
    shadowed('#e8c24a', () => {
      ctx.moveTo(...p(-s * 0.5, -s * 0.45));
      ctx.lineTo(...p(s * 0.6, 0));
      ctx.lineTo(...p(-s * 0.5, s * 0.45));
      ctx.closePath();
    });
    ctx.strokeStyle = softInk('#8a6a1a', 0.6);
    ctx.stroke();
    // The rind along the back, and a hole or two.
    ctx.strokeStyle = '#c28a2a';
    ctx.lineWidth = s * 0.12;
    ctx.beginPath();
    ctx.moveTo(...p(-s * 0.44, -s * 0.4));
    ctx.lineTo(...p(-s * 0.44, s * 0.4));
    ctx.stroke();
    ctx.fillStyle = 'rgba(160, 120, 30, 0.55)';
    for (const [hu, hv, hr] of [
      [-0.1, -0.12, 0.09],
      [0.15, 0.08, 0.06],
    ]) {
      ctx.beginPath();
      circle(s * hu, s * hv, s * hr);
      ctx.fill();
    }
  } else if (food.kind === 'apple') {
    shadowed('#b8352a', () => circle(0, 0, s));
    ctx.strokeStyle = softInk('#5a1510', 0.6);
    ctx.stroke();
    ctx.beginPath();
    circle(-s * 0.35, -s * 0.35, s * 0.3);
    ctx.fillStyle = 'rgba(255, 200, 180, 0.4)';
    ctx.fill();
    ctx.beginPath();
    ellipse(s * 0.3, -s * 0.05, s * 0.32, s * 0.14, -0.6);
    ctx.fillStyle = '#5f8a3a';
    ctx.fill();
  } else {
    // Greens: a few leaves.
    for (const [lu, lv, tilt, color] of [
      [-0.3, -0.15, 0.4, '#5f8a3a'],
      [0.3, -0.1, -0.5, '#7aa648'],
      [0, 0.3, 1.4, '#4d7a30'],
    ] as const) {
      shadowed(color, () => ellipse(s * lu, s * lv, s * 0.45, s * 0.25, tilt));
    }
  }
  ctx.restore();
}

/** A knife, fork or spoon {@code length} long, from above. */
function drawCutlery(
  ctx: CanvasRenderingContext2D,
  piece: Cutlery,
  length: number,
  ink: number,
): void {
  const l = length / 2;
  const p = turned(piece.x, piece.y, piece.angle);
  const rect = (u0: number, v0: number, u1: number, v1: number) =>
    turnedRect(ctx, p, u0, v0, u1, v1);
  const shape = () => {
    ctx.beginPath();
    if (piece.kind === 'knife') {
      ctx.moveTo(...p(-l * 0.1, -l * 0.08));
      ctx.lineTo(...p(l * 0.75, -l * 0.1));
      ctx.quadraticCurveTo(...p(l, -l * 0.1), ...p(l, 0));
      ctx.lineTo(...p(-l * 0.1, l * 0.08));
      ctx.closePath();
    } else if (piece.kind === 'fork') {
      rect(-l, -l * 0.07, l * 0.25, l * 0.07);
      rect(l * 0.2, -l * 0.16, l * 0.48, l * 0.16);
      for (let t = 0; t < 4; t++) {
        const v = -l * 0.15 + t * l * 0.09;
        rect(l * 0.44, v, l, v + l * 0.05);
      }
    } else {
      rect(-l, -l * 0.07, l * 0.2, l * 0.07);
      turnedEllipse(ctx, p, piece.angle, l * 0.6, 0, l * 0.38, l * 0.24);
    }
  };
  withCastShadow(
    ctx,
    length * 0.05,
    () => {
      shape();
      ctx.fillStyle = '#cfd3d6';
      ctx.fill();
    },
    0.5,
  );
  ctx.strokeStyle = softInk('#4a4f55', 0.7);
  ctx.lineWidth = ink * 0.25;
  ctx.stroke();
  if (piece.kind === 'knife') {
    // A wooden handle.
    ctx.beginPath();
    rect(-l, -l * 0.09, -l * 0.1, l * 0.09);
    ctx.fillStyle = '#5b3f28';
    ctx.fill();
    ctx.stroke();
  }
}

const CLAY = '#7a5a3a';
const DRINK = '#c99a3a';

/**
 * What is seen inside a mug {@code fill} full (1 to the brim): the drink, darker the deeper down it is, or the mug's
 * own dark bottom when it is empty.
 */
export function mugInside(fill: number): string {
  return fill < 0.05 ? shade(CLAY, -0.55) : shade(DRINK, -0.75 * (1 - fill));
}

/** A mug and its handle; the less there is in it, the darker the drink deep inside. */
function drawMug(
  ctx: CanvasRenderingContext2D,
  mug: Extract<Thing, { kind: 'mug' }>,
  ink: number,
): void {
  const { x, y, r, fill } = mug;
  const clay = CLAY;
  withCastShadow(ctx, r * 0.3, () => {
    ctx.fillStyle = clay;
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
  ctx.fillStyle = mugInside(fill);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
  ctx.fill();
  if (fill < 1) {
    // The rim's shadow inside, deeper the emptier it is.
    ctx.strokeStyle = `rgba(20, 12, 6, ${(0.45 * (1 - fill)).toFixed(3)})`;
    ctx.lineWidth = r * 0.12;
    ctx.stroke();
  }
}

/** A light's warm glow round (x, y), {@code reach} pixels out. */
function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  reach: number,
  strength: number,
): void {
  const lit = ctx.createRadialGradient(x, y, 0, x, y, reach);
  lit.addColorStop(0, `rgba(255, 220, 120, ${strength})`);
  lit.addColorStop(1, 'rgba(255, 220, 120, 0)');
  ctx.fillStyle = lit;
  ctx.beginPath();
  ctx.arc(x, y, reach, 0, Math.PI * 2);
  ctx.fill();
}

/** A candle from above: its glow, the wax and the flame. */
function drawCandle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  ink: number,
): void {
  glow(ctx, x, y, r * 3, 0.55);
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

/** A lantern from above: the iron frame, the lit glass between it and the roof, and the ring to carry it by. */
function drawLantern(
  ctx: CanvasRenderingContext2D,
  lantern: Extract<Thing, { kind: 'lantern' }>,
  ink: number,
): void {
  const { x, y, r } = lantern;
  const p = turned(x, y, lantern.angle);
  const square = (half: number) => turnedRect(ctx, p, -half, -half, half, half);
  glow(ctx, x, y, r * 5, 0.5);
  withCastShadow(ctx, r * 0.4, () => {
    ctx.beginPath();
    square(r);
    ctx.fillStyle = '#2f2b27';
    ctx.fill();
  });
  const lit = ctx.createRadialGradient(x, y, 0, x, y, r);
  lit.addColorStop(0, '#fff1b8');
  lit.addColorStop(1, '#e0a040');
  ctx.beginPath();
  square(r * 0.8);
  ctx.fillStyle = lit;
  ctx.fill();
  // The roof, a low pyramid with its ridges, and the ring on top.
  ctx.beginPath();
  square(r * 0.58);
  ctx.fillStyle = '#3d3833';
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 150, 135, 0.6)';
  ctx.lineWidth = ink * 0.3;
  ctx.beginPath();
  ctx.moveTo(...p(-r * 0.58, -r * 0.58));
  ctx.lineTo(...p(r * 0.58, r * 0.58));
  ctx.moveTo(...p(r * 0.58, -r * 0.58));
  ctx.lineTo(...p(-r * 0.58, r * 0.58));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.22, 0, Math.PI * 2);
  ctx.strokeStyle = '#1f1c19';
  ctx.lineWidth = Math.max(1, ink * 0.6);
  ctx.stroke();
}

/** A chandelier hanging high over the table, so its shadow falls far: a brass ring of candles on arms from a hub. */
function drawChandelier(ctx: CanvasRenderingContext2D, c: Chandelier, ink: number): void {
  const { x, y, r } = c;
  const brass = '#b48a3c';
  const ring = r * 0.85;
  glow(ctx, x, y, r * 2.6, 0.45);
  const candles = Array.from({ length: c.arms }, (_, i) => {
    const a = c.angle + (i / c.arms) * Math.PI * 2;
    return { x: x + Math.cos(a) * ring, y: y + Math.sin(a) * ring };
  });
  withCastShadow(
    ctx,
    r * 0.6,
    () => {
      ctx.strokeStyle = brass;
      ctx.lineWidth = Math.max(2, r * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, ring, 0, Math.PI * 2);
      for (const candle of candles) {
        ctx.moveTo(x, y);
        ctx.lineTo(candle.x, candle.y);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = brass;
      ctx.fill();
    },
    0.45,
  );
  ctx.strokeStyle = softInk('#4a3410', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  for (const candle of candles) {
    glow(ctx, candle.x, candle.y, r * 0.35, 0.5);
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = shade(brass, -0.15);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.07, 0, Math.PI * 2);
    ctx.fillStyle = '#f3ead2';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcf4a';
    ctx.fill();
  }
}
