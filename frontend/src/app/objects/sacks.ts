import { BagLook, drawBags, PlacedBag } from './bag-picture';
import { BagCut } from './cloth-bag';
import { between, random } from './noise';
import { shade } from './object-generator';

/** Stacks of sacks seen from above: swollen sackcloth tied at the neck, lying in layers, the upper ones over the lower. */

export const SACK_COLORS: Record<string, { label: string; color: string }> = {
  sacking: { label: 'Sacking', color: '#a8915f' },
  linen: { label: 'Linen', color: '#c9bfa5' },
  brown: { label: 'Brown', color: '#7d6141' },
  grey: { label: 'Grey', color: '#8b877c' },
};

export const MAX_SACKS = 12;
/** A sack's length and width, in squares, its neck besides. */
const SACK_LENGTH = 0.62;
const SACK_WIDTH = 0.44;
/** A sack's neck, in squares, and the room round a stack for its sacks to lie askew in. */
const NECK = 0.1;
export const SACK_MARGIN = 0.32;

/** A sack: its middle and size in pixels, lying along x or y, a little askew, its neck at its start (-1) or end (1). */
export interface Sack {
  x: number;
  y: number;
  w: number;
  h: number;
  along: 'x' | 'y';
  turn: number;
  neck: -1 | 1;
  layer: number;
  seed: number;
}

/** How many sacks lie in each layer, the lowest first: no layer larger than the one below it. */
export function sackLayers(count: number): number[] {
  const layers: number[] = [];
  let left = count;
  while (left > 0) {
    const base =
      layers.length === 0 ? (left <= 2 ? left : Math.ceil(left * 0.55)) : Math.ceil(left * 0.75);
    const here = Math.min(left, base, layers.at(-1) ?? Infinity);
    layers.push(here);
    left -= here;
  }
  return layers;
}

/** How a layer's sacks lie: as many beside each other as there are columns, in rows. */
const columnsOf = (inLayer: number) => (inLayer <= 3 ? inLayer : inLayer === 4 ? 2 : 4);

/** How large a stack is, in squares, whatever the design. */
export function sacksSize(count: number): { w: number; h: number } {
  const base = sackLayers(count)[0];
  const cols = columnsOf(base);
  const rows = Math.ceil(base / cols);
  const long = SACK_LENGTH + NECK;
  return {
    w: Math.max(cols * SACK_WIDTH, long) + SACK_MARGIN,
    h: rows * long + SACK_MARGIN,
  };
}

/** Where a stack's sacks lie, the lowest first; the messier, the more askew and out of place. */
export function sackLayout(count: number, messiness: number, square: number, seed: number): Sack[] {
  const rand = random(seed ^ 0x2c1b3c6d);
  const size = sacksSize(count);
  const W = size.w * square;
  const H = size.h * square;
  const sacks: Sack[] = [];
  sackLayers(count).forEach((inLayer, layer) => {
    const cols = columnsOf(inLayer);
    const rows = Math.ceil(inLayer / cols);
    // Every other layer lies across the one below, where it has the room.
    const across = layer % 2 === 1 && inLayer <= 2;
    for (let i = 0; i < inLayer; i++) {
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, inLayer - row * cols);
      const col = i - row * cols;
      const length = between(rand, 0.94, 1) * SACK_LENGTH * square;
      const width = between(rand, 0.92, 1) * SACK_WIDTH * square;
      const along = across ? 'x' : 'y';
      const [w, h] = along === 'x' ? [length, width] : [width, length];
      const pitch = across
        ? { x: 0, y: SACK_WIDTH * 0.95 }
        : { x: SACK_WIDTH * 0.97, y: SACK_LENGTH * 0.97 };
      const place = across
        ? { col: 0, inRow: 1, row: i, rows: inLayer }
        : { col, inRow, row, rows };
      const stray = () => between(rand, -1, 1) * (0.015 + messiness * 0.075) * square;
      const turn = between(rand, -1, 1) * (0.04 + messiness * 0.3);
      const x = W / 2 + (place.col - (place.inRow - 1) / 2) * pitch.x * square + stray();
      const y = H / 2 + (place.row - (place.rows - 1) / 2) * pitch.y * square + stray();
      // Turned, a sack and its neck still lie within the picture.
      const reach = { long: Math.max(w, h) / 2 + NECK * square, short: Math.min(w, h) / 2 };
      const [rx, ry] = along === 'x' ? [reach.long, reach.short] : [reach.short, reach.long];
      const room = 0.07 * square;
      const bx = rx * Math.cos(turn) + ry * Math.abs(Math.sin(turn)) + room;
      const by = ry * Math.cos(turn) + rx * Math.abs(Math.sin(turn)) + room;
      const within = (v: number, b: number, size: number) =>
        b * 2 > size ? size / 2 : Math.max(b, Math.min(size - b, v));
      const straight = bx * 2 > W || by * 2 > H;
      sacks.push({
        x: within(x, straight ? rx + room : bx, W),
        y: within(y, straight ? ry + room : by, H),
        w,
        h,
        along,
        turn: straight ? 0 : turn,
        neck: rand() < 0.5 ? -1 : 1,
        layer,
        seed: Math.floor(rand() * 2 ** 31),
      });
    }
  });
  return sacks;
}

/** How many shapes of sack there are, tied and sewn shut, each also seen in a mirror. */
const TIED_SHAPES = 5;
const SEWN_SHAPES = 3;
/** How much of a design's sacks are sewn shut, with ears at their corners, rather than tied. */
const SEWN = 0.3;
/** How many stripes are woven in some sacks, and what they are dyed with. */
const DYES = ['#7a3b2c', '#3f5568', '#4c4434'];

/** The shape of a sack: one of a few, so a stack of many is drawn fast; tied ones' rumpled ruff and neck at the top. */
function sackCut(sewn: boolean, which: number): BagCut {
  const rand = random((which * 7919) ^ (sewn ? 0x2545f491 : 0x4f6cdd1d));
  return sewn
    ? {
        width: 1,
        height: 1.46,
        fill: between(rand, 0.98, 1.06),
        heavy: between(rand, 0.15, 0.4),
        loose: between(rand, 0.3, 0.7),
        stiff: between(rand, 0.15, 0.3),
        cells: 28,
        seed: which,
      }
    : {
        width: 1,
        height: 1.62,
        fill: between(rand, 0.94, 1.06),
        heavy: between(rand, 0.2, 0.6),
        loose: between(rand, 0.3, 0.8),
        stiff: between(rand, 0.15, 0.35),
        corner: between(rand, 0.1, 0.3),
        tied: 0.16,
        cells: 28,
        seed: which,
      };
}

/** The sacks as bags, the first at the bottom: each tied or sewn shut, some striped or patched. */
export function sackBags(sacks: readonly Sack[], color: string, square: number): PlacedBag[] {
  const top = Math.max(0, ...sacks.map((s) => s.layer));
  return sacks.map((sack) => {
    const rand = random(sack.seed ^ 0x5851f42d);
    const own = shade(color, between(rand, -0.1, 0.08) - (top - sack.layer) * 0.05);
    const sewn = rand() < SEWN;
    const cut = sackCut(sewn, Math.floor(rand() * (sewn ? SEWN_SHAPES : TIED_SHAPES)));
    const mirrored = rand() < 0.5;
    const striped = rand() < 0.25;
    const patched = rand() < 0.12;
    const dye = DYES[Math.floor(rand() * DYES.length)];
    const look: BagLook = {
      color: own,
      cloth: 'sacking',
      grain: 0.65,
      rumpled: 0.3,
      wear: between(rand, 0.2, 0.6),
      stitches: { color: shade(own, -0.45), inset: 3.6 },
      seed: sack.seed,
    };
    if (!sewn) {
      look.cord = shade(own, -0.55);
    }
    if (striped) {
      look.stripes = {
        color: dye,
        at: rand() < 0.5 ? [0.5] : [0.4, 0.5, 0.6],
        width: between(rand, 1.4, 2.2),
      };
    }
    if (patched) {
      look.patch = {
        color: shade(own, between(rand, 0, 1) < 0.5 ? -0.2 : 0.14),
        x: between(rand, 0.3, 0.7),
        y: between(rand, 0.5, 0.75),
        w: between(rand, 0.18, 0.28),
        h: between(rand, 0.13, 0.2),
      };
    }
    // The neck lies past the sack's end, towards its start or end along its length.
    const [width, length] = sack.along === 'y' ? [sack.w, sack.h] : [sack.h, sack.w];
    const neck = sewn ? 0 : NECK * square;
    const turn = sack.turn + (sack.along === 'y' ? 0 : Math.PI / 2) + (sack.neck < 0 ? 0 : Math.PI);
    // Its own up is where its neck points.
    return {
      cut,
      look,
      x: sack.x + Math.sin(turn) * (neck / 2),
      y: sack.y - Math.cos(turn) * (neck / 2),
      width,
      height: length + neck,
      turn,
      mirrored,
      tall: 1.3,
    };
  });
}

/** Draws the sacks, the first at the bottom, on a picture {@link sacksSize} large. */
export function drawSacks(
  ctx: CanvasRenderingContext2D,
  sacks: readonly Sack[],
  color: string,
  square: number,
): void {
  const size = sacksSize(sacks.length);
  drawBags(ctx, sackBags(sacks, color, square), 0, 0, size.w * square, size.h * square);
}
