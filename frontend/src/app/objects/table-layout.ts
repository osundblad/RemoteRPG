import { between, pickOne, random, Random, wholeBetween } from './noise';
import { PX_PER_SQUARE, shade } from './object-generator';
import { Carpet, CarpetPattern, CLOTH } from './carpets';

/**
 * Where everything of a table goes, worked out before any of it is drawn (tables.ts reads the settings and puts it
 * together): the places round it, the chairs and benches at them, the plates, food and cutlery, the lights, the cloth
 * and the stains. Each part's choices come from a random stream of its own, so one part's do not move another's.
 */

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
  const pattern = patterned ? pickOne(rand, patterns) : 'plain';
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
      patternColor: pickOne(rand, colors),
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

/** How deep a chair is, and how much room it takes beside the next, in squares. */
export const CHAIR = 0.3;
const CHAIR_SPACING = 0.75;

/**
 * The random streams of a design's parts, each from the seed: one part's choices (lights, say) do not move the
 * others' (the plates).
 */
export const CHAIR_STREAM = 0x5f3759df;
export const BENCH_STREAM = 0x3c6ef372;
export const TOP_STREAM = 0x7f4a7c15;
export const DISH_STREAM = 0x2545f491;
export const DRESSING_STREAM = 0x68e31da4;
export const LIGHT_STREAM = 0x1b873593;
const CLOTH_STREAM = 0x2c1b3c6d;
/** The look of the chairs (their backs and bend), apart from where they stand ({@link CHAIR_STREAM}). */
export const CHAIR_LOOK_STREAM = 0x165667b1;
const STAIN_STREAM = 0x61c88647;
export const ROUND_PLANKS_STREAM = 0x5bd1e995;
export const PLANK_WIDTH_STREAM = 0x27d4eb2f;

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
      color: pickOne(rand, STAIN_COLORS),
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
export function dinerSide(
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
export function foodOn(x: number, y: number, r: number, rand: Random): Food[] {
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
    const kind = pickOne(rand, kinds);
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
export function served(menu: Food[], x: number, y: number, diner: number): Food[] {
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
export function laidCutlery(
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
export function spoonIn(x: number, y: number, r: number, rand: Random): Cutlery[] {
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
export function cutleryBy(x: number, y: number, r: number, diner: number, rand: Random): Cutlery[] {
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
export function benchOver(run: Place[], mess: number, rand: Random): Bench {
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

/**
 * How full a mug is that someone has drunk from, for a {@code u} evenly between 0 and 1: anything from brim-full to
 * empty, but most often nearly full (just poured) or nearly empty (drunk), as an arcsine spread is; the last few
 * hundredths at each end are to the brim and empty.
 */
export function mugFill(u: number): number {
  const fill = (1 - Math.cos(Math.PI * u)) / 2;
  return fill > 0.97 ? 1 : fill < 0.03 ? 0 : fill;
}
