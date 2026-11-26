import { between, perlin, pickOne, random, Random, wholeBetween } from './noise';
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
import { CLOTH, drawCarpet } from './carpets';
import { Chair, drawChair as drawWoodenChair } from './chairs';
import { wornPlain } from './worn-wood';
import {
  Bench,
  BENCH_STREAM,
  benchOver,
  benchRuns,
  BOWL_FILLINGS,
  CHAIR,
  CHAIR_LOOK_STREAM,
  CHAIR_STREAM,
  chairSeats,
  Chandelier,
  clothColor,
  cutleryBy,
  dinerSide,
  DISH_STREAM,
  DRESSING_STREAM,
  foodOn,
  laidCutlery,
  LIGHT_STREAM,
  lightCount,
  lightPlaces,
  mugFill,
  PLANK_WIDTH_STREAM,
  plateColor,
  ROUND_PLANKS_STREAM,
  Seat,
  served,
  spoonIn,
  Stain,
  tableCloth,
  TableLayout,
  tablePlaces,
  tableStains,
  Thing,
  TOP_STREAM,
} from './table-layout';
import { drawBowl, drawMug, drawPlate, turned } from './tableware';
import { drawCandle, drawChandelier, drawLantern } from './table-lights';

/**
 * Wooden tables seen from above: planks with grain and knots, and perhaps a cloth, plates with food and cutlery, mugs,
 * lights, and chairs round it. One of the kinds on the Furniture tab (furniture.ts), which offers these settings. Where
 * everything goes is worked out in table-layout.ts; the dishes are drawn in tableware.ts, the lights in
 * table-lights.ts.
 */

export const WOODS: Record<string, { label: string; color: string }> = {
  oak: { label: 'Oak', color: '#a8743f' },
  walnut: { label: 'Walnut', color: '#6b4426' },
  pine: { label: 'Pine', color: '#d2a66a' },
  weathered: { label: 'Weathered', color: '#8d8577' },
};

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
    const filling = pickOne(dressing, BOWL_FILLINGS);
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
            ? pickOne(dressing, BOWL_FILLINGS)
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
    back: pickOne(rand, backs),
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
