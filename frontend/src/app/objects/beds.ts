import { CarpetPattern } from './carpets';
import { boxOf, drawParts, middleOf, Part, PartLook, Shape, Straw } from './chairs';
import { between, random, Random } from './noise';
import { mixColors, PX_PER_SQUARE, shade } from './object-generator';
import { Point } from './shapes';

/**
 * Beds seen from above, for maps: a single and a double bed, a four-poster, a bunk bed (its top bunk and ladder), a
 * cot, a straw pallet (a heap of straws) and a bedroll. They are drawn as the chairs are (chairs.ts): wooden parts with
 * their grain, cloth parts (mattress, sheet, blanket, pillows, a fur) as carpets, each at its height; no cloth of a bed
 * has a fringe. Two sliders: how messy the bed is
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

/** The pelts a fur throw may be: by the seed. */
export const FURS = ['#6b4f36', '#8a7a68', '#d9d2c4', '#3a302a', '#a0622f'];

/** The cloths of a bed: a mattress's ticking, linen for sheets and pillows, a pallet's sacking and its straw. */
const TICKING = '#cfc6b0';
const LINEN = '#e6e1d4';
const SACKING = '#a8915f';
const STRAW = '#d9be6c';
/** The tints a straw may lean towards: yellower, paler, browner. */
const STRAW_TINTS = ['#c9a94e', '#e6d590', '#b39858'];
const CANVAS = '#9c8f6e';
const LEATHER = '#5a3e28';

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
  /** Whether the sheet is turned down over the blanket's top edge. */
  sheet: boolean;
  /** A fur throw across the foot, and its pelt. */
  fur: boolean;
  furColor: string;
  /** A four-poster's canopy frame between its posts. */
  canopy: boolean;
  /** From made (0) to messy (1). */
  messiness: number;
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
      area = { x: 0.1 * W, y: 0.08 * H, w: 0.8 * W, h: 0.84 * H };
      parts.push({
        shape: rect(area.x, area.y, area.w, area.h, 0),
        material: 'straw',
        role: 'bedding',
        level: 0.5,
        along: 'x',
        cloth: STRAW,
        straws: strawHeap(area, W, H, b.seed),
      });
      break;
    }
    case 'bedroll': {
      // A thin mat, rolled at its head, two straps round the roll.
      area = { x: 0.1 * W, y: 0.13 * H, w: 0.8 * W, h: 0.85 * H };
      parts.push(
        cloth(rect(area.x, area.y, area.w, area.h, 0.04 * u), 'bedding', 0.5, '#7d6a4c', 0.05, {
          rumple: 0.4,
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

  // The bedding: a sheet under all, the blanket over the lower part, the sheet turned down over its top, pillows at the
  // head and a fur across the foot; pulled about the messier the bed.
  const framed = !['pallet', 'bedroll'].includes(b.kind);
  if (framed && b.sheet) {
    parts.push(
      cloth(
        rect(area.x + 0.01 * W, area.y, area.w - 0.02 * W, area.h, 0.03 * u),
        'bedding',
        1,
        LINEN,
        0.1,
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
  parts.push(
    cloth(
      rect(blanketBox.x, blanketBox.y, blanketBox.w, blanketBox.h, 0.03 * u),
      'bedding',
      2,
      b.cloth,
      0.12,
      {
        rumple: 0.25 + 0.6 * m,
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
  if (b.sheet && framed) {
    parts.push(
      cloth(
        rect(blanketBox.x, blanketBox.y - 0.015 * H, blanketBox.w, 0.07 * H, 0.02 * u),
        'bedding',
        2.2,
        LINEN,
        0.15,
        {
          rumple: 0.2 + 0.5 * m,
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
  if (b.fur && b.kind !== 'bedroll') {
    // A pelt laid anywhere on the foot half of the bed, turned any way, its neck pointing wherever.
    const place = random(b.seed ^ 0x51f15e3d);
    const w = area.w * between(place, 0.7, 0.95);
    const h = Math.min(area.h * 0.55, w * 1.3);
    const cx = area.x + area.w * between(place, 0.35, 0.65);
    // Its middle on the foot half, its box within the bed.
    const lowest = area.y + area.h - h / 2;
    const highest = Math.min(lowest, area.y + area.h * 0.55);
    const cy = highest + (lowest - highest) * place();
    const box = { x: cx - w / 2, y: cy - h / 2, w, h };
    const lying = between(place, -1, 1) * Math.PI;
    const slip = moved(furSwing, box, 0.1);
    parts.push(
      cloth(rect(box.x, box.y, box.w, box.h, 0), 'bedding', 2.5, b.furColor, 0.35, {
        outline: 'pelt',
        grain: 1,
        ragged: 0.9,
        rumple: 0.6,
        move: {
          dx: slip?.dx ?? 0,
          dy: slip?.dy ?? 0,
          turn: lying + (slip?.turn ?? 0),
          pivot: { x: cx, y: cy },
        },
      }),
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
): Straw[] {
  const rand = random(seed ^ 0x7b3c9e21);
  const count = Math.round(area.w * area.h * STRAWS_PER_PIXEL);
  const inside = (p: Point) => p.x >= 1 && p.y >= 1 && p.x <= W - 1 && p.y <= H - 1;
  const straws: Straw[] = [];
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
    // Each straw its own colour: leaning a little towards a tint, a little lighter or darker.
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
  drawParts(ctx, b, bedParts(b));
}

/** For tests: the box of a part, wherever it has moved to (its middle moved; its turn left out). */
export function placeOf(part: Part): { x: number; y: number; w: number; h: number } {
  const box = boxOf(part.shape);
  return part.move ? { ...box, x: box.x + part.move.dx, y: box.y + part.move.dy } : box;
}
