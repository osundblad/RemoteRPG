import { woodTexture } from './wood-texture';
import { between, random, Random } from './noise';
import { rgba, shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { Point } from './shapes';
import { wornColor } from './worn-wood';

/**
 * Pieces of wood that lie any way: planks, and round pieces (logs, barrels) lit as the cylinders they are. Each is drawn
 * round its middle, its grain along it; the light comes from the picture's top left however the piece is turned.
 */

/** The wood of a piece: its color and paint, how worn it is, and the seed of its grain. */
export interface Wood {
  color: string;
  paint: string | null;
  /** From neat (0) to worn (1). */
  wear: number;
  seed: number;
}

/** Where the light comes from, on the picture. */
const LIGHT: Point = { x: -0.6, y: -0.8 };

/** The light's direction as a piece turned {@code turn} radians has it. */
export function lightOn(turn: number): Point {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return { x: LIGHT.x * cos + LIGHT.y * sin, y: -LIGHT.x * sin + LIGHT.y * cos };
}

/** A piece's wood as it shows: darker the more worn, its paint too. */
export function wornWood(wood: Wood): Wood {
  return {
    ...wood,
    color: wornColor(wood.color, wood.wear),
    paint: wood.paint && wornColor(wood.paint, wood.wear),
  };
}

/** The color the wood shows: its paint's, or its own. */
export const woodColor = (wood: Wood) => wood.paint ?? wood.color;

/** Runs {@code draw} with the canvas moved to (x, y) and turned. */
export function placed(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  turn: number,
  draw: () => void,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  draw();
  ctx.restore();
}

/** The size of the texture pieces are cut from, in pixels; larger pieces are cut from one their size. */
const TEXTURE = 256;

/**
 * Fills the path with wood, its grain along x or y; {@code w} × {@code h} is the box round the path, whose middle is
 * (0, 0) unless told. Where there is no texture (tests) it is the wood's plain color.
 */
export function fillWood(
  ctx: CanvasRenderingContext2D,
  trace: () => void,
  wood: Wood,
  w: number,
  h: number,
  along: 'x' | 'y' = 'x',
  middle: Point = { x: 0, y: 0 },
): void {
  trace();
  ctx.fillStyle = woodColor(wood);
  ctx.fill();
  const size = Math.max(TEXTURE, Math.ceil(w), Math.ceil(h));
  // A few textures do for all the pieces, each cut from a place of its own.
  const texture = woodTexture(
    {
      width: size,
      height: size,
      material: wood.color,
      paint: wood.paint,
      stone: false,
      gilt: false,
      cloth: wood.color,
      grain: 0,
      trim: false,
      wear: wood.wear,
      seed: wood.seed % 3,
    },
    along,
  );
  if (!texture) {
    return;
  }
  const cut = random(wood.seed ^ 0x5bd1e995);
  const x = cut() * (size - w);
  const y = cut() * (size - h);
  ctx.save();
  trace();
  ctx.clip();
  ctx.drawImage(texture, x, y, w, h, middle.x - w / 2, middle.y - h / 2, w, h);
  ctx.restore();
}

/** How much lighter (over 0) or darker a spot of a cylinder is, {@code t} across it from -1 to 1. */
export function roundLight(t: number, light: Point): number {
  return t * light.y * 0.75 + Math.sqrt(Math.max(0, 1 - t * t)) * 0.62 - 0.5;
}

/** The light on a round piece whose axis lies along x, {@code width} across, as a fill to lay over it. */
export function roundGradient(
  ctx: CanvasRenderingContext2D,
  width: number,
  light: Point,
  strength = 1,
): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, -width / 2, 0, width / 2);
  for (let i = 0; i <= 8; i++) {
    const v = roundLight(i / 4 - 1, light) * strength;
    gradient.addColorStop(
      i / 8,
      v > 0
        ? `rgba(255, 250, 235, ${(v * 0.6).toFixed(3)})`
        : `rgba(12, 8, 4, ${(-v * 0.75).toFixed(3)})`,
    );
  }
  return gradient;
}

/** A piece of wood with straight sides, perhaps splintered at an end. */
export interface Plank {
  length: number;
  width: number;
  /** Splintered at its right end, or both. */
  splintered?: 'one' | 'both';
}

/** A plank's outline round its middle, along x. */
export function plankOutline({ length, width, splintered }: Plank, rand: Random): Point[] {
  const x = length / 2;
  const y = width / 2;
  // Splinters reach in from the end, never past it.
  const teeth = (side: 1 | -1): Point[] =>
    Array.from({ length: 4 }, (_, i) => ({
      x: side * (x - (i % 2 ? between(rand, 0.25, 0.9) : between(rand, 0, 0.25)) * width),
      y: side * (-y + ((i + 0.5) / 4) * width),
    }));
  return [
    ...(splintered === 'both' ? [] : [{ x: -x, y: -y }]),
    ...(splintered
      ? teeth(1)
      : [
          { x, y: -y },
          { x, y },
        ]),
    ...(splintered === 'both' ? teeth(-1) : [{ x: -x, y }]),
  ];
}

/** Draws a plank with its middle at (x, y). */
export function drawPlank(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  turn: number,
  plank: Plank,
  wood: Wood,
): void {
  const points = plankOutline(plank, random(wood.seed ^ 0x3c6ef372));
  const trace = () => {
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  };
  const light = lightOn(turn);
  placed(ctx, x, y, turn, () => {
    withCastShadow(ctx, plank.width * 0.3, () => {
      trace();
      ctx.fillStyle = woodColor(wood);
      ctx.fill();
    });
    fillWood(ctx, trace, wood, plank.length, plank.width);
    // Its edges: lit on the side to the light, shaded on the other.
    const lit = light.y < 0 ? -1 : 1;
    ctx.lineWidth = Math.max(0.8, plank.width * 0.08);
    for (const [side, style] of [
      [lit, 'rgba(255, 245, 220, 0.35)'],
      [-lit, 'rgba(20, 12, 6, 0.45)'],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(-plank.length / 2 + plank.width * 0.2, (side * plank.width) / 2);
      ctx.lineTo(plank.length / 2 - plank.width * 0.5, (side * plank.width) / 2);
      ctx.strokeStyle = style;
      ctx.stroke();
    }
    trace();
    ctx.strokeStyle = softInk(shade(woodColor(wood), -0.6), 0.5);
    ctx.lineWidth = Math.max(0.6, plank.width * 0.05);
    ctx.stroke();
  });
}

/** A band of metal (or willow) as a stroke: dark below, its own color over it, a glint along it. */
export function strokeBand(
  ctx: CanvasRenderingContext2D,
  trace: () => void,
  width: number,
  color: string,
): void {
  for (const [style, w] of [
    [rgba(shade(color, -0.7), 0.7), width + Math.max(1, width * 0.3)],
    [color, width],
    [rgba(shade(color, 0.5), 0.35), width * 0.35],
  ] as const) {
    trace();
    ctx.strokeStyle = style;
    ctx.lineWidth = w;
    ctx.stroke();
  }
}
