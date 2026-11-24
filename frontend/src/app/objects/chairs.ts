import { Carpet, CarpetPattern, drawCarpet, Fold } from './carpets';
import { Carving, CARVINGS, drawCarving } from './carvings';
import { between, hash, perlin, random, Random } from './noise';
import { channels, rgba, shade } from './object-generator';
import { drawStuffed, Stuffed } from './pillows';
import {
  Corner,
  cornerParts,
  Corners,
  cornersOf,
  jewelOf,
  seatDecoration,
  SeatLayout,
} from './seat-decoration';
import { softInk, withCastShadow } from './realism';
import { Point } from './shapes';
import { BARED, grimeAt, PATCHED, wornColor } from './worn-wood';

/**
 * Chairs seen from above, for maps: a wooden chair, a stool, a high seat (a lord's chair at the table) and a throne.
 * Wooden parts are drawn with a texture of grain running along them (painted, perhaps, the paint chipped the more worn
 * the chair); cushions as the stuffed bags of cloth they are, other cloth (over a seat) as the carpets are. Each part
 * lies at a height: the higher ones are drawn last and cast a little shadow on what is below. Wear goes from neat to
 * broken: scuffs, chipped paint and frayed cloth, then missing slats and cracks, and at the end parts broken off and
 * fallen aside.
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

/** The gold of a gilded trim. */
const GOLD = '#c9a447';
/** A cushion's stuffing, showing where its cloth is torn. */
const STUFFING = '#e3d9c1';
/** The stone of a throne's steps when the throne is gilded or stone. */
const STEP_STONE = '#8e8b84';

/**
 * The chance that a chair whose paint is left to chance is painted: half of the neat ones, falling off exponentially to
 * one in ten of the broken.
 */
export function paintChance(wear: number): number {
  return 0.5 * 0.2 ** wear;
}

/**
 * How the parts of a piece of furniture look, whatever the piece: its picture's size, its wood (or stone, or gilding)
 * and paint, its cloth, and how worn it is. A chair is one, and so is a bed.
 */
export interface PartLook {
  width: number;
  height: number;
  material: string;
  stone: boolean;
  gilt: boolean;
  paint: string | null;
  cloth: string;
  grain: number;
  trim: boolean;
  wear: number;
  seed: number;
  /** How dark and grimy it is, from 0 to 1, when that is not as its wear is. */
  grime?: number;
  /** Whether its cloth parts (a chair's cushion, a seat's cover) are leather rather than cloth. */
  leather?: boolean;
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

/** A shape a part is drawn as, in the picture's pixels. */
export type Shape =
  | { type: 'rect'; x: number; y: number; w: number; h: number; r: number }
  | { type: 'ellipse'; x: number; y: number; rx: number; ry: number }
  | { type: 'poly'; points: Point[] };

/** An ornament's design: a dot, a square, a diamond, a rosette of petals round a boss, a cut gem, or a carving. */
export type Ornament = 'dot' | 'square' | 'diamond' | 'rosette' | 'gem' | Carving;

/**
 * A part of a chair: its shape, what it is made of, how high it lies, which way its grain runs, the group it moves with
 * when the chair breaks, and how it has moved.
 */
export interface Part {
  shape: Shape;
  material: 'wood' | 'cloth' | 'knob' | 'ornament' | 'step' | 'straw' | 'fur';
  /** Which part it is, for wear: the seat, the back, an arm, a finial, a leg, a cushion, a slat, a step. */
  role:
    | 'seat'
    | 'back'
    | 'arm'
    | 'finial'
    | 'leg'
    | 'cushion'
    | 'slat'
    | 'step'
    | 'ornament'
    | 'frame'
    | 'bedding'
    | 'pillow';
  /** How high it lies: the higher, the later it is drawn. */
  level: number;
  /** Along x or y: the way a wooden part's grain runs. */
  along: 'x' | 'y';
  /** The parts that break off together share a group: the back, each arm. */
  group?: string;
  /** For cloth: its color, how much it swells, and whether it is a cloth lying flat rather than a cushion. */
  cloth?: string;
  puff?: number;
  /** An ornament's design, how it is turned and whether it is mirrored, and a gem's color. */
  ornament?: Ornament;
  angle?: number;
  mirrored?: boolean;
  tint?: string;
  /** For a seat's corner: how it is finished. */
  corner?: Corner;
  /** For cloth: a pattern of its own (a blanket's), how rumpled and frayed it is, its grain, and a fringe's color. */
  pattern?: {
    pattern: CarpetPattern;
    color: string;
    borderWidth: number;
    bandInset: number;
    bandWidth: number;
  };
  rumple?: number;
  ragged?: number;
  grain?: number;
  fringe?: string;
  /** For cloth: an animal's pelt, cut as it is (see {@link Carpet.shape}), or a pillow or a rolled-up mat (see pillows.ts). */
  outline?: 'pelt' | 'pillow' | 'roll';
  /** For a roll: its straps (see {@link Stuffed.straps}). */
  straps?: Stuffed['straps'];
  /** For cloth: leather, or not, whatever the rest of the piece's cloth is (see {@link PartLook.leather}). */
  leather?: boolean;
  /** For cloth: how crumpled in deep folds it is, from 0 to 1 (see {@link Carpet.crumple}); for a pillow, how messy. */
  crumple?: number;
  /** For cloth: turned back along a line, in its own box's pixels (see {@link Fold}). */
  fold?: Fold;
  /** For cloth: how thick and fluffy its pile is, from 0 to 1 (see {@link Carpet.pile}). */
  pile?: number;
  /** For straw and fur: its straws or hairs, each from a point to a point, bent at another on the way now and then. */
  strands?: Strand[];
  /** What is left of a part broken off: no gilded line follows its splinters. */
  splintered?: boolean;
  /** Moved and turned about {@code pivot}, as a broken part lies. */
  move?: { dx: number; dy: number; turn: number; pivot: Point };
  /**
   * Seen only within this box of the picture, however it is moved: beyond it, it hangs down out of sight (as a fur
   * folds over a bed's edge).
   */
  clip?: { x: number; y: number; w: number; h: number };
}

/** A straw or a hair: from one end to the other, perhaps bent at a point between, its width in pixels and its shade (-1 to 1). */
export interface Strand {
  from: Point;
  bend: Point | null;
  to: Point;
  width: number;
  shade: number;
  /** Its own color, when it differs from the heap's. */
  color?: string;
  /**
   * How high in its heap it lies, from 0 (the bottom) to 1 (the top): lower straws are darker, and each casts a little
   * shadow on those below it. Left out, all are lit alike.
   */
  height?: number;
}

/** The middle of a shape. */
export function middleOf(shape: Shape): Point {
  const box = boxOf(shape);
  return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
}

/** The box round a shape: its left, top, width and height. */
export function boxOf(shape: Shape): { x: number; y: number; w: number; h: number } {
  if (shape.type === 'rect') {
    return { x: shape.x, y: shape.y, w: shape.w, h: shape.h };
  }
  if (shape.type === 'ellipse') {
    return { x: shape.x - shape.rx, y: shape.y - shape.ry, w: shape.rx * 2, h: shape.ry * 2 };
  }
  const xs = shape.points.map((p) => p.x);
  const ys = shape.points.map((p) => p.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}

/** From how worn a piece of furniture is broken, parts of it moved from their places. */
export const BROKEN = 0.8;

/**
 * How much the picture of a piece of furniture is grown each way, in pixels, for its broken parts to fit: as far as the
 * ones that have moved reach past it, with their shadows; none when they all lie within it.
 */
export function brokenPad(parts: readonly Part[], W: number, H: number): number {
  const reach = Math.max(
    0,
    ...parts
      .filter((part) => part.move && !part.clip)
      .flatMap((part) => rimOf(part).flatMap((p) => [-p.x, -p.y, p.x - W, p.y - H])),
  );
  return reach < 0.5 ? 0 : Math.ceil(reach + 0.05 * Math.min(W, H));
}

/** Points round a part's rim, where it lies: its corners, or points all round an ellipse. */
function rimOf(part: Part): Point[] {
  const { shape, move } = part;
  const box = boxOf(shape);
  const points: Point[] =
    shape.type === 'poly'
      ? shape.points
      : shape.type === 'ellipse'
        ? Array.from({ length: 32 }, (_, i) => ({
            x: shape.x + Math.cos((i / 16) * Math.PI) * shape.rx,
            y: shape.y + Math.sin((i / 16) * Math.PI) * shape.ry,
          }))
        : [
            { x: box.x, y: box.y },
            { x: box.x + box.w, y: box.y },
            { x: box.x + box.w, y: box.y + box.h },
            { x: box.x, y: box.y + box.h },
          ];
  if (!move) {
    return points;
  }
  const cos = Math.cos(move.turn);
  const sin = Math.sin(move.turn);
  return points.map((p) => {
    const x = p.x - move.pivot.x;
    const y = p.y - move.pivot.y;
    return {
      x: move.pivot.x + move.dx + x * cos - y * sin,
      y: move.pivot.y + move.dy + x * sin + y * cos,
    };
  });
}

const rect = (x: number, y: number, w: number, h: number, r: number): Shape => ({
  type: 'rect',
  x,
  y,
  w,
  h,
  r,
});
const circle = (x: number, y: number, r: number): Shape => ({
  type: 'ellipse',
  x,
  y,
  rx: r,
  ry: r,
});

/** A bar from p to q, {@code width} wide, as a four-cornered shape. */
function bar(p: Point, q: Point, width: number): Shape {
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const nx = (-(q.y - p.y) / len) * (width / 2);
  const ny = ((q.x - p.x) / len) * (width / 2);
  return {
    type: 'poly',
    points: [
      { x: p.x + nx, y: p.y + ny },
      { x: q.x + nx, y: q.y + ny },
      { x: q.x - nx, y: q.y - ny },
      { x: p.x - nx, y: p.y - ny },
    ],
  };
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

/** A band along a polyline, {@code width} wide, as one shape. */
function band(line: Point[], width: number): Shape {
  const side = (sign: number) =>
    line.map((p, i) => {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return {
        x: p.x + (-(b.y - a.y) / len) * (width / 2) * sign,
        y: p.y + ((b.x - a.x) / len) * (width / 2) * sign,
      };
    });
  return { type: 'poly', points: [...side(1), ...side(-1).reverse()] };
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
    const sideDesign = designs[Math.floor(rand() * designs.length)];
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

/** What may have become of a seat's back, of an arm, and of a knob. */
type BackDamage = 'whole' | 'askew' | 'off';
type ArmDamage = 'whole' | 'askew' | 'off' | 'missing';
type KnobDamage = 'whole' | 'off' | 'missing';

/** One of the fates, each as likely as its weight says. */
function fate<T extends string>(rand: Random, weights: Record<T, number>): T {
  const all = Object.entries(weights) as [T, number][];
  let left = rand() * all.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of all) {
    left -= weight;
    if (left < 0) {
      return name;
    }
  }
  return all[0][0];
}

/**
 * A high seat or throne nearly broken, each its own way: its back pushed askew or fallen off behind it, or still in
 * place; each arm whole, snapped and turned, fallen off beside the seat, or gone but for a splintered stub; each knob in
 * place, rolled away, or gone, its peg left; what covers the seat pushed aside.
 */
function brokenSeat(parts: Part[], rand: Random, u: number): Part[] {
  const knobs = parts.filter((p) => p.corner);
  let back: BackDamage;
  let arms: ArmDamage[];
  let lost: KnobDamage[];
  do {
    back = fate(rand, { whole: 45, askew: 35, off: 20 });
    arms = [0, 1].map(() => fate(rand, { whole: 38, askew: 22, off: 22, missing: 18 }));
    lost = knobs.map(() => fate(rand, { whole: 58, off: 18, missing: 24 }));
    // Nearly broken: at least two things wrong, and not only with its knobs.
  } while (
    [back, ...arms, ...lost].filter((d) => d !== 'whole').length < 2 ||
    [back, ...arms].every((d) => d === 'whole')
  );
  const firstOf = (group: string) => parts.find((p) => p.group === group)!;
  const pivotOf = (group: string) => middleOf(firstOf(group).shape);
  const side = rand() < 0.5 ? -1 : 1;
  const moves: Record<string, Part['move']> = {};
  if (back !== 'whole') {
    moves['back'] = {
      dx: side * u * (back === 'off' ? between(rand, 0, 0.1) : 0.05),
      dy: back === 'off' ? -u * between(rand, 0.09, 0.14) : u * 0.02,
      turn: side * between(rand, back === 'off' ? 0.05 : 0.1, back === 'off' ? 0.2 : 0.3),
      pivot: pivotOf('back'),
    };
  }
  const stubs: Record<string, Part> = {};
  arms.forEach((damage, i) => {
    const group = `arm${i}`;
    const sign = i ? 1 : -1;
    if (damage === 'askew') {
      moves[group] = {
        dx: sign * u * 0.02,
        dy: u * 0.04,
        turn: sign * between(rand, 0.2, 0.45),
        pivot: pivotOf(group),
      };
    } else if (damage === 'off') {
      moves[group] = {
        dx: sign * u * between(rand, 0.09, 0.13),
        dy: u * between(rand, 0, 0.05),
        turn: between(rand, -0.2, 0.2),
        pivot: pivotOf(group),
      };
    } else if (damage === 'missing') {
      stubs[group] = stubOf(firstOf(group), rand);
    }
  });
  const within = (part: Part, stub: Part) => {
    const box = boxOf(stub.shape);
    const m = middleOf(part.shape);
    return m.y <= box.y + box.h - boxOf(part.shape).h / 2;
  };
  return parts.flatMap((part): Part[] => {
    const group = part.group ?? '';
    const gone = stubs[group];
    const knobAt = knobs.indexOf(part);
    if (knobAt >= 0 && lost[knobAt] === 'off') {
      // Rolled away: what it was on no longer carries it.
      const away = group === 'back' ? -1 : 1;
      return [
        {
          ...part,
          level: 0.5,
          move: {
            dx: between(rand, -1, 1) * u * 0.1,
            dy: away * u * between(rand, 0.06, 0.13),
            turn: 0,
            pivot: middleOf(part.shape),
          },
        },
      ];
    }
    if (gone) {
      return part === firstOf(group)
        ? [gone]
        : part.role === 'ornament' && within(part, gone)
          ? [part]
          : [];
    }
    if (knobAt >= 0 && lost[knobAt] === 'missing') {
      const m = middleOf(part.shape);
      const peg: Part = { ...part, shape: circle(m.x, m.y, boxOf(part.shape).w * 0.19) };
      return [moves[group] ? { ...peg, move: moves[group] } : peg];
    }
    if (part.role === 'ornament' && onLostKnob(part, knobs, lost)) {
      return [];
    }
    if (moves[group]) {
      const off = group.startsWith('arm') && arms[Number(group.slice(3))] === 'off';
      // Fallen off, it lies on the floor, under what stands.
      return [{ ...part, move: moves[group], level: off ? part.level - 2.4 : part.level }];
    }
    if (part.role === 'cushion') {
      return [
        {
          ...part,
          move: {
            dx: between(rand, -1, 1) * u * 0.06,
            dy: between(rand, 0, 1) * u * 0.05,
            turn: between(rand, -0.4, 0.4),
            pivot: middleOf(part.shape),
          },
        },
      ];
    }
    return [part];
  });
}

/** Whether an ornament sits on a knob that is not in its place. */
function onLostKnob(part: Part, knobs: Part[], lost: KnobDamage[]): boolean {
  const m = middleOf(part.shape);
  return knobs.some((knob, i) => {
    const k = middleOf(knob.shape);
    return lost[i] !== 'whole' && Math.hypot(m.x - k.x, m.y - k.y) < boxOf(knob.shape).w * 0.25;
  });
}

/** What is left of an arm broken off: its rear end, splintered. */
function stubOf(arm: Part, rand: Random): Part {
  const box = boxOf(arm.shape);
  const left = box.h * between(rand, 0.22, 0.4);
  const points: Point[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.w, y: box.y },
  ];
  const splinters = 7;
  for (let i = 0; i <= splinters; i++) {
    const long = (i % 2 ? 0.72 : 1) * left + between(rand, -0.06, 0.06) * left;
    points.push({ x: box.x + box.w * (1 - i / splinters), y: box.y + long });
  }
  return { ...arm, shape: { type: 'poly', points }, splintered: true };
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
 * Wood seen from above, RGBA, {@code w} × {@code h}: streaks along the grain ({@code along}), a fine grain over them,
 * dark scuffs and patches of grime the more worn it is; painted, the paint over it, chipped to the wood the more worn. Stone is speckled instead of grained; gilding is wood whose streaks shine.
 */
export function woodPixels(
  w: number,
  h: number,
  c: Pick<Chair, 'material' | 'paint' | 'wear' | 'stone' | 'gilt' | 'seed' | 'grime'>,
  along: 'x' | 'y',
): Uint8ClampedArray {
  const base = channels(c.material);
  const paint = c.paint ? channels(c.paint) : null;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // u along the grain, v across it.
      const u = along === 'x' ? x : y;
      const v = along === 'x' ? y : x;
      const fine = (hash(x, y, c.seed + 3) / 4294967296 - 0.5) * 0.08;
      let tone: number;
      if (c.stone) {
        tone =
          0.9 + perlin(x, y, 9, c.seed + 5) * 0.12 + perlin(x, y, 2.5, c.seed + 7) * 0.08 + fine;
      } else {
        // Streaks: noise stretched along the grain.
        const streak =
          perlin(u * 0.12, v, 2.6, c.seed + 9) * 0.7 + perlin(u * 0.05, v, 7, c.seed + 11) * 0.3;
        tone = (c.gilt ? 0.86 + streak * 0.3 : 0.9 + streak * 0.16) + fine;
      }
      // Scuffs: scratches and rubbed patches, more the more worn.
      const rubbed =
        perlin(x, y, 7, c.seed + 13) > 0.7 - c.wear * 0.6 &&
        hash(x >> 1, y >> 1, c.seed + 17) % 100 < c.wear * 40;
      // Grime darkens paint and wood alike, in the scuffs the most.
      const patch = Math.max(0, perlin(u * 0.5, v, 24, c.seed + 31) + 0.2);
      const grime = grimeAt(c.grime ?? c.wear, patch) - (rubbed ? 0.1 : 0);
      tone *= grime;
      let rgb = base.map((v0) => v0 * tone);
      if (paint) {
        // Chipped where the noise is high; a neat chair has hardly a chip.
        const chip = perlin(x, y, 8, c.seed + 19) * 0.7 + perlin(x, y, 2.5, c.seed + 23) * 0.3;
        if (chip < 0.62 - c.wear * 0.55) {
          const brush = 0.96 + perlin(u * 0.2, v, 3, c.seed + 29) * 0.04 + fine * 0.5;
          rgb = paint.map((p) => p * brush * grime);
        } else {
          // Bared by the paint's chipping, the wood is dirtier than the paint, so no chip makes a piece paler.
          rgb = rgb.map((v0) => v0 * (1 - BARED * (c.grime ?? c.wear)));
        }
      }
      const k = (y * w + x) * 4;
      pixels[k] = rgb[0];
      pixels[k + 1] = rgb[1];
      pixels[k + 2] = rgb[2];
      pixels[k + 3] = 255;
    }
  }
  return pixels;
}

/** Wood textures already made, by what they were made from. */
const textures = new Map<string, OffscreenCanvas>();

/** The piece's wood as a picture of its size, its grain along x or y; null with no offscreen canvas. */
export function woodTexture(c: PartLook, along: 'x' | 'y'): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const w = Math.max(4, Math.round(c.width));
  const h = Math.max(4, Math.round(c.height));
  const key = JSON.stringify([
    c.material,
    c.paint,
    c.wear,
    c.stone,
    c.gilt,
    c.seed,
    c.grime ?? c.wear,
    along,
    w,
    h,
  ]);
  const cached = textures.get(key);
  if (cached) {
    return cached;
  }
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  const image = ctx.createImageData(w, h);
  image.data.set(woodPixels(w, h, c, along));
  ctx.putImageData(image, 0, 0);
  textures.set(key, canvas);
  if (textures.size > 24) {
    textures.delete(textures.keys().next().value!);
  }
  return canvas;
}

function trace(ctx: CanvasRenderingContext2D, shape: Shape): void {
  ctx.beginPath();
  if (shape.type === 'rect') {
    ctx.roundRect(shape.x, shape.y, shape.w, shape.h, Math.min(shape.r, shape.w / 2, shape.h / 2));
  } else if (shape.type === 'ellipse') {
    ctx.ellipse(shape.x, shape.y, shape.rx, shape.ry, 0, 0, Math.PI * 2);
  } else {
    shape.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}

/** The color a wooden part shows where there is no texture: its paint, or its material. */
const surface = (c: PartLook) => c.paint ?? c.material;
/** A color of the piece drawn plain, as dark as the grime makes the rest. */
const grimed = (c: PartLook, color: string) =>
  shade(color, grimeAt(c.grime ?? c.wear, PATCHED) - 1);
const isCarving = (design: Ornament | undefined): design is Carving =>
  CARVINGS.includes(design as Carving);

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

/** A piece as it shows: its wood and paint darker the more worn. */
function wornLook<T extends PartLook>(c: T): T {
  const grime = c.grime ?? c.wear;
  return {
    ...c,
    material: wornColor(c.material, grime),
    paint: c.paint && wornColor(c.paint, grime),
  };
}

/**
 * Draws a piece of furniture's parts: each in turn, the lowest first, casting a little shadow on what is below; wood
 * textured and lit from the top left, cloth as cushions and blankets are, knobs as balls; then the cracks a worn seat or
 * frame has, and on worn cloth stains and the stuffing showing through tears.
 */
export function drawParts(ctx: CanvasRenderingContext2D, look: PartLook, unsorted: Part[]): void {
  const c = wornLook(look);
  const u = Math.min(c.width, c.height);
  const parts = [...unsorted].sort((a, b) => a.level - b.level);
  const textured = { x: woodTexture(c, 'x'), y: woodTexture(c, 'y') };
  const ink = Math.max(0.8, u * 0.012);
  // Stains from a little worn, tears showing the stuffing from more: each drawn just after its cloth.
  const marks = [
    ...(c.wear > 0.4 ? stainsOf(c, parts, u) : []),
    ...(c.wear > 0.6 ? tearsOf(c, parts, u) : []),
  ];
  for (const [index, part] of parts.entries()) {
    const box = boxOf(part.shape);
    const middle = middleOf(part.shape);
    ctx.save();
    if (part.clip) {
      ctx.beginPath();
      ctx.rect(part.clip.x, part.clip.y, part.clip.w, part.clip.h);
      ctx.clip();
    }
    if (part.move) {
      const { pivot, dx, dy, turn } = part.move;
      ctx.translate(pivot.x + dx, pivot.y + dy);
      ctx.rotate(turn);
      ctx.translate(-pivot.x, -pivot.y);
    }
    if (isStuffed(part)) {
      drawStuffed(ctx, stuffedOf(c, part, index));
    } else if (part.material === 'cloth') {
      drawCarpet(ctx, cushionOf(c, part, index), box.x, box.y);
    } else if (part.material === 'ornament') {
      drawOrnament(ctx, part, c, u);
    } else if (part.material === 'step') {
      drawStep(ctx, part.shape, c, u, ink);
    } else if (part.material === 'straw') {
      drawStraws(ctx, part.strands ?? [], part.cloth ?? '#d9be6c');
    } else if (part.material === 'fur') {
      drawHairs(ctx, part.strands ?? [], part.cloth ?? '#8a7a68');
    } else {
      const base = surface(c);
      withCastShadow(ctx, u * (part.level > 1 ? 0.035 : 0.05), () => {
        trace(ctx, part.shape);
        ctx.fillStyle = base;
        ctx.fill();
      });
      const texture = textured[part.along];
      if (texture) {
        ctx.save();
        trace(ctx, part.shape);
        ctx.clip();
        ctx.drawImage(texture, 0, 0, c.width, c.height);
        ctx.restore();
      }
      // Lit from the top left: a ball strongly, a flat part gently.
      const r = Math.max(box.w, box.h);
      const light = ctx.createRadialGradient(
        box.x + box.w * 0.3,
        box.y + box.h * 0.3,
        r * 0.05,
        middle.x,
        middle.y,
        r * (part.material === 'knob' ? 0.6 : 0.9),
      );
      const strength = part.material === 'knob' ? 0.32 : 0.14;
      light.addColorStop(0, `rgba(255, 255, 255, ${strength})`);
      light.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
      light.addColorStop(1, `rgba(0, 0, 0, ${strength + 0.06})`);
      trace(ctx, part.shape);
      ctx.fillStyle = light;
      ctx.fill();
      ctx.strokeStyle = softInk(shade(base, -0.6), 0.55);
      ctx.lineWidth = ink;
      ctx.stroke();
      if (part.corner) {
        drawCornerCuts(ctx, part, base);
      }
      if (
        c.trim &&
        !part.splintered &&
        (part.role === 'back' || part.role === 'arm') &&
        part.shape.type !== 'ellipse'
      ) {
        drawTrim(ctx, part.shape, u);
      }
      if (part.role === 'seat' && c.wear > 0.6) {
        drawCrack(ctx, box, c, u, ink);
      }
    }
    ctx.restore();
    for (const mark of marks) {
      if (mark.on === part) {
        mark.draw(ctx);
      }
    }
  }
}

/** A mark on a cloth (a stain, a tear), drawn just after the cloth, so whatever lies over the cloth covers it. */
interface Mark {
  on: Part;
  draw: (ctx: CanvasRenderingContext2D) => void;
}

/**
 * Stains on worn cloth: soft blots on its larger cloths, more the more worn, multiplied in so they are always darker than
 * the cloth they are on.
 */
function stainsOf(c: PartLook, parts: Part[], u: number): Mark[] {
  const rand = random(c.seed ^ 0x3b9aca07);
  const cloth = parts.filter(
    (p) => p.material === 'cloth' && !p.move && boxOf(p.shape).w * boxOf(p.shape).h > u * u * 0.15,
  );
  const stains = Math.round((c.wear - 0.4) * 8);
  const marks: Mark[] = [];
  for (let i = 0; i < stains && cloth.length > 0; i++) {
    const on = cloth[Math.floor(rand() * cloth.length)];
    const box = boxOf(on.shape);
    const x = box.x + box.w * between(rand, 0.2, 0.8);
    const y = box.y + box.h * between(rand, 0.2, 0.8);
    const r = u * between(rand, 0.04, 0.09);
    const squash = between(rand, 0.6, 1);
    const turn = rand() * Math.PI;
    marks.push({
      on,
      draw: (ctx) => {
        // Multiplied into the cloth, a brownish shade: always darker than the cloth, whatever its color.
        const stain = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
        stain.addColorStop(0, 'rgba(120, 90, 60, 0.55)');
        stain.addColorStop(0.7, 'rgba(120, 90, 60, 0.3)');
        stain.addColorStop(1, 'rgba(120, 90, 60, 0)');
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * squash, turn, 0, Math.PI * 2);
        ctx.fillStyle = stain;
        ctx.fill();
        ctx.restore();
      },
    });
  }
  return marks;
}

/**
 * An ornament carved or set into the wood: a dot or a square, a diamond, or a rosette of petals round a boss; darker
 * than the wood (gold where the chair is trimmed), lit from the top left.
 */
function drawOrnament(ctx: CanvasRenderingContext2D, part: Part, c: PartLook, u: number): void {
  const { x, y, w, h } = boxOf(part.shape);
  const r = w / 2;
  const cx = x + r;
  const cy = y + h / 2;
  // A tint is dirtied as the rest is.
  const color = part.tint
    ? wornColor(part.tint, c.grime ?? c.wear)
    : c.trim
      ? GOLD
      : shade(surface(c), -0.4);
  if (isCarving(part.ornament)) {
    const at = { x: cx, y: cy, w, h, angle: part.angle ?? 0, mirrored: !!part.mirrored };
    drawCarving(ctx, part.ornament, at, grimed(c, surface(c)));
    return;
  }
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = softInk(shade(color, -0.5), 0.6);
  ctx.lineWidth = Math.max(0.6, u * 0.006);
  ctx.beginPath();
  switch (part.ornament) {
    case 'square':
      ctx.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
      break;
    case 'diamond':
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 0.75, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 0.75, cy);
      ctx.closePath();
      break;
    case 'rosette':
      // Eight petals round a boss.
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.moveTo(cx, cy);
        ctx.ellipse(
          cx + Math.cos(a) * r * 0.55,
          cy + Math.sin(a) * r * 0.55,
          r * 0.42,
          r * 0.22,
          a,
          0,
          Math.PI * 2,
        );
      }
      break;
    case 'gem':
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI * 2;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.closePath();
      break;
    default:
      ctx.ellipse(cx, cy, r, r, 0, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.stroke();
  if (part.ornament === 'gem') {
    // Set in wood.
    ctx.lineWidth = Math.max(1, r * 0.3);
    ctx.strokeStyle = c.trim ? GOLD : shade(grimed(c, surface(c)), -0.45);
    ctx.stroke();
    // Its table, cut flat on top, lighter; the facets at its top left catching the light.
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.5, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, 0.22);
    ctx.fill();
  }
  if (part.ornament === 'rosette' || part.ornament === 'diamond') {
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.3, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(color, 0.35);
    ctx.fill();
    ctx.stroke();
  }
  // A glint on its top left.
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.3, cy - r * 0.3, r * 0.25, r * 0.25, 0, 0, Math.PI * 2);
  ctx.fillStyle = rgba(shade(color, 0.6), 0.5);
  ctx.fill();
  ctx.restore();
}

/**
 * Straws, in the order they lie, the lowest first: each a thin stroke with a darker edge, so straws lying across each
 * other stay apart. With a height, each first casts its shadow down to the right onto the straws already below it (never
 * on those over it, which are drawn later), and the lower it lies, the darker it is.
 */
function drawStraws(ctx: CanvasRenderingContext2D, straws: readonly Strand[], color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const trace = (s: Strand, dx = 0, dy = 0) => {
    ctx.beginPath();
    ctx.moveTo(s.from.x + dx, s.from.y + dy);
    if (s.bend) {
      ctx.lineTo(s.bend.x + dx, s.bend.y + dy);
    }
    ctx.lineTo(s.to.x + dx, s.to.y + dy);
  };
  for (const s of straws) {
    const own = s.color ?? color;
    if (s.height !== undefined) {
      // The shadow: further from the straw the lower what it falls on lies.
      const off = 1 + (1 - s.height);
      trace(s, off * 0.7, off);
      ctx.strokeStyle = rgba(shade(own, -0.75), 0.25);
      ctx.lineWidth = s.width + 1.2;
      ctx.stroke();
    }
    // Lower straws are in the shade of those over them.
    const depth = s.height === undefined ? 0 : -0.35 + 0.4 * s.height ** 0.7;
    trace(s);
    ctx.strokeStyle = rgba(shade(own, -0.5 + depth * 0.5), 0.55);
    ctx.lineWidth = s.width + 0.8;
    ctx.stroke();
    trace(s);
    ctx.strokeStyle = shade(own, Math.max(-1, Math.min(1, s.shade * 0.15 + depth)));
    ctx.lineWidth = s.width;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * A pelt's hairs, in the order they lie, the lowest first: each casts its shadow down to the right onto the hairs under
 * it, then is drawn from its root to its middle, and on, finer and lighter, to its tip, which catches the light. The
 * lower a hair lies, the darker it is.
 */
function drawHairs(ctx: CanvasRenderingContext2D, hairs: readonly Strand[], color: string): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const clamp = (t: number) => Math.max(-1, Math.min(1, t));
  for (const s of hairs) {
    const own = s.color ?? color;
    const middle = s.bend ?? { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
    const depth = s.height === undefined ? 0 : -0.4 + 0.45 * s.height ** 0.8;
    const tone = s.shade * 0.15 + depth;
    ctx.beginPath();
    ctx.moveTo(s.from.x + 0.6, s.from.y + 0.8);
    ctx.lineTo(middle.x + 0.6, middle.y + 0.8);
    ctx.lineTo(s.to.x + 0.6, s.to.y + 0.8);
    ctx.strokeStyle = rgba(shade(own, -0.7), 0.15);
    ctx.lineWidth = s.width + 0.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s.from.x, s.from.y);
    ctx.lineTo(middle.x, middle.y);
    ctx.strokeStyle = shade(own, clamp(tone));
    ctx.lineWidth = s.width;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(middle.x, middle.y);
    ctx.lineTo(s.to.x, s.to.y);
    ctx.strokeStyle = shade(own, clamp(tone + 0.1));
    ctx.lineWidth = s.width * 0.6;
    ctx.stroke();
  }
  ctx.restore();
}

/** A step up to a throne, or the dais it stands on: stone, or the throne's wood; its front edge lit, its shadow below. */
function drawStep(
  ctx: CanvasRenderingContext2D,
  shape: Shape,
  c: PartLook,
  u: number,
  ink: number,
): void {
  const color = grimed(
    c,
    c.gilt || c.stone ? wornColor(STEP_STONE, c.grime ?? c.wear) : c.material,
  );
  const box = boxOf(shape);
  withCastShadow(ctx, u * 0.03, () => {
    trace(ctx, shape);
    ctx.fillStyle = color;
    ctx.fill();
  });
  const light = ctx.createLinearGradient(box.x, box.y, box.x + box.w * 0.3, box.y + box.h);
  light.addColorStop(0, 'rgba(255, 255, 255, 0.1)');
  light.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
  trace(ctx, shape);
  ctx.fillStyle = light;
  ctx.fill();
  ctx.strokeStyle = softInk(shade(color, -0.55), 0.55);
  ctx.lineWidth = ink;
  ctx.stroke();
}

/** Whether a cloth part is stuffed (a pillow, a cushion) or rolled up rather than cloth lying flat. */
export function isStuffed(part: Part): boolean {
  return (
    part.material === 'cloth' &&
    (part.outline === 'pillow' ||
      part.outline === 'roll' ||
      (part.role === 'cushion' && (part.puff ?? 0.6) >= 0.3))
  );
}

/** A stuffed part as a pillow or cushion: a trimmed chair's cushion with a gilded cord. */
export function stuffedOf(c: PartLook, part: Part, index: number): Stuffed {
  const box = boxOf(part.shape);
  const pillow = part.role === 'pillow';
  return {
    kind: part.outline === 'roll' ? 'roll' : pillow ? 'pillow' : 'cushion',
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
    turn: part.move?.turn ?? 0,
    round: part.shape.type === 'ellipse',
    corner: part.shape.type === 'rect' ? part.shape.r : 0,
    color: part.cloth ?? c.cloth,
    leather: part.leather ?? (!pillow && !!c.leather),
    grain: part.grain ?? c.grain,
    sacking: pillow && part.grain !== undefined,
    wear: c.wear,
    messiness: part.crumple ?? 0,
    trim: c.trim && !pillow ? GOLD : null,
    straps: part.straps,
    seed: (c.seed + index * 7919) >>> 0,
  };
}

/** A cloth part as a carpet: no fringe, swelling as its part does, frayed and rumpled the more worn the chair. */
export function cushionOf(c: PartLook, part: Part, index: number): Carpet {
  const box = boxOf(part.shape);
  const own = part.pattern;
  // A trimmed chair's cushion has a gilded border; a blanket its own pattern; anything else none.
  const pattern: CarpetPattern =
    own?.pattern ?? (c.trim && part.role === 'cushion' ? 'border' : 'plain');
  // A cloth lying flat (a seat's cloth, a blanket) rumples more than a cushion does.
  const flat = part.puff !== undefined && part.puff < 0.3;
  return {
    round: part.shape.type === 'ellipse',
    shape: part.outline === 'pelt' ? 'pelt' : undefined,
    width: box.w,
    height: box.h,
    main: part.cloth ?? c.cloth,
    pattern,
    patternColor: own?.color ?? GOLD,
    borderWidth: own?.borderWidth ?? 0.05,
    bandInset: own?.bandInset ?? 0.1,
    bandWidth: own?.bandWidth ?? 0.03,
    fringe: part.fringe !== undefined,
    fringeColor: part.fringe ?? c.cloth,
    unevenness: part.rumple ?? (flat ? 0.45 + c.wear * 0.4 : 0.15 + c.wear * 0.5),
    ragged: part.ragged ?? c.wear * 0.5,
    grain: part.grain ?? c.grain,
    leather: part.leather ?? c.leather,
    corner: part.shape.type === 'rect' ? part.shape.r : 0,
    puff: part.puff ?? 0.6,
    crumple: part.crumple,
    fold: part.fold,
    pile: part.pile,
    seed: (c.seed + index * 7919) >>> 0,
  };
}

/** What is cut into a seat's corner: a pyramid's and an octagon's edges, a disc's or block's inner line. */
function drawCornerCuts(ctx: CanvasRenderingContext2D, part: Part, color: string): void {
  const { x, y, w, h } = boxOf(part.shape);
  const m = middleOf(part.shape);
  ctx.save();
  ctx.lineWidth = Math.max(0.6, w * 0.045);
  ctx.strokeStyle = softInk(shade(color, -0.6), 0.6);
  ctx.beginPath();
  if (part.corner === 'pyramid') {
    const inset = w * 0.06;
    for (const [px, py] of [
      [x + inset, y + inset],
      [x + w - inset, y + inset],
      [x + w - inset, y + h - inset],
      [x + inset, y + h - inset],
    ]) {
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(px, py);
    }
  } else if (part.corner === 'octagon' && part.shape.type === 'poly') {
    for (const p of part.shape.points) {
      ctx.moveTo(m.x + (p.x - m.x) * 0.5, m.y + (p.y - m.y) * 0.5);
      ctx.lineTo(p.x, p.y);
    }
    part.shape.points.forEach((p, i) => {
      const at = [m.x + (p.x - m.x) * 0.5, m.y + (p.y - m.y) * 0.5] as const;
      if (i) {
        ctx.lineTo(...at);
      } else {
        ctx.moveTo(...at);
      }
    });
    ctx.closePath();
  } else if (part.corner === 'disc') {
    ctx.ellipse(m.x, m.y, w * 0.32, w * 0.32, 0, 0, Math.PI * 2);
  } else if (part.corner === 'block') {
    ctx.rect(x + w * 0.17, y + h * 0.17, w * 0.66, h * 0.66);
  }
  ctx.stroke();
  ctx.restore();
}

/** A gilded line just inside a part's edge. */
function drawTrim(ctx: CanvasRenderingContext2D, shape: Shape, u: number): void {
  ctx.save();
  const inset = Math.min(u * 0.025, Math.min(boxOf(shape).w, boxOf(shape).h) * 0.18);
  if (shape.type === 'rect') {
    trace(ctx, {
      ...shape,
      x: shape.x + inset,
      y: shape.y + inset,
      w: shape.w - 2 * inset,
      h: shape.h - 2 * inset,
      r: Math.max(0, shape.r - inset),
    });
  } else {
    const m = middleOf(shape);
    const box = boxOf(shape);
    const k = 1 - (2 * inset) / Math.max(box.w, box.h);
    trace(ctx, {
      type: 'poly',
      points: (shape as { points: Point[] }).points.map((p) => ({
        x: m.x + (p.x - m.x) * k,
        y: m.y + (p.y - m.y) * (1 - (2 * inset) / box.h),
      })),
    });
  }
  ctx.strokeStyle = rgba(GOLD, 0.9);
  ctx.lineWidth = Math.max(0.8, u * 0.012);
  ctx.stroke();
  ctx.restore();
}

/** A crack across a worn seat: a dark, jagged line from one side towards the other. */
function drawCrack(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  c: PartLook,
  u: number,
  ink: number,
): void {
  const rand = random(c.seed ^ 0x1f83d9ab);
  const reach = Math.min(1, (c.wear - 0.6) / 0.3);
  const y0 = box.y + box.h * between(rand, 0.3, 0.7);
  ctx.beginPath();
  ctx.moveTo(box.x + box.w * 0.08, y0);
  let y = y0;
  for (let t = 0.15; t <= 0.08 + 0.84 * reach; t += 0.07) {
    y += between(rand, -1, 1) * u * 0.025;
    ctx.lineTo(box.x + box.w * t, Math.max(box.y + 2, Math.min(box.y + box.h - 2, y)));
  }
  ctx.strokeStyle = rgba(shade(surface(c), -0.7), 0.8);
  ctx.lineWidth = Math.max(0.8, ink * 0.9);
  ctx.stroke();
}

/** Stuffing showing through tears in a worn chair's cloth: pale tufts on its cloth parts, more the more worn. */
function tearsOf(c: PartLook, parts: Part[], u: number): Mark[] {
  const rand = random(c.seed ^ 0x7a3c5e91);
  const cloth = parts.filter((p) => p.material === 'cloth' && p.role !== 'finial' && !p.move);
  const tears = Math.round((c.wear - 0.6) * 10);
  const marks: Mark[] = [];
  for (let i = 0; i < tears && cloth.length > 0; i++) {
    const on = cloth[Math.floor(rand() * cloth.length)];
    const box = boxOf(on.shape);
    const x = box.x + box.w * between(rand, 0.25, 0.75);
    const y = box.y + box.h * between(rand, 0.25, 0.75);
    const r = u * between(rand, 0.025, 0.05);
    const squash = between(rand, 0.5, 0.9);
    const turn = rand() * Math.PI;
    marks.push({
      on,
      draw: (ctx) => {
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * squash, turn, 0, Math.PI * 2);
        ctx.fillStyle = STUFFING;
        ctx.fill();
        ctx.strokeStyle = softInk(shade(c.cloth, -0.5), 0.6);
        ctx.lineWidth = Math.max(0.6, u * 0.008);
        ctx.stroke();
      },
    });
  }
  return marks;
}
