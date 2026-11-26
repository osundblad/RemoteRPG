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
import { Carpet, CarpetPattern, CLOTH, drawCarpet } from './carpets';
import { Chair, drawChair as drawWoodenChair } from './chairs';
import { wornPlain } from './worn-wood';

/**
 * Wooden tables seen from above: planks with grain and knots, and perhaps a cloth, plates with food and cutlery, mugs,
 * lights, and chairs round it. One of the kinds on the Furniture tab (furniture.ts), which offers these settings.
 */

export const WOODS: Record<string, { label: string; color: string }> = {
  oak: { label: 'Oak', color: '#a8743f' },
  walnut: { label: 'Walnut', color: '#6b4426' },
  pine: { label: 'Pine', color: '#d2a66a' },
  weathered: { label: 'Weathered', color: '#8d8577' },
};

/** The colors a cloth may be, white first: no white cloth on a table more than a little messy. */
export const CLOTH_COLORS = ['#ece8dc', '#9b2a2a', '#2f6b3a', '#2d4f8c', '#b08a3a', '#5b3a6b'];

/**
 * The cloth of a table {@code mess} messy, {@code pick} (from 0 to 1) choosing its color: any up to 0.3, past that any
 * but white; darker the messier.
 */
export function clothColor(mess: number, pick: number): string {
  const colors = mess > 0.3 ? CLOTH_COLORS.slice(1) : CLOTH_COLORS;
  return shade(colors[Math.floor(pick * colors.length)], -0.5 * mess);
}

/**
 * The chance that a table's cloth has a pattern (a border, a band inside the edge, or both): half on a neat table
 * ({@code mess} 0), falling off exponentially to one in fifty on a messy one (1).
 */
export function clothPatternChance(mess: number): number {
  return 0.5 * 0.04 ** mess;
}

/**
 * A table's cloth, drawn as a carpet without a fringe: the table's shape (its corners rounded as the top's are), a
 * little smaller than its top by a margin
 * that differs from design to design, its edges as worn as the table is messy, now and then with a pattern (see
 * {@link clothPatternChance}) in a color of the carpets' cloths.
 */
export function tableCloth(
  color: string,
  mess: number,
  round: boolean,
  topWidth: number,
  topHeight: number,
  corner: number,
  seed: number,
): { carpet: Carpet; x: number; y: number } {
  const rand = random(seed ^ CLOTH_STREAM);
  const size = Math.min(topWidth, topHeight);
  const insetX = size * between(rand, 0.08, 0.2);
  const insetY = round ? insetX : size * between(rand, 0.08, 0.2);
  const patterned = rand() < clothPatternChance(mess);
  const patterns: CarpetPattern[] = ['border', 'band', 'both'];
  const pattern = patterned ? patterns[Math.floor(rand() * patterns.length)] : 'plain';
  const colors = Object.values(CLOTH)
    .map((c) => c.color)
    .filter((c) => c !== color);
  return {
    x: insetX,
    y: insetY,
    carpet: {
      round,
      width: topWidth - 2 * insetX,
      height: topHeight - 2 * insetY,
      main: color,
      pattern,
      patternColor: colors[Math.floor(rand() * colors.length)],
      borderWidth: between(rand, 0.04, 0.12),
      bandInset: between(rand, 0.08, 0.18),
      bandWidth: between(rand, 0.02, 0.05),
      fringe: false,
      fringeColor: color,
      unevenness: 0.15 + 0.5 * mess,
      ragged: mess,
      // A tablecloth is always smooth: fine cloth, no grain.
      grain: 0,
      // Rounded as the top's corners are, less by as much as it is smaller.
      corner: Math.max(0, corner - Math.min(insetX, insetY)),
      seed: (seed ^ CLOTH_STREAM) >>> 0,
    },
  };
}

/** Whether the table has a cloth: ticked, or (as tables were once saved) a cloth color named. */
const hasCloth = (settings: Settings) => {
  const cloth = settings['cloth'];
  return cloth === true || (typeof cloth === 'string' && cloth !== 'none');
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
const BENCH_STREAM = 0x3c6ef372;
const TOP_STREAM = 0x7f4a7c15;
const DISH_STREAM = 0x2545f491;
const DRESSING_STREAM = 0x68e31da4;
const LIGHT_STREAM = 0x1b873593;
const CLOTH_STREAM = 0x2c1b3c6d;
/** The look of the chairs (their backs and bend), apart from where they stand ({@link CHAIR_STREAM}). */
const CHAIR_LOOK_STREAM = 0x165667b1;
const STAIN_STREAM = 0x61c88647;
const ROUND_PLANKS_STREAM = 0x5bd1e995;
const PLANK_WIDTH_STREAM = 0x27d4eb2f;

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
      title: 'Its color comes with the design: darker the messier the table',
      type: 'checkbox',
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
    {
      key: 'messiness',
      label: 'Messiness',
      title: 'From neat, everything in order, to messy, everything anywhere',
      type: 'slider',
      min: 0,
      max: 1,
      bottom: 'Neat',
      top: 'Messy',
    },
  ],
  defaults: {
    shape: 'rectangle',
    width: 2,
    height: 1,
    wood: 'oak',
    cloth: false,
    things: false,
    lighting: 'none',
    chairs: false,
    messiness: 0.5,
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
    const bare = TABLES.spec(settings).color;
    const grime = tableGrime(numberSetting(TABLES, 'messiness', settings));
    const wood = wornPlain(bare, grime);
    // Every chair and bench first, so the top covers those pushed in under it.
    const chair = tableChair(bare, numberSetting(TABLES, 'messiness', settings), seed);
    for (const seat of layout.seats) {
      drawChair(ctx, seat, chair, wood);
    }
    for (const bench of layout.benches) {
      drawBench(ctx, bench, wood, ink);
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
          Math.max(0, layout.corner - inset),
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
      ctx.rotate(random(seed ^ ROUND_PLANKS_STREAM)() * Math.PI);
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

    if (layout.tableCloth) {
      const { carpet, x, y } = layout.tableCloth;
      drawCarpet(ctx, carpet, x, y);
    }
    // Stains on the top or its cloth, under the dishes: multiplied in, so always darker than what they are on.
    if (layout.stains.length) {
      ctx.save();
      outline();
      ctx.clip();
      ctx.globalCompositeOperation = 'multiply';
      for (const stain of layout.stains) {
        drawStain(ctx, stain);
      }
      ctx.restore();
    }
    // The dishes, then the lights, whose glow falls over them; a chandelier hangs over everything.
    for (const thing of layout.things) {
      if (thing.kind === 'plate') {
        drawPlate(ctx, thing, ink);
      } else if (thing.kind === 'bowl') {
        drawBowl(ctx, thing, ink);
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

/** How a chair is: standing ready, pushed in under the top, knocked over, or broken to pieces. */
export type ChairState = 'standing' | 'pushed' | 'fallen' | 'broken';

/** A chair: its middle, the way it faces (towards the table, more askew the messier it is), and how it is. */
export interface Seat {
  x: number;
  y: number;
  /** In radians. A fallen or broken chair lies across this way, along the table's edge. */
  facing: number;
  state: ChairState;
  /** Where the pieces of a broken chair lie. */
  seed: number;
}

/** A place at the table, facing the top: where a chair stands, and in front of it, on the top, a place setting. */
export interface Place {
  x: number;
  y: number;
  /** Towards the table, in radians. */
  facing: number;
  /** Which side of a rectangular table it is at (0 to 3); a round table's places are all at side 0. */
  side: number;
}

/** A bench in place of two or three chairs side by side: its middle, the way it faces, and its length in pixels. */
export interface Bench {
  x: number;
  y: number;
  facing: number;
  length: number;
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
  | { kind: 'plate'; color: string; food: Food[]; cutlery: Cutlery[] }
  | {
      kind: 'bowl';
      color: string;
      /** The color of what is in it, or null when it is empty. */
      contents: string | null;
      cutlery: Cutlery[];
    }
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
  /** From neat (0) to messy (1). */
  mess: number;
  /** The rounding of a rectangular top's corners, in pixels; 0 for square corners. */
  corner: number;
  /** The cloth's color, or null for no cloth. */
  cloth: string | null;
  /** The cloth as drawn, a carpet without a fringe, and where its picture's top left lies; null for no cloth. */
  tableCloth: { carpet: Carpet; x: number; y: number } | null;
  places: Place[];
  seats: Seat[];
  benches: Bench[];
  /** The candles or lanterns, then the dishes. */
  things: Thing[];
  chandelier: Chandelier | null;
  /** Stains on the top (on its cloth, if it has one), darker than whatever they are on. */
  stains: Stain[];
}

/** A stain on a table: a soft blot round (x, y), r across, squashed and turned, of something spilt. */
export interface Stain {
  x: number;
  y: number;
  r: number;
  /** How much shorter it is one way than the other (1: round), and which way that is, in radians. */
  squash: number;
  turn: number;
  /** What was spilt, as its color: multiplied into what it is on, so always darker. */
  color: string;
}

/** What may be spilt on a table: wine, grease, ale and soup, as stains. */
export const STAIN_COLORS = ['#7a3040', '#8a6a48', '#a8823a', '#7a6a3a'];

/** The most stains a table has, the messiest. */
const MOST_STAINS = 6;

/**
 * The chance that a table this messy is stained: none up to 0.4, a small risk just past it, growing to four in five at
 * the messiest.
 */
export function stainChance(mess: number): number {
  return mess <= 0.4 ? 0 : 0.8 * ((mess - 0.4) / 0.6) ** 1.5;
}

/**
 * A table's stains, if it is stained: from one to more the messier (up to six), anywhere on the top, each its own size,
 * shape and spill. Every table draws the same numbers whatever the messiness (from a stream of its own, so the rest of
 * the design is as the seed makes it), so the slider adds stains where they would be, rather than moving them.
 */
export function tableStains(
  mess: number,
  round: boolean,
  top: { x: number; y: number; w: number; h: number },
  seed: number,
): Stain[] {
  const rand = random(seed ^ STAIN_STREAM);
  const stained = rand() < stainChance(mess);
  const count = 1 + Math.floor(rand() * (1 + (MOST_STAINS - 1) * Math.max(0, (mess - 0.4) / 0.6)));
  const size = Math.min(top.w, top.h);
  const all: Stain[] = Array.from({ length: MOST_STAINS }, () => {
    const r = size * between(rand, 0.04, 0.1);
    let x: number;
    let y: number;
    if (round) {
      // Within the disc, clear of its edge.
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * (top.w / 2 - r);
      x = top.x + top.w / 2 + Math.cos(a) * d;
      y = top.y + top.h / 2 + Math.sin(a) * d;
    } else {
      x = top.x + r + rand() * (top.w - 2 * r);
      y = top.y + r + rand() * (top.h - 2 * r);
    }
    return {
      x,
      y,
      r,
      squash: between(rand, 0.55, 1),
      turn: rand() * Math.PI,
      color: STAIN_COLORS[Math.floor(rand() * STAIN_COLORS.length)],
    };
  });
  return stained ? all.slice(0, Math.min(MOST_STAINS, count)) : [];
}

/** What can be in a bowl: stew, porridge, a red soup and a green one. */
export const BOWL_FILLINGS = ['#7a4a26', '#d8c08a', '#a8452a', '#8a9a3a'];

/** The plates' and bowls' colors: a neat table has the first only, a messy one all of them. */
const PLATE_COLORS = ['#ece9df', '#d6dfe8', '#e8dcc0', '#d5e0cc', '#e6cfc2'];

/**
 * The color of a plate or bowl on a table {@code mess} messy, {@code pick} (from 0 to 1) choosing among those in use:
 * one up to 0.4, then more up to all five at 1; lighter the neater the table, much darker the messier.
 */
export function plateColor(mess: number, pick: number): string {
  const kinds = mess <= 0.4 ? 1 : 1 + Math.round(((mess - 0.4) / 0.6) * (PLATE_COLORS.length - 1));
  const color = PLATE_COLORS[Math.min(kinds - 1, Math.floor(pick * kinds))];
  return shade(color, 0.15 - 0.7 * mess);
}

/** The radii of a plate, a bowl and a mug, in pixels. */
const PLATE = PX_PER_SQUARE * 0.16;
const BOWL = PX_PER_SQUARE * 0.12;
const MUG = PX_PER_SQUARE * 0.09;

/**
 * The table the settings and seed describe, laid out: the same settings and seed always give the same layout. Neat,
 * everything is in order: a place setting at every place, lights in rows along the middle. The messier, the more of
 * it is moved, turned, or put anywhere at all.
 */
export function tableLayout(settings: Settings, seed: number): TableLayout {
  const round = isRound(settings);
  const width = numberSetting(TABLES, 'width', settings);
  const depth = round ? width : numberSetting(TABLES, 'height', settings);
  const mess = numberSetting(TABLES, 'messiness', settings);
  const pad = hasChairs(settings) ? CHAIR * PX_PER_SQUARE : 0;
  const top = { x: pad, y: pad, w: width * PX_PER_SQUARE, h: depth * PX_PER_SQUARE };
  const w = top.w + 2 * pad;
  const h = top.h + 2 * pad;
  const size = Math.min(top.w, top.h);
  const margin = pad + size * 0.07;
  const ink = Math.max(1.5, size * 0.015);
  const dishes = flag(settings, 'things');
  const places = tablePlaces(w, h, margin, round);
  const benched = pad > 0 && !round ? benchRuns(places, mess, random(seed ^ BENCH_STREAM)) : [];
  const seats = (
    pad > 0 ? chairSeats(places, dishes, mess, random(seed ^ CHAIR_STREAM)) : []
  ).filter((_, i) => !benched.some((run) => run.includes(i)));
  const benches = benched.map((run) =>
    benchOver(
      run.map((i) => places[i]),
      mess,
      random(seed ^ BENCH_STREAM ^ run[0]),
    ),
  );
  // Neat, the corners may be rounded, less often and less the messier; from 0.2 on they are square.
  const tops = random(seed ^ TOP_STREAM);
  const neatness = Math.max(0, 1 - mess / 0.2);
  const corner = tops() < neatness ? between(tops, 0.3, 1) * neatness * size * 0.12 : 0;
  const cloth = hasCloth(settings) ? clothColor(mess, tops()) : null;

  const things: Thing[] = [];
  const edge = margin + size * 0.05;
  const within = (x: number, y: number, r: number, from: number) =>
    round
      ? Math.hypot(x - w / 2, y - h / 2) + r <= w / 2 - from
      : x - r >= from && x + r <= w - from && y - r >= from && y + r <= h - from;
  const clear = (x: number, y: number, r: number, keep: (t: Thing) => number) =>
    things.every((t) => Math.hypot(t.x - x, t.y - y) >= keep(t) + r + ink);
  /**
   * Whether something of radius {@code r}, put in order, fits at (x, y): on the top and clear of what is there. Things
   * in order know where their neighbours' cutlery lies, so they keep clear of the things themselves only.
   */
  const fits = (x: number, y: number, r: number) =>
    within(x, y, r, margin + 1) && clear(x, y, r, (t) => t.r);
  /** A free spot anywhere for something keeping {@code room} round it, or null when none was found in so many tries. */
  const spot = (rand: Random, room: number, tries: number): { x: number; y: number } | null => {
    for (let i = 0; i < tries; i++) {
      const x = between(rand, edge, w - edge);
      const y = between(rand, edge, h - edge);
      if (within(x, y, room, edge) && clear(x, y, room, (t) => t.room)) {
        return { x, y };
      }
    }
    return null;
  };

  const lighting = text(settings, 'lighting', 'none');
  const lights = random(seed ^ LIGHT_STREAM);
  let chandelier: Chandelier | null = null;
  if (lighting === 'chandelier') {
    const dx = between(lights, -1, 1);
    const dy = between(lights, -1, 1);
    chandelier = {
      x: w / 2 + dx * 0.12 * mess * top.w,
      y: h / 2 + dy * 0.12 * mess * top.h,
      r: Math.min(PX_PER_SQUARE * 0.6, Math.max(PX_PER_SQUARE * 0.2, size * 0.3)),
      arms: wholeBetween(lights, 5, 8),
      angle: lights() * Math.PI * 2 * mess,
    };
  } else if (lighting === 'candles' || lighting === 'lanterns') {
    const area = round ? Math.PI * (width / 2) ** 2 : width * depth;
    const candle = lighting === 'candles';
    const loose: (() => void)[] = [];
    for (const at of lightPlaces(lightCount(lighting, area, lights), w, h, top, round)) {
      const r = PX_PER_SQUARE * (candle ? 0.07 + between(lights, -0.01, 0.01) * mess : 0.085);
      const room = r * (candle ? 1.3 : 1.5);
      const scattered = lights() < mess;
      const x = at.x + between(lights, -1, 1) * mess * 0.3 * PX_PER_SQUARE;
      const y = at.y + between(lights, -1, 1) * mess * 0.3 * PX_PER_SQUARE;
      const angle = lights() * Math.PI * 2 * mess;
      const light = (x: number, y: number): Thing =>
        candle ? { kind: 'candle', x, y, r, room } : { kind: 'lantern', x, y, r, room, angle };
      if (!scattered && fits(x, y, r)) {
        things.push(light(x, y));
      } else if (mess > 0) {
        loose.push(() => {
          const free = spot(lights, room, 40);
          if (free) {
            things.push(light(free.x, free.y));
          }
        });
      }
    }
    loose.forEach((place) => place());
  }

  if (dishes) {
    const rand = random(seed ^ DISH_STREAM);
    const dressing = random(seed ^ DRESSING_STREAM);
    // The neat table's meal: the same on every plate, or nothing on any; a spoon by every plate or by none.
    const menu = dressing() < 0.7 ? foodOn(0, 0, PLATE, dressing) : [];
    const spoons = dressing() < 0.4;
    const filling = BOWL_FILLINGS[Math.floor(dressing() * BOWL_FILLINGS.length)];
    type Dish = 'plate' | 'bowl' | 'mug';
    const radius = (dish: Dish) => (dish === 'plate' ? PLATE : dish === 'bowl' ? BOWL : MUG);
    const roomOf = (dish: Dish) => radius(dish) * (dish === 'mug' ? 1.3 : 1.45);
    /** The dish at (x, y), its diner the way {@code diner} points; set in order, it is dressed like the others. */
    const dressed = (dish: Dish, x: number, y: number, diner: number, neat: boolean): Thing => {
      const r = radius(dish);
      const room = roomOf(dish);
      const own = !neat || dressing() < mess;
      if (dish === 'mug') {
        const fill = own ? mugFill(dressing()) : 1;
        return { kind: 'mug', x, y, r, room, fill };
      }
      const color = plateColor(mess, dressing());
      if (dish === 'bowl') {
        const contents = !own
          ? filling
          : dressing() < 0.8
            ? BOWL_FILLINGS[Math.floor(dressing() * BOWL_FILLINGS.length)]
            : null;
        const cutlery = own
          ? spoonIn(x, y, r, dressing)
          : laidCutlery(x, y, r, diner, ['spoon'], mess, dressing);
        return { kind: 'bowl', x, y, r, room, color, contents, cutlery };
      }
      const food = own
        ? dressing() < 0.75
          ? foodOn(x, y, r, dressing)
          : []
        : served(menu, x, y, diner);
      const cutlery = own
        ? cutleryBy(x, y, r, diner, dressing)
        : laidCutlery(
            x,
            y,
            r,
            diner,
            spoons ? ['fork', 'knife', 'spoon'] : ['fork', 'knife'],
            mess,
            dressing,
          );
      return { kind: 'plate', x, y, r, room, color, food, cutlery };
    };

    const loose: Dish[] = [];
    for (const place of places) {
      const f = place.facing;
      const right = f + Math.PI / 2;
      // The top's edge in front of the place; the plate (or bowl) just inside it (clear of the edge by a little
      // more than {@code fits} asks, against rounding), the mug to the diner's right.
      const ex = place.x + Math.cos(f) * CHAIR * PX_PER_SQUARE * 0.5;
      const ey = place.y + Math.sin(f) * CHAIR * PX_PER_SQUARE * 0.5;
      const px = ex + Math.cos(f) * (PLATE + 2);
      const py = ey + Math.sin(f) * (PLATE + 2);
      const bowl = dressing() < Math.max(0, mess - 0.2) * 0.5;
      const setting: [Dish, number, number][] = [
        [bowl ? 'bowl' : 'plate', px, py],
        [
          'mug',
          px + Math.cos(f) * 0.3 * PLATE + Math.cos(right) * 2.25 * PLATE,
          py + Math.sin(f) * 0.3 * PLATE + Math.sin(right) * 2.25 * PLATE,
        ],
      ];
      for (const [dish, x0, y0] of setting) {
        const scattered = rand() < mess;
        const x = x0 + between(rand, -1, 1) * mess * 0.6 * PLATE;
        const y = y0 + between(rand, -1, 1) * mess * 0.6 * PLATE;
        if (!scattered && fits(x, y, radius(dish))) {
          things.push(dressed(dish, x, y, f + Math.PI, true));
        } else if (mess > 0) {
          loose.push(dish);
        }
      }
    }
    // A messy table has more on it than was laid.
    for (let i = 0, extra = Math.round(mess * places.length * 0.5); i < extra; i++) {
      loose.push(rand() < 0.6 ? 'mug' : 'plate');
    }
    for (const dish of loose) {
      const at = spot(rand, roomOf(dish), 6);
      if (at) {
        const diner = dinerSide(at.x, at.y, w, h, margin, round);
        things.push(dressed(dish, at.x, at.y, diner, false));
      }
    }
  }
  return {
    w,
    h,
    round,
    top,
    size,
    margin,
    ink,
    mess,
    corner,
    cloth,
    tableCloth: cloth
      ? (() => {
          const laid = tableCloth(cloth, mess, round, w - 2 * margin, h - 2 * margin, corner, seed);
          return { ...laid, x: laid.x + margin, y: laid.y + margin };
        })()
      : null,
    places,
    seats,
    benches,
    things,
    chandelier,
    stains: tableStains(mess, round, top, seed),
  };
}

/**
 * The places round a table, evenly apart, in the band of {@code margin} round the top: round the rim of a round
 * table, from the top; along the long sides of a rectangular one and at its ends, at least one a side.
 */
export function tablePlaces(w: number, h: number, margin: number, round: boolean): Place[] {
  const depth = CHAIR * PX_PER_SQUARE;
  const spacing = CHAIR_SPACING * PX_PER_SQUARE;
  const places: Place[] = [];
  const band = margin - depth / 2;
  if (round) {
    const r = w / 2 - band;
    const count = Math.max(3, Math.floor((2 * Math.PI * (r - depth)) / spacing));
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (i / count) * Math.PI * 2;
      places.push({
        x: w / 2 + Math.cos(a) * r,
        y: h / 2 + Math.sin(a) * r,
        facing: a + Math.PI,
        side: 0,
      });
    }
  } else {
    let sides = 0;
    const side = (
      length: number,
      place: (t: number) => { x: number; y: number },
      facing: number,
    ) => {
      const count = Math.max(1, Math.floor(length / spacing));
      for (let i = 0; i < count; i++) {
        places.push({ ...place((i + 0.5) / count), facing, side: sides });
      }
      sides++;
    };
    const across = w - 2 * margin;
    const down = h - 2 * margin;
    side(across, (t) => ({ x: margin + across * t, y: band }), Math.PI / 2);
    side(across, (t) => ({ x: margin + across * t, y: h - band }), -Math.PI / 2);
    side(down, (t) => ({ x: band, y: margin + down * t }), 0);
    side(down, (t) => ({ x: w - band, y: margin + down * t }), Math.PI);
  }
  return places;
}

/**
 * Where {@code count} lights stand on a neat table: evenly in rows along the middle of the top, as many rows as keep
 * them well apart; round the middle of a round one, or in it when there is one.
 */
export function lightPlaces(
  count: number,
  w: number,
  h: number,
  top: { w: number; h: number },
  round: boolean,
): { x: number; y: number }[] {
  const cx = w / 2;
  const cy = h / 2;
  if (round) {
    if (count === 1) {
      return [{ x: cx, y: cy }];
    }
    const ring = top.w * 0.2;
    return Array.from({ length: count }, (_, i) => {
      const a = -Math.PI / 2 + (i / count) * Math.PI * 2;
      return { x: cx + Math.cos(a) * ring, y: cy + Math.sin(a) * ring };
    });
  }
  const across = top.w >= top.h;
  const length = across ? top.w : top.h;
  const breadth = across ? top.h : top.w;
  const rows = Math.max(1, Math.round(Math.sqrt((count * breadth) / length / 2)));
  const at: { x: number; y: number }[] = [];
  for (let j = 0; j < rows; j++) {
    const inRow = Math.floor(count / rows) + (j < count % rows ? 1 : 0);
    const v = rows === 1 ? 0 : (j / (rows - 1) - 0.5) * breadth * 0.45;
    for (let i = 0; i < inRow; i++) {
      const u = ((i + 0.5) / inRow - 0.5) * length * 0.8;
      at.push(across ? { x: cx + u, y: cy + v } : { x: cx + v, y: cy + u });
    }
  }
  return at;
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

/** The neat table's food, laid out round (0, 0), served on the plate at (x, y) as on every other: turned to its diner. */
function served(menu: Food[], x: number, y: number, diner: number): Food[] {
  const cos = Math.cos(diner);
  const sin = Math.sin(diner);
  return menu.map((f) => ({
    ...f,
    x: x + f.x * cos - f.y * sin,
    y: y + f.x * sin + f.y * cos,
    angle: f.angle + diner,
  }));
}

/**
 * The cutlery of a neat place, by a plate or bowl of radius {@code r} whose diner sits the way {@code diner} points:
 * the fork on their left, the knife on their right, the spoon across the far side (by a bowl, on the right); askew the
 * messier the table.
 */
function laidCutlery(
  x: number,
  y: number,
  r: number,
  diner: number,
  kinds: Cutlery['kind'][],
  mess: number,
  rand: Random,
): Cutlery[] {
  const away = diner + Math.PI;
  const left = away - Math.PI / 2;
  const at = (angle: number) => ({
    x: x + Math.cos(angle) * 1.15 * r,
    y: y + Math.sin(angle) * 1.15 * r,
  });
  return kinds.map((kind) => {
    const askew = between(rand, -1, 1) * mess * 0.12;
    if (kind === 'fork') {
      return { kind, ...at(left), angle: away + askew };
    }
    if (kind === 'knife' || kinds.length === 1) {
      return { kind, ...at(left + Math.PI), angle: away + askew };
    }
    return { kind, ...at(away), angle: left + Math.PI + askew };
  });
}

/** Perhaps a spoon left in a bowl of radius {@code r}: its head inside, its handle over the rim. */
function spoonIn(x: number, y: number, r: number, rand: Random): Cutlery[] {
  if (rand() >= 0.6) {
    return [];
  }
  const angle = rand() * Math.PI * 2;
  return [
    { kind: 'spoon', x: x - Math.cos(angle) * 0.3 * r, y: y - Math.sin(angle) * 0.3 * r, angle },
  ];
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
 * The chairs at the places, facing the table. Neat, they are all out at a laid table and all pushed in under a bare
 * one; the messier, the more they stand as they were left: pushed in or not as it happened (pushed in mostly when
 * nothing is on the table), moved along the edge and turned, now and then knocked over (above half messy), even
 * broken (from 0.8 on).
 */
export function chairSeats(places: Place[], dishes: boolean, mess: number, rand: Random): Seat[] {
  const depth = CHAIR * PX_PER_SQUARE;
  const spacing = CHAIR_SPACING * PX_PER_SQUARE;
  const pushedChance = (dishes ? 0 : 1) * (1 - mess) + (dishes ? 0.3 : 0.85) * mess;
  const brokenChance = mess >= 0.8 ? (mess - 0.8) * 0.75 : 0;
  const fallenChance = Math.max(0, mess - 0.5) * 0.4;
  return places.map(({ x, y, facing }) => {
    // Every chair draws the same numbers whatever the messiness, so the slider moves the chairs smoothly.
    const slide = between(rand, -1, 1) * mess * 0.12 * spacing;
    const turn = between(rand, -1, 1) * mess;
    const fate = rand();
    const push = rand();
    const flip = rand() < 0.5;
    const pieces = Math.floor(rand() * 2 ** 32);
    const state: ChairState =
      fate < brokenChance
        ? 'broken'
        : fate < brokenChance + fallenChance
          ? 'fallen'
          : push < pushedChance
            ? 'pushed'
            : 'standing';
    // Pushed in, the seat goes under the top; its back stays just outside the edge.
    const inward = state === 'pushed' ? depth * 0.7 : 0;
    const along = facing + Math.PI / 2;
    const down = state === 'fallen' || state === 'broken';
    // A chair lying down reaches further along the edge, so it slides less, staying in the picture.
    const shift = down ? slide * 0.3 : slide;
    return {
      x: x + Math.cos(facing) * inward + Math.cos(along) * shift,
      y: y + Math.sin(facing) * inward + Math.sin(along) * shift,
      // A chair lying down lies nearly along the edge, or its ends would reach past the picture.
      facing: facing + turn * (down ? 0.1 : 0.35) + (down && flip ? Math.PI : 0),
      state,
      seed: pieces,
    };
  });
}

/**
 * Which places get a bench in place of their chairs, as runs of two or three places side by side on a side of a
 * rectangular table: none on a table less than half messy, more the messier.
 */
export function benchRuns(places: Place[], mess: number, rand: Random): number[][] {
  const runs: number[][] = [];
  if (mess < 0.5) {
    return runs;
  }
  const chance = 0.15 + (mess - 0.5) * 0.9;
  for (let i = 0; i < places.length;) {
    const starts = rand() < chance;
    const long = rand() < 0.5 ? 3 : 2;
    const run = [i];
    while (
      run.length < long &&
      i + run.length < places.length &&
      places[i + run.length].side === places[i].side
    ) {
      run.push(i + run.length);
    }
    if (starts && run.length >= 2) {
      runs.push(run);
      i += run.length;
    } else {
      i++;
    }
  }
  return runs;
}

/** The bench over a run of places: as long as they are, with a chair's width to spare, a little askew. */
function benchOver(run: Place[], mess: number, rand: Random): Bench {
  const first = run[0];
  const last = run[run.length - 1];
  const along = first.facing + Math.PI / 2;
  const slide = between(rand, -1, 1) * mess * 0.06 * CHAIR_SPACING * PX_PER_SQUARE;
  return {
    x: (first.x + last.x) / 2 + Math.cos(along) * slide,
    y: (first.y + last.y) / 2 + Math.sin(along) * slide,
    facing: first.facing + between(rand, -1, 1) * mess * 0.03,
    length: Math.hypot(last.x - first.x, last.y - first.y) + CHAIR * PX_PER_SQUARE * 0.9,
  };
}

/** The widest a plank is meant to be, in squares; each design picks a width between half this and this. */
const WIDEST_PLANK = 0.33;

/**
 * How many planks lie side by side across a top `breadth` pixels wide: at least two, each about as wide as the width
 * the design picks, between half {@link WIDEST_PLANK} and all of it. The width comes from a stream of its own, so the
 * rest of the design stays as the seed makes it.
 */
export function plankCount(breadth: number, seed: number): number {
  const width =
    between(random(seed ^ PLANK_WIDTH_STREAM), WIDEST_PLANK / 2, WIDEST_PLANK) * PX_PER_SQUARE;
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

/** How dark and grimy a table's wood is, as messy as it is: little up to half way, as worn as can be at the messiest. */
export const tableGrime = (mess: number) => mess * mess;

/**
 * The chairs at a table, all alike: wooden chairs (see chairs.ts) of the table's wood, their backs slats, spindles or a
 * solid rail as the design rolls, scuffed a little the messier the table.
 */
export function tableChair(wood: string, mess: number, seed: number): Chair {
  const rand = random(seed ^ CHAIR_LOOK_STREAM);
  const backs: Chair['back'][] = ['slats', 'spindles', 'solid'];
  const d = CHAIR * PX_PER_SQUARE;
  return {
    kind: 'chair',
    round: false,
    width: d,
    height: d,
    material: wood,
    stone: false,
    gilt: false,
    paint: null,
    back: backs[Math.floor(rand() * backs.length)],
    bend: rand(),
    cushion: false,
    cover: 'none',
    cloth: CLOTH['red'].color,
    grain: 0.5,
    trim: false,
    ornaments: false,
    steps: 0,
    wear: mess * 0.3,
    // As dark as the table, the broken among them too.
    grime: tableGrime(mess),
    seed,
  };
}

/**
 * A chair from above, as the chairs of the Furniture tab are drawn, facing the table (its back on the side away from
 * it): standing or pushed in, or broken (its back snapped off and pushed aside, as a chair nearly broken is); or
 * knocked over, lying on its side.
 */
function drawChair(ctx: CanvasRenderingContext2D, seat: Seat, chair: Chair, wood: string): void {
  if (seat.state === 'fallen') {
    drawFallenChair(ctx, seat, wood);
    return;
  }
  const d = chair.width;
  ctx.save();
  ctx.translate(seat.x, seat.y);
  // A chair is drawn with its back at the top and its front at the bottom: its front turned towards the table.
  ctx.rotate(seat.facing - Math.PI / 2);
  ctx.translate(-d / 2, -d / 2);
  drawWoodenChair(ctx, {
    ...chair,
    wear: seat.state === 'broken' ? 1 : chair.wear,
    seed: seat.seed,
  });
  ctx.restore();
}

/** A stain: a soft blot, darkest in its middle and at a ring near its edge (where a spill dries), fading out. */
function drawStain(ctx: CanvasRenderingContext2D, stain: Stain): void {
  const { x, y, r } = stain;
  const blot = ctx.createRadialGradient(x, y, r * 0.05, x, y, r);
  blot.addColorStop(0, rgba(stain.color, 0.45));
  blot.addColorStop(0.6, rgba(stain.color, 0.3));
  blot.addColorStop(0.85, rgba(stain.color, 0.45));
  blot.addColorStop(1, rgba(stain.color, 0));
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * stain.squash, stain.turn, 0, Math.PI * 2);
  ctx.fillStyle = blot;
  ctx.fill();
}

/** A bench from above: a seat of two planks along the table's edge, with a batten across near each end. */
function drawBench(ctx: CanvasRenderingContext2D, bench: Bench, wood: string, ink: number): void {
  const deep = CHAIR * PX_PER_SQUARE * 0.6;
  const length = bench.length;
  ctx.save();
  ctx.translate(bench.x, bench.y);
  ctx.rotate(bench.facing);
  // Across the bench (towards the table) is x, along it y.
  ctx.save();
  ctx.shadowColor = 'rgba(20, 28, 40, 0.4)';
  ctx.shadowBlur = deep * 0.2;
  ctx.shadowOffsetX = deep * 0.2;
  ctx.shadowOffsetY = deep * 0.27;
  ctx.beginPath();
  ctx.roundRect(-deep / 2, -length / 2, deep, length, deep * 0.15);
  ctx.fillStyle = shade(wood, -0.2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = softInk(shade(wood, -0.65), 0.5);
  ctx.lineWidth = ink * 0.5;
  ctx.stroke();
  ctx.fillStyle = softInk(shade(wood, -0.7), 0.5);
  ctx.fillRect(-ink * 0.3, -length / 2 + deep * 0.1, ink * 0.6, length - deep * 0.2);
  ctx.fillStyle = shade(wood, -0.35);
  for (const end of [-1, 1]) {
    ctx.fillRect(
      -deep * 0.4,
      end * (length / 2 - deep * 0.3) - deep * 0.07,
      deep * 0.8,
      deep * 0.14,
    );
  }
  ctx.restore();
}

/** Draws a bar of wood from one point to another, {@code width} thick, with round ends. */
function bar(
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  to: [number, number],
  width: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.moveTo(...from);
  ctx.lineTo(...to);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/**
 * A chair knocked over, lying on its side along the table's edge: seen from above, its side, an "h" of the back with
 * the back leg, the seat, and the front leg.
 */
function drawFallenChair(ctx: CanvasRenderingContext2D, seat: Seat, wood: string): void {
  const d = CHAIR * PX_PER_SQUARE;
  // u along the edge, v across it.
  const p = turned(seat.x, seat.y, seat.facing + Math.PI / 2);
  ctx.save();
  ctx.lineCap = 'round';
  withCastShadow(ctx, d * 0.1, () => {
    bar(ctx, p(-0.8 * d, -0.35 * d), p(0.7 * d, -0.35 * d), d * 0.13, shade(wood, -0.35));
    bar(ctx, p(0, -0.35 * d), p(0, 0.38 * d), d * 0.14, shade(wood, -0.2));
    bar(ctx, p(0, 0.35 * d), p(0.7 * d, 0.35 * d), d * 0.1, shade(wood, -0.3));
    bar(ctx, p(0.45 * d, -0.35 * d), p(0.45 * d, 0.35 * d), d * 0.05, shade(wood, -0.3));
  });
  ctx.restore();
}

/** A plate in its color with its food, the cutlery resting on it over the food, and the cutlery beside it. */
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
      ctx.fillStyle = plate.color;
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

/** A bowl in its color: the rim, the shadowed inside, what is in it, and a spoon in it or beside it. */
function drawBowl(
  ctx: CanvasRenderingContext2D,
  bowl: Extract<Thing, { kind: 'bowl' }>,
  ink: number,
): void {
  const { x, y, r, color } = bowl;
  withCastShadow(
    ctx,
    r * 0.25,
    () => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    },
    0.7,
  );
  ctx.strokeStyle = softInk('#6f6a5c', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  // The inside, deeper and in shadow, lit from the top left.
  const inside = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, r * 0.1, x, y, r * 0.8);
  inside.addColorStop(0, shade(color, -0.05));
  inside.addColorStop(1, shade(color, -0.35));
  ctx.beginPath();
  ctx.arc(x, y, r * 0.8, 0, Math.PI * 2);
  ctx.fillStyle = inside;
  ctx.fill();
  if (bowl.contents) {
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = bowl.contents;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x - r * 0.18, y - r * 0.2, r * 0.22, r * 0.1, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fill();
  }
  for (const piece of bowl.cutlery) {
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

/**
 * How full a mug is that someone has drunk from, for a {@code u} evenly between 0 and 1: anything from brim-full to
 * empty, but most often nearly full (just poured) or nearly empty (drunk), as an arcsine spread is; the last few
 * hundredths at each end are to the brim and empty.
 */
export function mugFill(u: number): number {
  const fill = (1 - Math.cos(Math.PI * u)) / 2;
  return fill > 0.97 ? 1 : fill < 0.03 ? 0 : fill;
}

/**
 * How far, in parts of the mug's inside radius, the rim's shadow reaches across the drink from the side the light comes
 * from: nothing when full to the brim, more the deeper the drink lies.
 */
export function rimShadow(fill: number): number {
  return 0.55 * (1 - fill);
}

/** A mug and its handle; the less there is in it, the darker the drink deep inside and the wider the rim's shadow. */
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
    // The rim's shadow inside: a crescent on the side the light comes from (the top left), wider the deeper the
    // drink lies, so every level shows; and a soft ring all round, darker the emptier it is.
    const inner = r * 0.7;
    const reach = rimShadow(fill) * inner;
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.rect(x - inner, y - inner, 2 * inner, 2 * inner);
    ctx.arc(x + reach * 0.6, y + reach * 0.8, inner, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(20, 12, 6, ${(0.25 + 0.3 * (1 - fill)).toFixed(3)})`;
    ctx.fill('evenodd');
    ctx.restore();
    ctx.beginPath();
    ctx.arc(x, y, inner, 0, Math.PI * 2);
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
