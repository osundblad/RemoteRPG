import { between, pickOne, random, Random } from './noise';
import {
  cornerParts,
  Corners,
  cornersOf,
  jewelOf,
  seatDecoration,
  SeatLayout,
} from './seat-decoration';
import { Point } from './shapes';
import {
  band,
  bar,
  BROKEN,
  circle,
  middleOf,
  Ornament,
  Part,
  PartLook,
  rect,
  Shape,
} from './parts';
import { drawParts } from './part-drawing';
import { brokenSeat } from './chair-breakage';

/**
 * Chairs seen from above, for maps: a wooden chair, a stool, a high seat (a lord's chair at the table) and a throne.
 * Wooden parts are drawn with a texture of grain running along them (painted, perhaps, the paint chipped the more worn
 * the chair); cushions as the stuffed bags of cloth they are, other cloth (over a seat) as the carpets are. Each part
 * lies at a height: the higher ones are drawn last and cast a little shadow on what is below. Wear goes from neat to
 * broken: scuffs, chipped paint and frayed cloth, then missing slats and cracks, and at the end parts broken off and
 * fallen aside. The parts and their drawing are the beds' too (parts.ts, part-drawing.ts, wood-texture.ts); how a high
 * seat or throne breaks is in chair-breakage.ts.
 */

export type ChairKind = 'chair' | 'stool' | 'highSeat' | 'throne';

export const CHAIR_KINDS: Record<
  ChairKind,
  { label: string; name: string; width: number; length: number }
> = {
  chair: { label: 'Chair', name: 'Chair', width: 0.6, length: 0.6 },
  stool: { label: 'Stool', name: 'Stool', width: 0.5, length: 0.5 },
  highSeat: { label: 'High seat', name: 'High seat', width: 0.9, length: 0.9 },
  throne: { label: 'Throne', name: 'Throne', width: 1.6, length: 1.8 },
};

/** What a chair is made of: woods, gilded wood, or stone. */
export const MATERIALS: Record<string, { label: string; color: string }> = {
  oak: { label: 'Oak', color: '#a8743f' },
  walnut: { label: 'Walnut', color: '#6b4426' },
  pine: { label: 'Pine', color: '#d2a66a' },
  weathered: { label: 'Weathered', color: '#8d8577' },
  ebony: { label: 'Ebony', color: '#3b2d26' },
  gilt: { label: 'Gilded', color: '#c39a45' },
  stone: { label: 'Stone', color: '#8e8b84' },
};

/** The paints a wooden chair may be painted with: matte, as old paint is. */
export const PAINTS: Record<string, { label: string; color: string }> = {
  white: { label: 'White', color: '#d8d3c6' },
  cream: { label: 'Cream', color: '#cbbd9a' },
  yellow: { label: 'Yellow', color: '#b99f4f' },
  red: { label: 'Red', color: '#8d3a32' },
  green: { label: 'Green', color: '#4e6949' },
  blue: { label: 'Blue', color: '#465f7c' },
  black: { label: 'Black', color: '#2e2b29' },
};

/**
 * The chance that a chair whose paint is left to chance is painted: half of the neat ones, falling off exponentially to
 * one in ten of the broken.
 */
export function paintChance(wear: number): number {
  return 0.5 * 0.2 ** wear;
}

/** A chair as drawn. */
export interface Chair extends PartLook {
  kind: ChairKind;
  /** A stool's seat: round or square. */
  round: boolean;
  /** The picture's size, in pixels. */
  width: number;
  height: number;
  /** The wood's (or stone's, or gilding's) color. */
  material: string;
  stone: boolean;
  gilt: boolean;
  /** The paint over the wood, or null for bare wood. */
  paint: string | null;
  /** A wooden chair's back: one solid rail, slats under a rail, or spindles under a thin rail. */
  back: 'solid' | 'slats' | 'spindles';
  /** How much a spindle back is bent round the sitter: from 0 (straight) to 1 (a quarter of a circle). */
  bend: number;
  /** Whether a chair or stool has a cushion. */
  cushion: boolean;
  /** What lies on a high seat's or throne's seat: a cushion, a cloth, or nothing. */
  cover: 'cushion' | 'cloth' | 'none';
  /** The cloth's color and grain. */
  cloth: string;
  grain: number;
  /** A gilded line along a high seat's or throne's rails and arms. */
  trim: boolean;
  /** Ornaments: on a solid back's rail, or a high seat's back and the backs of its arms. */
  ornaments: boolean;
  /** How decorated a high seat or throne is, from 0 (plain) to 1 (kitschy); see seat-decoration.ts. */
  decoration?: number;
  /** What its carvings are, from 0 (nice: leaves, suns, fish) to 1 (horrible: skulls, claws). */
  mood?: number;
  /** How many steps lead up to a throne (0 to 2). */
  steps: number;
  /** From neat (0) to broken (1). */
  wear: number;
  seed: number;
  /** How much its picture is grown each way past it, for its broken parts (see {@link brokenPad}), in pixels. */
  pad?: number;
}

/**
 * A spindle back's rail and where its spindles leave it: an arc over the chord from {@code left} to {@code right}
 * (straight when {@code bend} is 0, a quarter of a circle when 1), bowed backwards, its ends towards the seat. Each
 * spindle point comes with the way in, towards the arc's middle.
 */
export function arcBack(
  left: Point,
  right: Point,
  bend: number,
  count: number,
): { rail: Point[]; spindles: { at: Point; inward: Point }[] } {
  const chord = right.x - left.x;
  const angle = Math.max(1e-3, bend * (Math.PI / 2));
  const radius = chord / (2 * Math.sin(angle / 2));
  // The arc's middle lies behind the chord by its sagitta; its centre lies in front, towards the seat.
  const sagitta = radius * (1 - Math.cos(angle / 2));
  const centre = { x: (left.x + right.x) / 2, y: left.y - sagitta + radius };
  const point = (t: number) => {
    const a = -Math.PI / 2 + (t - 0.5) * angle;
    return { x: centre.x + Math.cos(a) * radius, y: centre.y + Math.sin(a) * radius };
  };
  const rail = Array.from({ length: 17 }, (_, i) => point(i / 16));
  const spindles = Array.from({ length: count }, (_, i) => {
    const at = point((i + 0.5) / count);
    const len = Math.hypot(centre.x - at.x, centre.y - at.y) || 1;
    return { at, inward: { x: (centre.x - at.x) / len, y: (centre.y - at.y) / len } };
  });
  return { rail, spindles };
}

/**
 * The chair's parts, the lowest first: laid out for its kind within its picture (its back at the top, its front at the
 * bottom), worn as it is: slats and spindles missing now and then, and when it is nearly broken, its back, an arm or a
 * finial broken off and lying aside, a cushion pushed off its place.
 */
export function chairParts(c: Chair): Part[] {
  const W = c.width;
  const H = c.height;
  const rand = random(c.seed ^ 0x6c8e9cf5);
  let parts: Part[];
  switch (c.kind) {
    case 'chair':
      parts = chairOnly(c, { x: 0, y: 0, w: W, h: H }, rand);
      break;
    case 'stool':
      parts = stool(c, W, H, rand);
      break;
    case 'highSeat':
      parts = highSeat(c, { x: 0, y: 0, w: W, h: H }, rand);
      break;
    case 'throne':
      parts = throne(c, W, H, rand);
      break;
  }
  return broken(c, parts, rand, Math.min(W, H));
}

/** The box a chair is laid out in. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const wood = (
  shape: Shape,
  role: Part['role'],
  level: number,
  along: 'x' | 'y' = 'x',
  group?: string,
): Part => ({
  shape,
  material: 'wood',
  role,
  level,
  along,
  group,
});
const ornament = (
  x: number,
  y: number,
  r: number,
  design: Ornament,
  level: number,
  group?: string,
): Part => ({
  shape: circle(x, y, r),
  material: 'ornament',
  role: 'ornament',
  level,
  along: 'x',
  ornament: design,
  group,
});
const cloth = (
  shape: Shape,
  role: Part['role'],
  level: number,
  color: string,
  puff: number,
): Part => ({
  shape,
  material: 'cloth',
  role,
  level,
  along: 'x',
  cloth: color,
  puff,
});

/** What covers a high seat's or throne's seat, within the seat's box: a cushion, a cloth over its front edge, or nothing. */
function seatCover(c: Chair, seat: Box, u: number): Part[] {
  if (c.cover === 'none') {
    return [];
  }
  if (c.cover === 'cloth') {
    // A cloth lying flat over the seat, hanging a little over its front edge.
    return [
      cloth(
        rect(seat.x + seat.w * 0.04, seat.y + seat.h * 0.04, seat.w * 0.92, seat.h * 1.0, 0.03 * u),
        'cushion',
        1.4,
        c.cloth,
        0.1,
      ),
    ];
  }
  return [
    cloth(
      rect(seat.x + seat.w * 0.08, seat.y + seat.h * 0.08, seat.w * 0.84, seat.h * 0.84, 0.12 * u),
      'cushion',
      1.5,
      c.cloth,
      0.8,
    ),
  ];
}

/** A wooden chair in the box: its seat, perhaps a cushion, and its back of slats, spindles or one solid rail. */
function chairOnly(c: Chair, b: Box, rand: Random): Part[] {
  const { x: X, y: Y, w: W, h: H } = b;
  const u = Math.min(W, H);
  const parts: Part[] = [];
  // A slat or spindle is missing now and then, the more the worn the chair.
  const missing = () => rand() < c.wear * 0.6;
  parts.push(wood(rect(X + 0.12 * W, Y + 0.24 * H, 0.76 * W, 0.7 * H, 0.08 * u), 'seat', 1));
  if (c.cushion) {
    parts.push(
      cloth(
        rect(X + 0.18 * W, Y + 0.3 * H, 0.64 * W, 0.58 * H, 0.14 * u),
        'cushion',
        1.5,
        c.cloth,
        0.8,
      ),
    );
  }
  if (c.back === 'solid') {
    parts.push(
      wood(rect(X + 0.06 * W, Y + 0.06 * H, 0.88 * W, 0.17 * H, 0.06 * u), 'back', 3, 'x', 'back'),
    );
    if (c.ornaments) {
      // At the ends, in the middle, or both; the middle one never smaller than those at the ends.
      const where = Math.floor(rand() * 3);
      const design: Ornament = rand() < 0.5 ? 'dot' : 'square';
      const side = u * between(rand, 0.025, 0.035);
      const middle = side * between(rand, 1, 1.5);
      const y = Y + 0.145 * H;
      if (where !== 1) {
        parts.push(ornament(X + 0.16 * W, y, side, design, 3.5, 'back'));
        parts.push(ornament(X + 0.84 * W, y, side, design, 3.5, 'back'));
      }
      if (where !== 0) {
        parts.push(ornament(X + 0.5 * W, y, middle, design, 3.5, 'back'));
      }
    }
  } else if (c.back === 'slats') {
    for (let i = 0; i < 3; i++) {
      if (missing()) {
        continue;
      }
      const x = X + 0.18 * W + ((i + 0.5) / 3) * 0.64 * W;
      const w = 0.1 * W;
      parts.push(wood(rect(x - w / 2, Y + 0.12 * H, w, 0.16 * H, w * 0.3), 'slat', 2, 'y'));
    }
    parts.push(
      wood(rect(X + 0.06 * W, Y + 0.06 * H, 0.88 * W, 0.1 * H, 0.05 * u), 'back', 3, 'x', 'back'),
    );
  } else {
    // Spindles under a rail bent round the sitter, from straight to a quarter of a circle.
    const { rail, spindles } = arcBack(
      { x: X + 0.1 * W, y: Y + 0.1 * H },
      { x: X + 0.9 * W, y: Y + 0.1 * H },
      c.bend,
      6,
    );
    const lift = Math.min(...rail.map((p) => p.y)) - (Y + 0.05 * H);
    const raised = rail.map((p) => ({ x: p.x, y: p.y - lift }));
    for (const s of spindles) {
      if (missing()) {
        continue;
      }
      const from = { x: s.at.x, y: s.at.y - lift };
      const to = { x: from.x + s.inward.x * 0.17 * H, y: from.y + s.inward.y * 0.17 * H };
      parts.push(wood(bar(from, to, 0.045 * W), 'slat', 2, 'y'));
    }
    parts.push(wood(band(raised, 0.07 * H), 'back', 3, 'x', 'back'));
  }
  return parts;
}

/** A stool: its seat, the feet of its splayed legs showing beyond it, perhaps a cushion. */
function stool(c: Chair, W: number, H: number, rand: Random): Part[] {
  const u = Math.min(W, H);
  const parts: Part[] = [];
  const legs = c.round ? 3 : 4;
  const turn = rand() * Math.PI * 2;
  for (let i = 0; i < legs; i++) {
    // A broken stool has lost one.
    if (c.wear >= BROKEN && i === 0) {
      continue;
    }
    const a = c.round ? turn + (i / legs) * Math.PI * 2 : Math.PI / 4 + (i / legs) * Math.PI * 2;
    const reach = c.round ? 0.44 * u : 0.47 * u;
    parts.push(
      wood(circle(W / 2 + Math.cos(a) * reach, H / 2 + Math.sin(a) * reach, 0.05 * u), 'leg', 0),
    );
  }
  parts.push(
    wood(
      c.round
        ? circle(W / 2, H / 2, 0.4 * u)
        : rect(W / 2 - 0.37 * u, H / 2 - 0.37 * u, 0.74 * u, 0.74 * u, 0.08 * u),
      'seat',
      1,
    ),
  );
  if (c.cushion) {
    parts.push(
      cloth(
        c.round
          ? circle(W / 2, H / 2, 0.32 * u)
          : rect(W / 2 - 0.3 * u, H / 2 - 0.3 * u, 0.6 * u, 0.6 * u, 0.14 * u),
        'cushion',
        1.5,
        c.cloth,
        0.8,
      ),
    );
  }
  return parts;
}

/** A seat's corner, {@code u} the shorter side of its picture. */
const cornerAt = (
  x: number,
  y: number,
  u: number,
  { design, size }: Corners['rear'],
  level: number,
  group: string,
) => cornerParts(x, y, u * size, design, level, group);

/** The kind of gem a seat has: mostly as its cushion or cloth, when it has one. */
const seatJewel = (c: Chair) => jewelOf(c.cover === 'none' ? null : c.cloth, c.seed);

/** A high seat's or throne's decoration. */
const decorated = (c: Chair, layout: SeatLayout) =>
  seatDecoration(layout, {
    level: c.decoration ?? 0,
    mood: c.mood ?? 0,
    jewel: seatJewel(c),
    seed: c.seed,
  });

/**
 * A high seat in the box: its seat and what covers it, arms with knobs at their fronts, a tall rail with finials, and
 * with ornaments, a rosette in the middle of the back and smaller ones where the arms meet it.
 */
function highSeat(c: Chair, b: Box, rand: Random): Part[] {
  const { x: X, y: Y, w: W, h: H } = b;
  const u = Math.min(W, H);
  const corners = cornersOf(c.seed);
  const parts: Part[] = [
    wood(rect(X + 0.12 * W, Y + 0.22 * H, 0.76 * W, 0.72 * H, 0.06 * u), 'seat', 1),
  ];
  parts.push(...seatCover(c, { x: X + 0.12 * W, y: Y + 0.22 * H, w: 0.76 * W, h: 0.72 * H }, u));
  for (const [i, x] of [X + 0.06 * W, X + 0.84 * W].entries()) {
    parts.push(wood(rect(x, Y + 0.2 * H, 0.1 * W, 0.64 * H, 0.04 * u), 'arm', 2.5, 'y', `arm${i}`));
    parts.push(...cornerAt(x + 0.05 * W, Y + 0.86 * H, u, corners.front, 3, `arm${i}`));
  }
  parts.push(
    wood(rect(X + 0.03 * W, Y + 0.05 * H, 0.94 * W, 0.17 * H, 0.05 * u), 'back', 3.5, 'x', 'back'),
  );
  for (const x of [0.1, 0.9]) {
    parts.push(...cornerAt(X + x * W, Y + 0.135 * H, u, corners.rear, 4, 'back'));
  }
  if (c.ornaments) {
    const middle = u * between(rand, 0.06, 0.075);
    const side = Math.min(middle, u * between(rand, 0.035, 0.05));
    const designs: Ornament[] = ['rosette', 'diamond'];
    parts.push(ornament(X + 0.5 * W, Y + 0.135 * H, middle, 'rosette', 4, 'back'));
    const sideDesign = pickOne(rand, designs);
    // Where each arm leaves the back, a smaller one, on the arm.
    for (const [i, x] of [X + 0.11 * W, X + 0.89 * W].entries()) {
      parts.push(ornament(x, Y + 0.28 * H, side, sideDesign, 3, `arm${i}`));
    }
  }
  const layout = {
    u,
    left: X,
    right: X + W,
    back: {
      left: X + 0.17 * W,
      right: X + 0.83 * W,
      rear: Y + 0.05 * H,
      front: Y + 0.22 * H,
    },
    arms: [0.06, 0.84].map((x) => ({
      x: X + x * W,
      w: 0.1 * W,
      rear: Y + 0.22 * H,
      front: Y + 0.84 * H,
    })),
    rear: [0.1, 0.9].map((x) => ({ x: X + x * W, y: Y + 0.135 * H })),
    fronts: [0.11, 0.89].map((x) => ({ x: X + x * W, y: Y + 0.86 * H })),
    middleTaken: c.ornaments,
    sidesTaken: c.ornaments,
  };
  return [...parts, ...decorated(c, layout)];
}

/**
 * A throne: steps up to it in front, none to two, and about half the time a platform reaching out to its sides; on
 * them the throne, laid out as a grander high seat: wide arms with knobs, a peaked crest wider than the seat with
 * finials and a stone set in it, and what covers its seat.
 */
function throne(c: Chair, W: number, H: number, rand: Random): Part[] {
  const u = Math.min(W, H);
  const parts: Part[] = [];
  const step = 0.12 * H;
  const steps = Math.max(0, Math.min(2, Math.round(c.steps)));
  const platform = steps > 0 && rand() < 0.5;
  // The throne's own box: above the steps, narrower when a platform reaches out to its sides.
  const tw = platform ? 0.76 * W : W;
  const box = { x: (W - tw) / 2, y: 0, w: tw, h: H - steps * step };
  if (steps > 0) {
    // The lowest step first, the widest and furthest forward; then the one above it; then the dais.
    for (let k = steps; k >= 1; k--) {
      const inset = (steps - k) * 0.04 * W;
      const top = box.h - 0.02 * H;
      parts.push({
        shape: rect(inset, top, W - 2 * inset, k * step + 0.02 * H, 0.01 * u),
        material: 'step',
        role: 'step',
        level: -3 + (steps - k) * 0.5,
        along: 'x',
      });
    }
    parts.push({
      shape: rect(platform ? 0 : box.x, 0.04 * H, platform ? W : box.w, box.h - 0.04 * H, 0.01 * u),
      material: 'step',
      role: 'step',
      level: -1,
      along: 'x',
    });
  }
  const { x: X, y: Y, w: TW, h: TH } = box;
  const corners = cornersOf(c.seed);
  const seat = { x: X + 0.12 * TW, y: Y + 0.26 * TH, w: 0.76 * TW, h: 0.64 * TH };
  parts.push(wood(rect(seat.x, seat.y, seat.w, seat.h, 0.05 * u), 'seat', 1));
  parts.push(...seatCover(c, seat, u));
  for (const [i, x] of [X + 0.03 * TW, X + 0.83 * TW].entries()) {
    parts.push(
      wood(rect(x, Y + 0.2 * TH, 0.14 * TW, 0.7 * TH, 0.05 * u), 'arm', 2.5, 'y', `arm${i}`),
    );
    parts.push(...cornerAt(x + 0.07 * TW, Y + 0.88 * TH, u, corners.front, 3, `arm${i}`));
  }
  // The crest of its tall back, wider than the seat, peaked in the middle.
  parts.push(
    wood(
      {
        type: 'poly',
        points: [
          { x: X + 0.01 * TW, y: Y + 0.24 * TH },
          { x: X + 0.01 * TW, y: Y + 0.1 * TH },
          { x: X + 0.35 * TW, y: Y + 0.08 * TH },
          { x: X + 0.5 * TW, y: Y + 0.03 * TH },
          { x: X + 0.65 * TW, y: Y + 0.08 * TH },
          { x: X + 0.99 * TW, y: Y + 0.1 * TH },
          { x: X + 0.99 * TW, y: Y + 0.24 * TH },
        ],
      },
      'back',
      3.5,
      'x',
      'back',
    ),
  );
  for (const x of [0.09, 0.91]) {
    parts.push(...cornerAt(X + x * TW, Y + 0.16 * TH, u, corners.rear, 4, 'back'));
  }
  // A stone set in the crest, the seat's kind of gem.
  parts.push({
    ...ornament(X + 0.5 * TW, Y + 0.15 * TH, 0.045 * u, 'gem', 4.5, 'back'),
    role: 'finial',
    tint: seatJewel(c),
  });
  const layout = {
    u,
    left: X,
    right: X + TW,
    back: {
      left: X + 0.16 * TW,
      right: X + 0.84 * TW,
      rear: Y + 0.09 * TH,
      front: Y + 0.23 * TH,
    },
    arms: [0.03, 0.83].map((x) => ({
      x: X + x * TW,
      w: 0.14 * TW,
      rear: Y + 0.24 * TH,
      front: Y + 0.88 * TH,
    })),
    rear: [0.09, 0.91].map((x) => ({ x: X + x * TW, y: Y + 0.16 * TH })),
    fronts: [0.1, 0.9].map((x) => ({ x: X + x * TW, y: Y + 0.88 * TH })),
    middleTaken: true,
    sidesTaken: false,
  };
  return [...parts, ...decorated(c, layout)];
}

/**
 * The parts of a chair nearly broken (wear 0.8 and over) moved as they lie: its back broken off and pushed aside with
 * all on it, an arm snapped and turned with its knob and ornament, a knob of the other arm fallen next to it, a cushion
 * pushed off its place. A chair less worn keeps them all in place.
 */
function broken(c: Chair, parts: Part[], rand: Random, u: number): Part[] {
  if (c.wear < BROKEN) {
    return parts;
  }
  if (c.kind === 'highSeat' || c.kind === 'throne') {
    return brokenSeat(parts, rand, u);
  }
  const side = rand() < 0.5 ? -1 : 1;
  const arm = rand() < 0.5 ? 0 : 1;
  /** Each group's move, about the middle of its first part. */
  const pivotOf = (group: string) => middleOf(parts.find((p) => p.group === group)!.shape);
  const moves: Record<string, Part['move']> = {
    back: parts.some((p) => p.group === 'back')
      ? {
          dx: side * u * 0.05,
          dy: u * 0.02,
          turn: side * between(rand, 0.12, 0.3),
          pivot: pivotOf('back'),
        }
      : undefined,
  };
  if (parts.some((p) => p.group === `arm${arm}`)) {
    const sign = arm ? 1 : -1;
    moves[`arm${arm}`] = {
      dx: sign * u * 0.02,
      dy: u * 0.04,
      turn: sign * between(rand, 0.2, 0.45),
      pivot: pivotOf(`arm${arm}`),
    };
  }
  const fallen = parts.find((p) => p.material === 'knob' && p.group === `arm${1 - arm}`);
  return parts.map((part) => {
    if (part === fallen) {
      return {
        ...part,
        move: {
          dx: between(rand, -1, 1) * u * 0.06,
          dy: u * 0.05,
          turn: 0,
          pivot: middleOf(part.shape),
        },
      };
    }
    if (part.group && moves[part.group]) {
      return { ...part, move: moves[part.group] };
    }
    if (part.role === 'cushion') {
      return {
        ...part,
        move: {
          dx: between(rand, -1, 1) * u * 0.06,
          dy: between(rand, 0, 1) * u * 0.05,
          turn: between(rand, -0.4, 0.4),
          pivot: middleOf(part.shape),
        },
      };
    }
    return part;
  });
}

/**
 * Draws the chair: each part in turn, the lowest first, casting a little shadow on what is below; wood textured and lit
 * from the top left, cloth as cushions are, finials as balls; then the cracks a worn seat has, and the stuffing showing
 * through torn cloth.
 */
export function drawChair(ctx: CanvasRenderingContext2D, c: Chair): void {
  ctx.save();
  ctx.translate(c.pad ?? 0, c.pad ?? 0);
  drawParts(ctx, c, chairParts(c));
  ctx.restore();
}
