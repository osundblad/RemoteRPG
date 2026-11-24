import type { Ornament, Part } from './chairs';
import { between, random, Random } from './noise';
import { channels, shade } from './object-generator';

/**
 * The decoration of a high seat or throne: carved in its own wood, from plain to kitschy, with a few gems of one kind;
 * its motifs from nice (leaves, suns, fish) to horrible (skulls, claws); and the corners of its back and arms.
 */

/** Where a seat may be decorated, in pixels. */
export interface SeatLayout {
  /** The shorter side of the seat's picture, and how far across it the seat may reach. */
  u: number;
  left: number;
  right: number;
  /** The rail of its back between its corners: its ends, its rear and front edges. */
  back: { left: number; right: number; rear: number; front: number };
  /** Its arms, the left one first: across, and from their rear to their front. */
  arms: { x: number; w: number; rear: number; front: number }[];
  /** The corners of its back and the fronts of its arms, the left one first. */
  rear: { x: number; y: number }[];
  fronts: { x: number; y: number }[];
  /** Whether there is something in the middle of its back, or at the rear of its arms, already. */
  middleTaken: boolean;
  sidesTaken: boolean;
}

/** How a seat is decorated. */
export interface SeatDecor {
  /** From 0 (plain) to 1 (kitschy). */
  level: number;
  /** From 0 (nice) to 1 (horrible). */
  mood: number;
  /** The color of its gems (see {@link jewelOf}). */
  jewel: string;
  seed: number;
}

/** The gems there are: ruby, emerald, sapphire, amethyst, topaz. */
export const JEWELS = ['#a81c2c', '#1d7a4a', '#2348a0', '#6f2f94', '#c98a1f'];
/** How many of the seats have gems that match their cushion, when there is one to match. */
const MATCHING = 0.72;

/** A color's hue, from 0 to 1, and how strong it is. */
function hueOf(color: string): { hue: number; strong: number } {
  const [r, g, b] = channels(color);
  const most = Math.max(r, g, b);
  const span = most - Math.min(r, g, b);
  if (span === 0) {
    return { hue: 0, strong: 0 };
  }
  const sixth =
    most === r ? ((g - b) / span + 6) % 6 : most === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return { hue: sixth / 6, strong: span / Math.max(1, most) };
}

/** The gem nearest in hue to a cloth's color; null for one without a color to match, such as white or grey. */
export function matchingJewel(cloth: string): string | null {
  const own = hueOf(cloth);
  if (own.strong < 0.22) {
    return null;
  }
  const apart = (jewel: string) => {
    const d = Math.abs(hueOf(jewel).hue - own.hue);
    return Math.min(d, 1 - d);
  };
  return [...JEWELS].sort((a, b) => apart(a) - apart(b))[0];
}

/** The gems of a seat: mostly those that match its cushion, else any kind; {@code cloth} is null without a cushion. */
export function jewelOf(cloth: string | null, seed: number): string {
  const rand = random(seed ^ 0x4cf5ad43);
  const match = cloth && matchingJewel(cloth);
  const any = JEWELS[Math.floor(rand() * JEWELS.length)];
  return match && rand() < MATCHING ? match : any;
}

/** How a corner is finished; none for an arm or a rail ending as it is. */
export type Corner = 'ball' | 'block' | 'octagon' | 'pyramid' | 'disc' | 'none';

/** A seat's corners: the rear two alike and the front two, each pair its own size, as shares of the shorter side. */
export interface Corners {
  rear: { design: Corner; size: number };
  front: { design: Corner; size: number };
}

/** A design's corners: front and rear mostly alike, either the larger, or the same size. */
export function cornersOf(seed: number): Corners {
  const rand = random(seed ^ 0x27d4eb2f);
  const pick = (): Corner => {
    const designs: Corner[] = ['ball', 'ball', 'block', 'octagon', 'pyramid', 'disc', 'none'];
    return designs[Math.floor(rand() * designs.length)];
  };
  const rear = pick();
  const other = pick();
  const front = rand() < 0.6 ? rear : other;
  const size = between(rand, 0.06, 0.09);
  const second = rand() < 0.3 ? size : between(rand, 0.06, 0.09);
  return {
    // Never all four without.
    rear: { design: rear === 'none' && front === 'none' ? 'block' : rear, size },
    front: { design: front, size: second },
  };
}

/** A corner's parts about its middle: its shape, and what is cut into it. */
export function cornerParts(
  x: number,
  y: number,
  r: number,
  design: Corner,
  level: number,
  group: string,
): Part[] {
  const ring = (n: number, far: number, turn: number) =>
    Array.from({ length: n }, (_, i) => {
      const a = ((i + turn) / n) * Math.PI * 2;
      return { x: x + Math.cos(a) * far, y: y + Math.sin(a) * far };
    });
  const square: Part['shape'] = {
    type: 'rect',
    x: x - r * 0.88,
    y: y - r * 0.88,
    w: r * 1.76,
    h: r * 1.76,
    r: r * 0.14,
  };
  const shapes: Record<Exclude<Corner, 'none'>, Part['shape']> = {
    ball: { type: 'ellipse', x, y, rx: r, ry: r },
    disc: { type: 'ellipse', x, y, rx: r, ry: r },
    octagon: { type: 'poly', points: ring(8, r * 1.04, 0.5) },
    block: square,
    pyramid: square,
  };
  if (design === 'none') {
    return [];
  }
  const flat = design === 'block' || design === 'disc';
  return [
    {
      shape: shapes[design],
      material: flat ? 'wood' : 'knob',
      role: 'finial',
      level,
      along: 'x',
      group,
      corner: design,
    },
  ];
}

/** From which level each thing comes, from 0 (plain) to 1 (kitschy). */
const FROM = {
  grooves: 0.04,
  middle: 0.14,
  sides: 0.22,
  vines: 0.32,
  gem: 0.42,
  beside: 0.5,
  sideVines: 0.58,
  corners: 0.66,
  gems: 0.74,
  crest: 0.8,
  wholeArms: 0.87,
  sideGems: 0.94,
};

const NICE: readonly Ornament[] = ['leaf', 'sun', 'fish'];
const NEUTRAL: readonly Ornament[] = ['shell', 'scroll'];
const HORRIBLE: readonly Ornament[] = ['skull', 'claw'];

/** What a place's motif is at every mood: the nice, the neutral and the horrible one it may be, and when it turns. */
interface Motif {
  nice: Ornament;
  neutral: Ornament;
  horrible: Ornament;
  turns: number;
}

/** A motif's design at a mood: nice up to a point of its own, horrible from another, neutral between. */
function designAt(motif: Motif, mood: number): Ornament {
  // From all nice at 0.1 and under to all horrible at 0.9 and over.
  const at = (mood - 0.1) / 0.8;
  if (at >= 0.45 + motif.turns * 0.55) {
    return motif.horrible;
  }
  return at <= motif.turns * 0.55 ? motif.nice : motif.neutral;
}

/** Rolls a motif, mostly of the seat's own kind. */
function motifOf(rand: Random, own: { nice: Ornament; horrible: Ornament }): Motif {
  const of = (from: readonly Ornament[]) => from[Math.floor(rand() * from.length)];
  const [nice, neutral, horrible] = [of(NICE), of(NEUTRAL), of(HORRIBLE)];
  return {
    nice: rand() < 0.6 ? own.nice : nice,
    neutral,
    horrible: rand() < 0.5 ? own.horrible : horrible,
    turns: rand(),
  };
}

/** The seat's decorations, each moving with what it is on; the higher the level, the more of them, and never fewer. */
export function seatDecoration(layout: SeatLayout, decor: SeatDecor): Part[] {
  const { level, mood } = decor;
  if (level < FROM.grooves) {
    return [];
  }
  // Rolled whatever the level and the mood, so a higher level only adds, and a mood changes one motif after the other.
  const rand = random(decor.seed ^ 0x1a2f7c4d);
  const own = {
    nice: NICE[Math.floor(rand() * NICE.length)],
    horrible: HORRIBLE[Math.floor(rand() * HORRIBLE.length)],
  };
  const [middleMotif, besideMotif, sideMotif, cornerMotif, frontMotif, crestMotif] = Array.from(
    { length: 6 },
    () => motifOf(rand, own),
  );
  const thorny = between(rand, 0.4, 0.75);
  const tones = Array.from({ length: 8 }, () => between(rand, -0.16, 0.12));
  const at = (from: number) => level >= from;
  const { u, back, arms } = layout;
  const stem: Ornament = mood > thorny ? 'thorns' : 'vine';
  const parts: Part[] = [];
  const add = (
    x: number,
    y: number,
    w: number,
    h: number,
    design: Ornament,
    group: string,
    more: Partial<Part> = {},
  ) =>
    parts.push({
      shape: { type: 'rect', x: x - w / 2, y: y - h / 2, w, h, r: 0 },
      material: 'ornament',
      role: 'ornament',
      level: group === 'back' ? 4.2 : 3.1,
      along: 'x',
      ornament: design,
      group,
      ...more,
    });
  let gems = 0;
  /** A gem, a little its own shade, in a carved setting. */
  const gem = (x: number, y: number, r: number, group: string) =>
    add(x, y, r * 2, r * 2, 'gem', group, {
      tint: shade(decor.jewel, tones[gems++ % tones.length]),
      level: group === 'back' ? 4.5 : 3.4,
    });
  const motif = (
    x: number,
    y: number,
    r: number,
    which: Motif,
    group: string,
    more: Partial<Part> = {},
  ) => add(x, y, r * 2, r * 2, designAt(which, mood), group, more);

  const middle = (back.left + back.right) / 2;
  const half = (back.right - back.left) / 2;
  const deep = back.front - back.rear;
  const line = (back.rear + back.front) / 2;
  const size = Math.min(u * 0.075, deep * 0.4);
  add(middle, line, half * 2, deep * 0.84, 'groove', 'back', { level: 4.1 });
  if (!layout.middleTaken && at(FROM.middle)) {
    motif(middle, line, size * 1.1, middleMotif, 'back', { level: 4.3 });
  }
  for (const side of [-1, 1]) {
    const mirrored = side < 0;
    if (at(FROM.vines)) {
      add(middle + side * half * 0.56, line, half * 0.6, deep * 0.62, stem, 'back', { mirrored });
    }
    if (at(FROM.beside)) {
      motif(middle + side * half * 0.6, line, size * 0.82, besideMotif, 'back', {
        mirrored,
        level: 4.3,
      });
    }
    if (at(FROM.gems)) {
      gem(middle + side * half * 0.9, line, u * 0.018, 'back');
    }
  }
  if (at(FROM.gem)) {
    if (layout.middleTaken) {
      for (const side of [-1, 1]) {
        gem(middle + side * half * 0.25, line, u * 0.017, 'back');
      }
    } else {
      // In the motif's middle.
      gem(middle, line, u * 0.02, 'back');
    }
  }
  if (at(FROM.crest)) {
    // A row standing up along the back's rear edge, the largest in the middle.
    const count = 5;
    for (let i = 0; i < count; i++) {
      const t = (i / (count - 1)) * 2 - 1;
      const r = u * (0.036 - 0.01 * Math.abs(t));
      motif(middle + t * half * 0.8, back.rear + r * 0.25, r, crestMotif, 'back', {
        angle: pointing(designAt(crestMotif, mood), 'up'),
        mirrored: t < 0,
        level: 3.6,
      });
    }
  }
  const corners = cornersOf(decor.seed);
  if (at(FROM.corners)) {
    // Carved on the corners, where they are broad enough.
    for (const [i, p] of layout.rear.entries()) {
      motif(p.x, p.y, u * corners.rear.size * 0.72, cornerMotif, 'back', {
        mirrored: i === 0,
        level: 4.6,
      });
    }
    for (const [i, p] of layout.fronts.entries()) {
      motif(p.x, p.y, u * corners.front.size * 0.72, frontMotif, `arm${i}`, {
        mirrored: i === 0,
        angle: pointing(designAt(frontMotif, mood), 'down'),
        level: 3.5,
      });
    }
  }
  for (const [i, arm] of arms.entries()) {
    const group = `arm${i}`;
    const x = arm.x + arm.w / 2;
    const long = arm.front - arm.rear;
    const r = Math.min(arm.w * 0.46, u * 0.06);
    const place = (share: number) => arm.rear + long * share;
    const mirrored = i === 0;
    add(x, place(0.48), arm.w * 0.72, long * 0.84, 'groove', group, { level: 3 });
    if (!layout.sidesTaken && at(FROM.sides)) {
      motif(x, place(0.17), r, sideMotif, group, { mirrored });
    }
    if (at(FROM.sideVines)) {
      // Turned to run along the arm.
      add(x, place(0.42), long * 0.3, arm.w * 0.62, stem, group, {
        angle: Math.PI / 2,
        mirrored,
      });
    }
    if (at(FROM.wholeArms)) {
      add(x, place(0.72), long * 0.26, arm.w * 0.62, stem, group, {
        angle: Math.PI / 2,
        mirrored: !mirrored,
      });
    }
    if (at(FROM.sideGems)) {
      gem(x, place(0.58), u * 0.016, group);
    }
  }
  return parts;
}

/** How a motif is turned to stand up from an edge or point out over one; most are the same either way. */
function pointing(design: Ornament, way: 'up' | 'down'): number {
  switch (design) {
    case 'leaf':
      return way === 'up' ? -Math.PI / 2 : Math.PI / 2;
    case 'claw':
      return way === 'up' ? Math.PI : 0;
    default:
      return 0;
  }
}
