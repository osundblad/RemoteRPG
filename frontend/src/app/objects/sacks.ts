import { drawCarpet } from './carpets';
import { between, random } from './noise';
import { shade } from './object-generator';
import { softInk, withCastShadow } from './realism';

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

/** Draws the sacks, the first at the bottom. */
export function drawSacks(
  ctx: CanvasRenderingContext2D,
  sacks: readonly Sack[],
  color: string,
  messiness: number,
  square: number,
): void {
  const top = Math.max(0, ...sacks.map((s) => s.layer));
  for (const sack of sacks) {
    const rand = random(sack.seed ^ 0x5851f42d);
    const own = shade(color, between(rand, -0.1, 0.08) - (top - sack.layer) * 0.12);
    ctx.save();
    ctx.translate(sack.x, sack.y);
    ctx.rotate(sack.turn);
    withCastShadow(ctx, square * (0.05 + sack.layer * 0.02), () => {
      ctx.beginPath();
      ctx.roundRect(
        -sack.w * 0.46,
        -sack.h * 0.46,
        sack.w * 0.92,
        sack.h * 0.92,
        Math.min(sack.w, sack.h) * 0.3,
      );
      ctx.fillStyle = own;
      ctx.fill();
    });
    drawNeck(ctx, sack, own, square);
    drawCarpet(
      ctx,
      {
        round: false,
        width: sack.w,
        height: sack.h,
        main: own,
        pattern: 'plain',
        patternColor: own,
        borderWidth: 0,
        bandInset: 0,
        bandWidth: 0,
        fringe: false,
        fringeColor: own,
        unevenness: 0.35,
        ragged: 0.1,
        grain: 0.4,
        corner: Math.min(sack.w, sack.h) * 0.38,
        puff: 1,
        crumple: messiness * 0.12,
        seed: sack.seed,
      },
      -sack.w / 2,
      -sack.h / 2,
    );
    drawTie(ctx, sack, own, square);
    ctx.restore();
  }
}

/** Runs {@code draw} with x pointing out of the sack's neck from the sack's edge. */
function atNeck(ctx: CanvasRenderingContext2D, sack: Sack, draw: () => void): void {
  ctx.save();
  if (sack.along === 'y') {
    ctx.rotate(Math.PI / 2);
  }
  if (sack.neck < 0) {
    ctx.rotate(Math.PI);
  }
  ctx.translate(Math.max(sack.w, sack.h) / 2, 0);
  draw();
  ctx.restore();
}

/** The cloth gathered past the tie, fanning out. */
function drawNeck(ctx: CanvasRenderingContext2D, sack: Sack, color: string, square: number): void {
  const n = NECK * square;
  atNeck(ctx, sack, () => {
    const trace = () => {
      ctx.beginPath();
      ctx.moveTo(-n * 0.6, -n * 0.75);
      ctx.lineTo(n * 0.1, -n * 0.38);
      ctx.lineTo(n * 0.85, -n * 0.85);
      ctx.lineTo(n * 0.95, -n * 0.2);
      ctx.lineTo(n * 0.8, n * 0.25);
      ctx.lineTo(n * 0.9, n * 0.8);
      ctx.lineTo(n * 0.1, n * 0.38);
      ctx.lineTo(-n * 0.6, n * 0.75);
      ctx.closePath();
    };
    withCastShadow(ctx, n * 0.3, () => {
      trace();
      ctx.fillStyle = shade(color, -0.06);
      ctx.fill();
    });
    trace();
    ctx.strokeStyle = softInk(shade(color, -0.6), 0.6);
    ctx.lineWidth = Math.max(0.8, n * 0.08);
    ctx.stroke();
    for (const y of [-0.45, -0.1, 0.35]) {
      ctx.beginPath();
      ctx.moveTo(n * 0.1, n * y * 0.5);
      ctx.lineTo(n * 0.8, n * y * 1.2);
      ctx.stroke();
    }
  });
}

/** The cord round the neck, over the sack's edge, and the folds gathered to it. */
function drawTie(ctx: CanvasRenderingContext2D, sack: Sack, color: string, square: number): void {
  const n = NECK * square;
  atNeck(ctx, sack, () => {
    ctx.strokeStyle = softInk(shade(color, -0.6), 0.5);
    ctx.lineWidth = Math.max(0.8, n * 0.09);
    for (const y of [-1.1, -0.45, 0.4, 1.05]) {
      ctx.beginPath();
      ctx.moveTo(0, n * y * 0.3);
      ctx.quadraticCurveTo(-n * 0.5, n * y * 0.6, -n * (1.3 + Math.abs(y) * 0.2), n * y);
      ctx.stroke();
    }
    for (const [style, width] of [
      [shade(color, -0.75), n * 0.34],
      [shade(color, -0.35), n * 0.18],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(n * 0.08, -n * 0.4);
      ctx.lineTo(n * 0.08, n * 0.4);
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  });
}
