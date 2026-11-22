import { CarpetPattern, Fold, foldBack, foldCorner, pastFold, peltInside } from './carpets';
import { boxOf, drawParts, middleOf, Part, PartLook, Shape, Strand } from './chairs';
import { between, perlin, random, Random } from './noise';
import { mixColors, PX_PER_SQUARE, shade } from './object-generator';
import { Point } from './shapes';

/**
 * Beds seen from above, for maps: a single and a double bed, a four-poster, a bunk bed (its top bunk and ladder), a
 * cot, a straw pallet (a heap of straws) and a bedroll. They are drawn as the chairs are (chairs.ts): wooden parts with
 * their grain, cloth parts (mattress, sheet, blanket, pillows) as carpets, each at its height, and a fur as thousands of hairs
 * over its skin; no cloth of a bed has a fringe. Two sliders: how messy the bed is
 * (made, or the blanket rumpled and pulled aside, the pillows askew, the fur slipping) and how worn (scuffed and
 * stained, then torn, and at the end a broken frame).
 */

export type BedKind =
  'singleBed' | 'doubleBed' | 'fourPoster' | 'bunk' | 'cot' | 'pallet' | 'bedroll';

export const BED_KINDS: Record<
  BedKind,
  { label: string; name: string; width: number; length: number }
> = {
  singleBed: { label: 'Single bed', name: 'Bed', width: 1, length: 2 },
  doubleBed: { label: 'Double bed', name: 'Double bed', width: 1.6, length: 2 },
  fourPoster: { label: 'Four-poster', name: 'Four-poster bed', width: 1.8, length: 2.2 },
  bunk: { label: 'Bunk bed', name: 'Bunk bed', width: 1.2, length: 2 },
  cot: { label: 'Cot', name: 'Cot', width: 0.8, length: 1.9 },
  pallet: { label: 'Straw pallet', name: 'Straw pallet', width: 0.9, length: 1.9 },
  bedroll: { label: 'Bedroll', name: 'Bedroll', width: 0.7, length: 1.8 },
};

/**
 * The chance that a bed's blanket, its pattern left to chance, has a pattern: most four-posters' blankets do, hardly
 * any other bed's.
 */
export function bedPatternChance(kind: BedKind): number {
  return kind === 'fourPoster' ? 0.6 : 0.01;
}

/** The kinds with a wooden frame (painted, perhaps). */
export const FRAMED: readonly BedKind[] = ['singleBed', 'doubleBed', 'fourPoster', 'bunk', 'cot'];

/** The pelts a fur throw may be, by their colors: chosen, or by the seed. */
export const FUR_COLORS: Record<string, { label: string; color: string }> = {
  brown: { label: 'Brown', color: '#6b4f36' },
  grey: { label: 'Grey', color: '#8a7a68' },
  cream: { label: 'Cream', color: '#d9d2c4' },
  dark: { label: 'Dark', color: '#3a302a' },
  fox: { label: 'Fox red', color: '#a0622f' },
};
/** The pelts' colors, one of which a fur left to chance is. */
export const FURS = Object.values(FUR_COLORS).map((f) => f.color);

/** The cloths of a bed: a mattress's ticking, linen for sheets and pillows, a pallet's sacking and its straw. */
const TICKING = '#cfc6b0';
const LINEN = '#e6e1d4';
const SACKING = '#a8915f';
const STRAW = '#d9be6c';
/** The tints a straw may lean towards: yellower, paler, browner. */
const STRAW_TINTS = ['#c9a94e', '#e6d590', '#b39858'];
const CANVAS = '#9c8f6e';
const LEATHER = '#5a3e28';
/** A bedroll's mat: an oiled hide. */
const HIDE = '#7a5a3c';

/** A bed as drawn: how it looks (its wood and cloth), its kind, bedding, and how messy and worn it is. */
export interface Bed extends PartLook {
  kind: BedKind;
  /** The blanket's pattern. */
  pattern: CarpetPattern;
  patternColor: string;
  borderWidth: number;
  bandInset: number;
  bandWidth: number;
  /** How many pillows (0 to 2). */
  pillows: number;
  /** Whether it has a blanket. */
  blanket: boolean;
  /**
   * Whether the sheet is turned down over the blanket's top edge (and lies under all). With no blanket, a framed bed's
   * sheet lies over its mattress whatever this is.
   */
  sheet: boolean;
  /** A fur throw across the foot, and its pelt. */
  fur: boolean;
  furColor: string;
  /** How long its hairs are, from 0 (short and sleek) to 1 (long and shaggy). */
  furLength: number;
  /** How large the pelt is, from 1 (as it lies on the foot half) to 2.4 (as much longer and wider, room allowing). */
  furSize: number;
  /** How much its picture is grown each way past the bed, for a fur reaching past it (see furPad), in pixels. */
  pad?: number;
  /** How thick and fluffy the blanket's pile is, from 0 (a flat weave) to 1 (thick wool). */
  pile?: number;
  /** A four-poster's canopy frame between its posts. */
  canopy: boolean;
  /** From made (0) to messy (1). */
  messiness: number;
}

/** The sleeping area of a straw pallet and of a bedroll, as shares of their bed's size. */
const PALLET_AREA = { x: 0.1, y: 0.08, w: 0.8, h: 0.84 };
const BEDROLL_AREA = { x: 0.1, y: 0.13, w: 0.8, h: 0.85 };
const shareOf = (a: typeof PALLET_AREA, W: number, H: number) => ({
  x: a.x * W,
  y: a.y * H,
  w: a.w * W,
  h: a.h * H,
});

/** How much larger a fur may be made than as it lies on the foot half: 2.4 times as long and wide. */
export const FUR_LARGEST = 2.4;
/** How far past a framed bed's edge a fur may reach, hairs and all: a fifteenth of a square. */
export const FUR_OVER = PX_PER_SQUARE / 15;
/** Where a pallet's or a bedroll's fur lies, down its area. */
const FUR_DOWN = 0.6;

/**
 * The outline of a pelt of half sizes hw and hh round its middle: its furthest point along each of many rays (a little
 * past it rather than short of it).
 */
export function peltOutline(hw: number, hh: number): Point[] {
  const far = Math.hypot(hw, hh);
  const step = Math.max(hw, hh) / 60;
  return Array.from({ length: 180 }, (_, i) => {
    const t = (i / 180) * Math.PI * 2;
    let r = far;
    while (r > 0 && peltInside(Math.cos(t) * r, Math.sin(t) * r, hw, hh) <= 0) {
      r -= step;
    }
    r = Math.min(far, r + step);
    return { x: Math.cos(t) * r, y: Math.sin(t) * r };
  });
}

/**
 * How much a bed's picture is grown each way, in pixels, for a fur reaching past the bed: on a framed bed as far as it
 * may reach ({@link FUR_OVER}); on a straw pallet or a bedroll as far as the largest pelt of its size could reach,
 * turned any way and slipped as far as a messy bed slips it; none without a fur.
 */
export function furPad(
  kind: BedKind,
  W: number,
  H: number,
  fur: boolean,
  furSize: number,
  furLength: number,
): number {
  if (!fur) {
    return 0;
  }
  if (FRAMED.includes(kind)) {
    return FUR_OVER;
  }
  const area = shareOf(kind === 'pallet' ? PALLET_AREA : BEDROLL_AREA, W, H);
  const size = Math.max(1, Math.min(FUR_LARGEST, furSize));
  const w = area.w * 0.95;
  const h = Math.min(area.h * 0.55, w * 1.3);
  const r =
    Math.max(...peltOutline((w * size) / 2, (h * size) / 2).map((p) => Math.hypot(p.x, p.y))) +
    hairLength(furLength) * 1.25;
  const cy = area.y + area.h * FUR_DOWN;
  return Math.ceil(Math.max(0, r + area.w * 0.1 + 0.1 * W - W / 2, r + 0.06 * H + cy - H, r - cy));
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

/** A bar from p to q, {@code width} wide. */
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

const wood = (
  shape: Shape,
  role: Part['role'],
  level: number,
  along: 'x' | 'y',
  group?: string,
): Part => ({
  shape,
  material: 'wood',
  role,
  level,
  along,
  group,
});
const post = (x: number, y: number, r: number, level: number, group: string): Part => ({
  shape: circle(x, y, r),
  material: 'knob',
  role: 'finial',
  level,
  along: 'x',
  group,
});
/** 0 up to {@code a}, 1 from {@code b}, and a smooth step between. */
const step = (a: number, b: number, t: number) => {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const cloth = (
  shape: Shape,
  role: Part['role'],
  level: number,
  color: string,
  puff: number,
  more: Partial<Part> = {},
): Part => ({ shape, material: 'cloth', role, level, along: 'x', cloth: color, puff, ...more });

/**
 * The bed's parts, laid out for its kind within its picture (its head at the top), messy and worn as it is: the
 * bedding pulled about the messier it is, and when nearly broken, its headboard, footboard, a post or the canopy
 * broken off and lying aside.
 */
export function bedParts(b: Bed): Part[] {
  const W = b.width;
  const H = b.height;
  const u = Math.min(W, H);
  const rand = random(b.seed ^ 0x2f6b3d17);
  const m = b.messiness;
  const parts: Part[] = [];
  // Every move the bedding makes comes from the same numbers whatever the messiness, so the slider moves it smoothly.
  const swing = () => ({ side: between(rand, -1, 1), down: rand(), turn: between(rand, -1, 1) });
  const blanketSwing = swing();
  const pillowSwings = [swing(), swing()];
  const furSwing = swing();

  /** The bed's sleeping area: inside its frame, or the whole of a framed-less bed. */
  let area: { x: number; y: number; w: number; h: number };
  switch (b.kind) {
    case 'cot': {
      // Two poles along its sides, bars across its ends, canvas slung between.
      for (const [i, x] of [0.06 * W, 0.94 * W].entries()) {
        parts.push(
          wood(
            bar({ x, y: 0.01 * H }, { x, y: 0.99 * H }, 0.07 * W),
            'frame',
            2.6,
            'y',
            `pole${i}`,
          ),
        );
      }
      for (const y of [0.04 * H, 0.96 * H]) {
        parts.push(wood(bar({ x: 0.03 * W, y }, { x: 0.97 * W, y }, 0.04 * H), 'frame', 2.5, 'x'));
      }
      area = { x: 0.1 * W, y: 0.05 * H, w: 0.8 * W, h: 0.9 * H };
      parts.push(
        cloth(rect(area.x, area.y, area.w, area.h, 0.02 * u), 'bedding', 0.5, CANVAS, 0.05, {
          rumple: 0.3,
        }),
      );
      break;
    }
    case 'pallet': {
      // A heap of straw: many straws lying every way, some reaching out past the heap.
      area = shareOf(PALLET_AREA, W, H);
      parts.push({
        shape: rect(area.x, area.y, area.w, area.h, 0),
        material: 'straw',
        role: 'bedding',
        level: 0.5,
        along: 'x',
        cloth: STRAW,
        strands: strawHeap(area, W, H, b.seed),
      });
      break;
    }
    case 'bedroll': {
      // A thin mat of oiled leather, rolled at its head, two leather straps round the roll.
      area = shareOf(BEDROLL_AREA, W, H);
      parts.push(
        cloth(rect(area.x, area.y, area.w, area.h, 0.04 * u), 'bedding', 0.5, HIDE, 0.05, {
          rumple: 0.4,
          leather: true,
          grain: 0.5,
        }),
      );
      parts.push(
        cloth(rect(0.05 * W, 0.02 * H, 0.9 * W, 0.13 * H, 0.06 * u), 'pillow', 3, b.cloth, 1, {
          rumple: 0.2,
        }),
      );
      for (const x of [0.28 * W, 0.68 * W]) {
        parts.push({
          shape: rect(x, 0.015 * H, 0.05 * W, 0.14 * H, 0.01 * u),
          material: 'cloth',
          role: 'bedding',
          level: 3.2,
          along: 'x',
          cloth: LEATHER,
          puff: 0.2,
          grain: 0.2,
          leather: true,
        });
      }
      break;
    }
    default: {
      // A wooden frame, its headboard and footboard; a bunk bed leaves room on the right for its ladder.
      const fw = b.kind === 'bunk' ? 0.84 * W : W;
      parts.push(
        wood(rect(0.01 * W, 0.02 * H, fw - 0.02 * W, 0.96 * H, 0.02 * u), 'frame', 0.2, 'y'),
      );
      area = { x: 0.06 * W, y: 0.07 * H, w: fw - 0.12 * W, h: 0.88 * H };
      parts.push(
        cloth(rect(area.x, area.y, area.w, area.h, 0.04 * u), 'bedding', 0.5, TICKING, 0.25, {
          rumple: 0.2,
        }),
      );
      parts.push(wood(rect(0, 0, fw, 0.07 * H, 0.02 * u), 'back', 3.4, 'x', 'head'));
      parts.push(wood(rect(0, 0.95 * H, fw, 0.05 * H, 0.015 * u), 'back', 3.3, 'x', 'foot'));
      if (b.kind === 'fourPoster') {
        const r = 0.055 * u;
        const corners: [number, number, string][] = [
          [r, r, 'head'],
          [fw - r, r, 'head'],
          [r, H - r, 'foot'],
          [fw - r, H - r, 'foot'],
        ];
        for (const [x, y, group] of corners) {
          parts.push(post(x, y, r, 3.6, group));
        }
        if (b.canopy) {
          // The canopy's frame from post to post, above everything.
          const t = 0.025 * u;
          parts.push(wood(bar({ x: r, y: r }, { x: fw - r, y: r }, t), 'frame', 4, 'x', 'canopy'));
          parts.push(
            wood(bar({ x: r, y: H - r }, { x: fw - r, y: H - r }, t), 'frame', 4, 'x', 'canopy'),
          );
          parts.push(wood(bar({ x: r, y: r }, { x: r, y: H - r }, t), 'frame', 4, 'y', 'canopy'));
          parts.push(
            wood(bar({ x: fw - r, y: r }, { x: fw - r, y: H - r }, t), 'frame', 4, 'y', 'canopy'),
          );
        }
      }
      if (b.kind === 'bunk') {
        // The top bunk's guard rail along its left side, and the ladder up on its right.
        parts.push(
          wood(rect(0.015 * W, 0.08 * H, 0.05 * W, 0.55 * H, 0.01 * u), 'frame', 3, 'y', 'rail'),
        );
        const x0 = 0.86 * W;
        const x1 = 0.98 * W;
        for (const x of [x0, x1]) {
          parts.push(
            wood(
              bar({ x, y: 0.3 * H }, { x, y: 0.72 * H }, 0.025 * W),
              'frame',
              2.2,
              'y',
              'ladder',
            ),
          );
        }
        for (let y = 0.34 * H; y < 0.7 * H; y += 0.075 * H) {
          if (rand() < b.wear * 0.5) {
            continue; // a rung gone
          }
          parts.push(wood(bar({ x: x0, y }, { x: x1, y }, 0.018 * H), 'slat', 2.1, 'x', 'ladder'));
        }
      }
    }
  }

  // The bedding: a sheet under all, the blanket over the lower part (if it has one), the sheet turned down over its
  // top, pillows at the head and a fur across the foot; pulled about and crumpled the messier the bed (the blanket
  // most, from a little messy; the linen wrinkled less).
  const framed = !['pallet', 'bedroll'].includes(b.kind);
  const crumpled = step(0.15, 1, m);
  if (framed && (b.sheet || !b.blanket)) {
    parts.push(
      cloth(
        rect(area.x + 0.01 * W, area.y, area.w - 0.02 * W, area.h, 0.03 * u),
        'bedding',
        1,
        LINEN,
        0.1,
        { crumple: 0.35 * m },
      ),
    );
  }
  const top =
    area.y + area.h * (b.kind === 'bedroll' ? 0.18 : 0.3) + m * area.h * 0.1 * blanketSwing.down;
  const overhang = framed && b.kind !== 'cot' ? 0.03 * W : 0;
  const blanketBox = {
    x: area.x - overhang,
    y: top,
    w: area.w + 2 * overhang,
    h: area.y + area.h - top + (b.kind === 'bedroll' ? 0 : 0.01 * H),
  };
  const moved = (
    swingOf: { side: number; down: number; turn: number },
    box: { x: number; y: number; w: number; h: number },
    reach: number,
  ) =>
    m > 0.05
      ? withinPicture(
          {
            dx: swingOf.side * m * reach * W,
            dy: swingOf.down * m * reach * 0.6 * H,
            turn: swingOf.turn * m * 0.3,
            pivot: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
          },
          box,
          W,
          H,
        )
      : undefined;
  const blanketMove = moved(blanketSwing, blanketBox, 0.12);
  // From a little past half messy, a top corner of the blanket thrown back towards the foot, the more of it the messier;
  // the top sheet, turned down over the blanket, thrown back with it, its underside up. Its own numbers, so the rest of
  // the bedding lies as it would without it.
  // As far as it is thrown at the messiest (kept within the blanket's picture), and as much of that as the bed is messy.
  const throwing = random(b.seed ^ 0x6c8e9cf5);
  const thrownCorner = throwing() < 0.5 ? 0 : 1;
  const thrownShare = between(throwing, 0.75, 1);
  const thrownTilt = between(throwing, -0.25, 0.25);
  // Fitted to the blanket at its shortest (the messiest pulls it furthest down), so it fits it however messy.
  const shortest = blanketBox.h - (1 - m) * area.h * 0.1 * blanketSwing.down;
  const throwOf = (reach: number) =>
    foldCorner(thrownCorner, reach, thrownTilt, blanketBox.w, shortest);
  // Only the top corner: less of it on a short blanket, where its line would reach past a corner of the foot.
  let reach = thrownShare * blanketBox.w;
  let furthest = throwOf(reach);
  const pastFoot = (f: Fold) =>
    Math.max(pastFold(f, 0, shortest), pastFold(f, blanketBox.w, shortest)) > 0;
  while (reach > 1 && pastFoot(furthest)) {
    reach *= 0.9;
    furthest = throwOf(reach);
  }
  const thrownMost = Math.max(pastFold(furthest, 0, 0), pastFold(furthest, blanketBox.w, 0));
  const thrown = step(0.35, 1, m) * thrownMost;
  const blanketFold: Fold | undefined =
    thrown > 0
      ? {
          ...foldBack(furthest, thrownMost - thrown),
          underside: b.sheet && framed ? LINEN : undefined,
        }
      : undefined;
  if (b.blanket) {
    parts.push(
      cloth(
        rect(blanketBox.x, blanketBox.y, blanketBox.w, blanketBox.h, 0.03 * u),
        'bedding',
        2,
        b.cloth,
        0.12,
        {
          rumple: 0.25 + 0.6 * m,
          crumple: crumpled,
          fold: blanketFold,
          pile: b.pile || undefined,
          pattern: {
            pattern: b.pattern,
            color: b.patternColor,
            borderWidth: b.borderWidth,
            bandInset: b.bandInset,
            bandWidth: b.bandWidth,
          },
          group: 'blanket',
          move: blanketMove,
        },
      ),
    );
  }
  if (b.blanket && b.sheet && framed) {
    parts.push(
      cloth(
        rect(blanketBox.x, blanketBox.y - 0.015 * H, blanketBox.w, 0.07 * H, 0.02 * u),
        'bedding',
        2.2,
        LINEN,
        0.15,
        {
          rumple: 0.2 + 0.5 * m,
          crumple: 0.3 * crumpled,
          // Its corner thrown back with the blanket's, under the blanket's flap; in its own box, a little higher.
          fold: blanketFold && {
            x: blanketFold.x,
            y: blanketFold.y + 0.015 * H,
            angle: blanketFold.angle,
            hidden: true,
          },
          group: 'blanket',
          move: blanketMove,
        },
      ),
    );
  }
  const pillows = b.kind === 'bedroll' ? 0 : Math.max(0, Math.min(2, Math.round(b.pillows)));
  const wide = area.w > 1.2 * 140;
  for (let i = 0; i < pillows; i++) {
    const pw = wide ? area.w * 0.42 : area.w * 0.78;
    const px = wide ? area.x + area.w * (i === 0 ? 0.05 : 0.53) : area.x + area.w * 0.11;
    // On a narrow bed a second pillow lies on the first, a little lower.
    const py = area.y + 0.015 * H + (wide ? 0 : i * 0.035 * H);
    const box = { x: px, y: py, w: pw, h: area.h * 0.19 };
    const swingOf = pillowSwings[i];
    const linen = b.kind === 'pallet' ? SACKING : LINEN;
    parts.push(
      cloth(rect(box.x, box.y, box.w, box.h, 0.02 * u), 'pillow', 2.6 + i * 0.1, linen, 1, {
        // A pillow's shape: its sides drawn in, its corners pointed, a seam a little inside its edge.
        outline: 'pillow',
        pattern: {
          pattern: 'band',
          color: shade(linen, -0.12),
          borderWidth: 0.05,
          bandInset: 0.08,
          bandWidth: 0.018,
        },
        ragged: 0,
        rumple: 0.2 + 0.4 * m,
        crumple: 0.2 * m,
        // Sacking is coarse; linen smooth, as all a bed's linen is.
        grain: b.kind === 'pallet' ? 0.6 : undefined,
        move:
          m > 0.05
            ? {
                dx: swingOf.side * m * 0.08 * W,
                dy: swingOf.down * m * 0.05 * H,
                turn: swingOf.turn * m * 0.5,
                pivot: { x: box.x + box.w / 2, y: box.y + box.h / 2 },
              }
            : undefined,
      }),
    );
  }
  if (b.fur) {
    // A pelt laid anywhere on the foot half of the bed, turned any way, its neck pointing wherever; its hairs reach a
    // little past it. On a framed bed it may reach over the frame and past the bed's edge by a little (FUR_OVER), as
    // far as its own shape (not its box) reaches turned as it lies: a larger one turns to lie along the bed where it
    // would not fit, and is made smaller where it still would not. A pallet's or a bedroll's lies as it falls, the
    // picture grown to hold it (see furPad).
    const place = random(b.seed ^ 0x51f15e3d);
    // How far past its pelt a hair may reach.
    const reach = hairLength(b.furLength) * 1.25;
    const size = Math.max(1, Math.min(FUR_LARGEST, b.furSize));
    const grow = size - 1;
    let w = area.w * between(place, 0.7, 0.95);
    let h = Math.min(area.h * 0.55, w * 1.3);
    w *= size;
    h *= size;
    const turned = between(place, -1, 1) * Math.PI;
    const limited = framed;
    const over = FUR_OVER;
    const outline = peltOutline(w / 2, h / 2);
    // How far it reaches each way from its middle, turned so, at its full size (hairs aside).
    const extent = (angle: number) => {
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const xs = outline.map((p) => p.x * cos - p.y * sin);
      const ys = outline.map((p) => p.x * sin + p.y * cos);
      return {
        left: -Math.min(...xs),
        right: Math.max(...xs),
        top: -Math.min(...ys),
        bottom: Math.max(...ys),
      };
    };
    // How much of its size fits on the bed and a little past it, turned so.
    const fitsAt = (angle: number) => {
      if (!limited) {
        return 1;
      }
      const e = extent(angle);
      return Math.min(
        1,
        (W + 2 * over - 2 * reach) / (e.left + e.right),
        (H + 2 * over - 2 * reach) / (e.top + e.bottom),
      );
    };
    // Turned towards lying along the bed (or across it, if that fits better), as far as its size lets it.
    let lying = turned;
    if (grow > 0 && fitsAt(turned) < 1) {
      const along = Math.round(turned / Math.PI) * Math.PI;
      const across = (Math.round(turned / Math.PI - 0.5) + 0.5) * Math.PI;
      const toward = fitsAt(along) >= fitsAt(across) ? along : across;
      let best = turned;
      for (let t = 0.25; t <= grow + 1e-9; t += 0.25) {
        const angle = turned + (toward - turned) * Math.min(1, t);
        if (fitsAt(angle) > fitsAt(best)) {
          best = angle;
        }
        if (fitsAt(angle) >= 1) {
          break;
        }
      }
      lying = best;
    }
    const fits = fitsAt(lying);
    w *= fits;
    h *= fits;
    // Its turned reach each way, hairs and all.
    const e = extent(lying);
    const left = e.left * fits + reach;
    const right = e.right * fits + reach;
    const top = e.top * fits + reach;
    const bottom = e.bottom * fits + reach;
    let cx: number;
    let cy: number;
    if (limited) {
      // Anywhere across the bed, and its middle on the foot half (or as far down as it can be).
      const lo = -over + left;
      const hi = W + over - right;
      cx = (lo + hi) / 2 + Math.max(0, (hi - lo) / 2) * (2 * place() - 1);
      const lowest = H + over - bottom;
      const highest = Math.min(lowest, Math.max(-over + top, area.y + area.h * 0.55));
      cy = highest + (lowest - highest) * place();
    } else {
      cx = area.x + area.w / 2 + area.w * 0.1 * (2 * place() - 1);
      cy = area.y + area.h * FUR_DOWN;
    }
    const box = { x: cx - w / 2, y: cy - h / 2, w, h };
    // Slipping the messier the bed: on a framed bed no further than it may reach.
    const swung =
      m > 0.05
        ? {
            dx: furSwing.side * m * 0.1 * W,
            dy: furSwing.down * m * 0.1 * 0.6 * H,
            turn: furSwing.turn * m * 0.3,
            pivot: { x: cx, y: cy },
          }
        : undefined;
    const slip =
      swung && limited
        ? withinPicture(
            swung,
            { x: cx - left + over, y: cy - top + over, w: left + right, h: top + bottom },
            W + 2 * over,
            H + 2 * over,
          )
        : swung;
    const move = {
      dx: slip?.dx ?? 0,
      dy: slip?.dy ?? 0,
      turn: lying + (slip?.turn ?? 0),
      pivot: { x: cx, y: cy },
    };
    // The skin and the fur's dark undercoat, then the hairs over it.
    parts.push(
      cloth(
        rect(box.x, box.y, box.w, box.h, 0),
        'bedding',
        2.5,
        shade(b.furColor, -0.2 - 0.15 * b.furLength),
        0.35,
        {
          outline: 'pelt',
          grain: 0.3,
          ragged: 0.3,
          rumple: 0.3,
          move,
        },
      ),
      {
        shape: rect(box.x, box.y, box.w, box.h, 0),
        material: 'fur',
        role: 'bedding',
        level: 2.6,
        along: 'x',
        cloth: b.furColor,
        strands: peltHairs(box, b.furColor, b.furLength, b.wear, m, b.seed),
        move: { ...move },
      },
    );
  }
  return brokenBed(b, parts, rand, u);
}

/**
 * A move of a cloth that keeps it within the picture, so a messy blanket is pulled about but never cut off at the
 * picture's edge: turned less where turned it would reach past an edge, then slid no further than there is room.
 */
export function withinPicture(
  move: { dx: number; dy: number; turn: number; pivot: Point },
  box: { x: number; y: number; w: number; h: number },
  W: number,
  H: number,
): { dx: number; dy: number; turn: number; pivot: Point } {
  // How far past its own box a turned box reaches, across and down.
  const reach = (turn: number) => ({
    x: (box.w / 2) * Math.abs(Math.cos(turn)) + (box.h / 2) * Math.abs(Math.sin(turn)) - box.w / 2,
    y: (box.w / 2) * Math.abs(Math.sin(turn)) + (box.h / 2) * Math.abs(Math.cos(turn)) - box.h / 2,
  });
  const room = { x: Math.min(box.x, W - box.x - box.w), y: Math.min(box.y, H - box.y - box.h) };
  let turn = move.turn;
  for (let i = 0; i < 8 && (reach(turn).x > room.x || reach(turn).y > room.y); i++) {
    turn /= 2;
  }
  const r = reach(turn);
  const clamp = (v: number, lo: number, hi: number) =>
    lo > hi ? 0 : Math.max(lo, Math.min(hi, v));
  return {
    ...move,
    turn,
    dx: clamp(move.dx, -(box.x - r.x), W - box.x - box.w - r.x),
    dy: clamp(move.dy, -(box.y - r.y), H - box.y - box.h - r.y),
  };
}

/**
 * The parts of a bed nearly broken (wear 0.8 and over) moved as they lie: its headboard cracked off and turned, its
 * footboard fallen, a four-poster's foot post and canopy down, a bunk's ladder askew, a cot's pole snapped. A bed less
 * worn keeps them in place.
 */
function brokenBed(b: Bed, parts: Part[], rand: Random, u: number): Part[] {
  if (b.wear < 0.8) {
    return parts;
  }
  const side = rand() < 0.5 ? -1 : 1;
  const pivotOf = (group: string) => middleOf(parts.find((p) => p.group === group)!.shape);
  const moves: Record<string, Part['move']> = {};
  const add = (group: string, dx: number, dy: number, turn: number) => {
    if (parts.some((p) => p.group === group)) {
      moves[group] = { dx: dx * u, dy: dy * u, turn, pivot: pivotOf(group) };
    }
  };
  add('head', side * 0.03, 0.02, side * between(rand, 0.06, 0.14));
  add('foot', -side * 0.04, -0.03, -side * between(rand, 0.08, 0.2));
  add('canopy', side * 0.05, 0.04, side * between(rand, 0.05, 0.12));
  add('ladder', 0, 0.04, between(rand, 0.1, 0.25));
  add('rail', -0.02, 0.03, -between(rand, 0.1, 0.25));
  add(`pole${rand() < 0.5 ? 0 : 1}`, side * 0.03, 0.02, side * between(rand, 0.05, 0.12));
  return parts.map((part) =>
    part.group && moves[part.group] ? { ...part, move: moves[part.group] } : part,
  );
}

/**
 * A pelt's hairs at their longest, a little over a twentieth of a square, and their shortest, a third of that; at their
 * longest about one for every 3.5 square pixels of the pelt, more the shorter they are, so short fur covers it too.
 */
const HAIR_LONGEST = 0.055 * PX_PER_SQUARE;
const HAIR_SHORTEST = HAIR_LONGEST / 3;
const HAIRS_PER_PIXEL = 1 / 3.5;

/** How long a pelt's hairs are, at a fur length from 0 (short) to 1 (long). */
export const hairLength = (furLength: number) =>
  HAIR_SHORTEST + (HAIR_LONGEST - HAIR_SHORTEST) * Math.max(0, Math.min(1, furLength));

/**
 * The hairs of a pelt laid flat in the box, its neck at the top, as long as the fur length says (see
 * {@link hairLength}): each rooted in the pelt and lying as an animal's coat lies, from the neck down the back, out over the flanks and along the legs, parted along the spine; at the rim they
 * turn outwards, so the pelt's edge is soft and shaggy. Each is bent a little at its middle, neighbours alike, so the
 * hairs curl in locks; neighbours are alike in shade too, in tufts, and the pelt is lit from the top left. The messier
 * the bed, the more the coat is ruffled; the more worn, the thinner it is, bald in patches at the end. The hairs lie in
 * the order they come, the first lowest; those at the rim lie lower.
 */
export function peltHairs(
  box: { x: number; y: number; w: number; h: number },
  color: string,
  furLength: number,
  wear: number,
  messiness: number,
  seed: number,
): Strand[] {
  const rand = random(seed ^ 0x2545f491);
  const longest = hairLength(furLength);
  // Shorter hairs, more of them, to cover the pelt still.
  const thicker = Math.min(2.5, (HAIR_LONGEST / longest) ** 0.75);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const hw = box.w / 2;
  const hh = box.h / 2;
  const depthOf = (x: number, y: number) => peltInside(x - cx, y - cy, hw, hh);
  const tints = [shade(color, 0.3), shade(color, -0.25)];
  const bald = Math.max(0, (wear - 0.35) / 0.65);
  const attempts = Math.round(box.w * box.h * HAIRS_PER_PIXEL * thicker * (1 - 0.3 * wear));
  const hairs: Strand[] = [];
  for (let i = 0; i < attempts; i++) {
    const x = box.x + rand() * box.w;
    const y = box.y + rand() * box.h;
    const length = longest * between(rand, 0.75, 1.25);
    const width = between(rand, 0.8, 1.3);
    const jitter = between(rand, -1, 1);
    const tint = tints[Math.floor(rand() * tints.length)];
    const mix = between(rand, 0, 0.5);
    const depth = depthOf(x, y);
    if (depth < 0.5 || (bald > 0 && perlin(x, y, 16, seed + 11) < -0.8 + bald * 0.8)) {
      continue;
    }
    // The coat's flow: down the back, out over the flanks, parted along a spine not quite straight.
    const lx = (x - cx) / hw + perlin(cx, y, 30, seed + 29) * 0.12;
    let fx = lx * 1.3;
    let fy = 0.8;
    // At the rim, outwards across the pelt's edge, where the coat flows that way (over the flanks, the legs and the
    // rump), hardly at all where it flows the other way (at the neck).
    const rim = 1 - Math.min(1, depth / (longest * 1.2));
    if (rim > 0) {
      const gx = depthOf(x - 1, y) - depthOf(x + 1, y);
      const gy = depthOf(x, y - 1) - depthOf(x, y + 1);
      const g = Math.hypot(gx, gy) || 1;
      const f = Math.hypot(fx, fy);
      const along = Math.max(0, (fx * gx + fy * gy) / (f * g));
      const out = rim * 0.7 * (0.3 + 0.7 * along);
      fx = (fx / f) * (1 - out) + (gx / g) * out;
      fy = (fy / f) * (1 - out) + (gy / g) * out;
    }
    const angle =
      Math.atan2(fy, fx) +
      perlin(x, y, 22, seed + 13) * (0.3 + 1.1 * messiness) +
      perlin(x, y, 7, seed + 17) * 0.25;
    const curl = perlin(x, y, 10, seed + 19) * 0.7 + jitter * 0.15;
    const bend = { x: x + Math.cos(angle) * length * 0.5, y: y + Math.sin(angle) * length * 0.5 };
    const to = {
      x: bend.x + Math.cos(angle + curl) * length * 0.5,
      y: bend.y + Math.sin(angle + curl) * length * 0.5,
    };
    // Lighter in tufts and towards the top left, a little each its own.
    const lit = -(lx * 0.55 + ((y - cy) / hh) * 0.65) * 0.6;
    hairs.push({
      from: { x, y },
      bend,
      to,
      width,
      shade: Math.max(-1, Math.min(1, perlin(x, y, 9, seed + 23) * 0.8 + lit + jitter * 0.2)),
      color: mixColors(color, tint, mix),
      height: Math.max(0, Math.min(1, i / attempts - rim * 0.3)),
    });
  }
  return hairs;
}

/** The straws of a heap: about one for every 30 square pixels of it. */
const STRAWS_PER_PIXEL = 1 / 30;

/**
 * A heap of straw over the area: each straw from a point at random inside it, lying a way at random, between a fifth and
 * a quarter of a square long, so some reach out past the heap; a straw that would leave the picture lies the other way.
 * Now and then one is bent, somewhere between 30 and 70% of its length. The straws lie in the order they come, the
 * first at the bottom: each one's height in the heap is how late it comes, less near the heap's edge.
 */
export function strawHeap(
  area: { x: number; y: number; w: number; h: number },
  W: number,
  H: number,
  seed: number,
): Strand[] {
  const rand = random(seed ^ 0x7b3c9e21);
  const count = Math.round(area.w * area.h * STRAWS_PER_PIXEL);
  const inside = (p: Point) => p.x >= 1 && p.y >= 1 && p.x <= W - 1 && p.y <= H - 1;
  const straws: Strand[] = [];
  for (let i = 0; i < count; i++) {
    const from = { x: area.x + rand() * area.w, y: area.y + rand() * area.h };
    const length = between(rand, 0.2, 0.25) * PX_PER_SQUARE;
    let angle = rand() * Math.PI * 2;
    const bent = rand() < 0.12;
    const at = between(rand, 0.3, 0.7);
    const turn = between(rand, 0.3, 0.9) * (rand() < 0.5 ? -1 : 1);
    const lay = (a: number) => {
      const bend = bent
        ? { x: from.x + Math.cos(a) * length * at, y: from.y + Math.sin(a) * length * at }
        : null;
      const rest = length * (bent ? 1 - at : 1);
      const start = bend ?? from;
      const b = bent ? a + turn : a;
      return { bend, to: { x: start.x + Math.cos(b) * rest, y: start.y + Math.sin(b) * rest } };
    };
    let laid = lay(angle);
    if (!inside(laid.to) || (laid.bend && !inside(laid.bend))) {
      angle += Math.PI;
      laid = lay(angle);
    }
    if (!inside(laid.to) || (laid.bend && !inside(laid.bend))) {
      continue;
    }
    // Each straw its own color: leaning a little towards a tint, a little lighter or darker.
    const tint = STRAW_TINTS[Math.floor(rand() * STRAW_TINTS.length)];
    // How high it lies: the later drawn, the higher; lower near the heap's edge, where a heap is thin.
    const edge = Math.min(
      from.x - area.x,
      area.x + area.w - from.x,
      from.y - area.y,
      area.y + area.h - from.y,
    );
    const thin = 1 - Math.min(1, edge / (Math.min(area.w, area.h) * 0.25));
    const height = Math.max(0, Math.min(1, i / count - thin * 0.3));
    straws.push({
      from,
      ...laid,
      width: between(rand, 1, 1.7),
      shade: between(rand, -1, 1),
      color: mixColors(STRAW, tint, between(rand, 0, 0.7)),
      height,
    });
  }
  return straws;
}

/** Draws the bed. */
export function drawBed(ctx: CanvasRenderingContext2D, b: Bed): void {
  ctx.save();
  ctx.translate(b.pad ?? 0, b.pad ?? 0);
  drawParts(ctx, b, bedParts(b));
  ctx.restore();
}

/** For tests: the box of a part, wherever it has moved to (its middle moved; its turn left out). */
export function placeOf(part: Part): { x: number; y: number; w: number; h: number } {
  const box = boxOf(part.shape);
  return part.move ? { ...box, x: box.x + part.move.dx, y: box.y + part.move.dy } : box;
}
