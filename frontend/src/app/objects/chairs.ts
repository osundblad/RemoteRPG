import { Carpet, CarpetPattern, drawCarpet } from './carpets';
import { between, hash, perlin, random, Random } from './noise';
import { channels, rgba, shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { Point } from './shapes';

/**
 * Chairs seen from above, for maps: a wooden chair, a stool, an upholstered armchair, a high seat (a lord's chair at
 * the table) and a throne. Wooden parts are drawn with a texture of grain running along them (painted, perhaps, the
 * paint chipped the more worn the chair); cloth parts (cushions, an armchair's upholstery) as the carpets are, swelling
 * up from their edges. Each part lies at a height: the higher ones are drawn last and cast a little shadow on what is
 * below. Wear goes from neat to broken: scuffs, chipped paint and frayed cloth, then missing slats and cracks, and at
 * the end parts broken off and fallen aside.
 */

export type ChairKind = 'chair' | 'stool' | 'armchair' | 'highSeat' | 'throne';

export const CHAIR_KINDS: Record<
  ChairKind,
  { label: string; name: string; width: number; length: number }
> = {
  chair: { label: 'Chair', name: 'Chair', width: 0.6, length: 0.6 },
  stool: { label: 'Stool', name: 'Stool', width: 0.5, length: 0.5 },
  armchair: { label: 'Armchair', name: 'Armchair', width: 1, length: 1 },
  highSeat: { label: 'High seat', name: 'High seat', width: 0.9, length: 0.9 },
  throne: { label: 'Throne', name: 'Throne', width: 1.5, length: 1.3 },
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

/**
 * The chance that a chair whose paint is left to chance is painted: half of the neat ones, falling off exponentially to
 * one in ten of the broken.
 */
export function paintChance(wear: number): number {
  return 0.5 * 0.2 ** wear;
}

/** A chair as drawn. */
export interface Chair {
  kind: ChairKind;
  /** A stool's seat: round or square. */
  round: boolean;
  /** The picture's size, in pixels. */
  width: number;
  height: number;
  /** The wood's (or stone's, or gilding's) colour. */
  material: string;
  stone: boolean;
  gilt: boolean;
  /** The paint over the wood, or null for bare wood. */
  paint: string | null;
  /** A wooden chair's back: one solid rail, slats under a rail, or spindles under a thin rail. */
  back: 'solid' | 'slats' | 'spindles';
  /** Whether a chair or stool has a cushion; the others always have one, or are cloth all over. */
  cushion: boolean;
  /** The cloth's colour, its grain, and whether an armchair's back is buttoned. */
  cloth: string;
  grain: number;
  tufted: boolean;
  /** A gilded line along a high seat's or throne's rails and arms. */
  trim: boolean;
  /** From neat (0) to broken (1). */
  wear: number;
  seed: number;
}

/** A shape a part is drawn as, in the picture's pixels. */
export type Shape =
  | { type: 'rect'; x: number; y: number; w: number; h: number; r: number }
  | { type: 'ellipse'; x: number; y: number; rx: number; ry: number }
  | { type: 'poly'; points: Point[] };

/** A part of a chair: its shape, what it is made of, how high it lies, which way its grain runs, and how it has moved. */
export interface Part {
  shape: Shape;
  material: 'wood' | 'cloth' | 'knob';
  /** Which part it is, for wear: the seat, the back, an arm, a finial, a leg, a cushion, a slat. */
  role: 'seat' | 'back' | 'arm' | 'finial' | 'leg' | 'cushion' | 'slat' | 'body';
  /** How high it lies: the higher, the later it is drawn. */
  level: number;
  /** Along x or y: the way a wooden part's grain runs. */
  along: 'x' | 'y';
  /** For cloth: its colour (a shade of the chair's cloth) and how much it swells. */
  cloth?: string;
  puff?: number;
  /** Moved and turned about its middle, as a broken part lies. */
  move?: { dx: number; dy: number; turn: number };
}

/** The middle of a shape. */
export function middleOf(shape: Shape): Point {
  if (shape.type === 'rect') {
    return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
  }
  if (shape.type === 'ellipse') {
    return { x: shape.x, y: shape.y };
  }
  const xs = shape.points.map((p) => p.x);
  const ys = shape.points.map((p) => p.y);
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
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

/**
 * The chair's parts, the lowest first: laid out for its kind within its picture (its back at the top, its front at the
 * bottom), worn as it is: slats and spindles missing now and then, and when it is nearly broken, its back, an arm or a
 * finial broken off and lying aside, a cushion pushed off its place.
 */
export function chairParts(c: Chair): Part[] {
  const W = c.width;
  const H = c.height;
  const u = Math.min(W, H);
  const rand = random(c.seed ^ 0x6c8e9cf5);
  const parts: Part[] = [];
  const wood = (shape: Shape, role: Part['role'], level: number, along: 'x' | 'y' = 'x'): Part => ({
    shape,
    material: 'wood',
    role,
    level,
    along,
  });
  const knob = (x: number, y: number, r: number, level: number): Part => ({
    shape: circle(x, y, r),
    material: 'knob',
    role: 'finial',
    level,
    along: 'x',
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
  // A slat or spindle is missing now and then, the more the worn the chair.
  const missing = () => rand() < c.wear * 0.6;

  switch (c.kind) {
    case 'chair': {
      parts.push(wood(rect(0.12 * W, 0.24 * H, 0.76 * W, 0.7 * H, 0.08 * u), 'seat', 1));
      if (c.cushion) {
        parts.push(
          cloth(
            rect(0.18 * W, 0.3 * H, 0.64 * W, 0.58 * H, 0.14 * u),
            'cushion',
            1.5,
            c.cloth,
            0.8,
          ),
        );
      }
      if (c.back === 'solid') {
        parts.push(wood(rect(0.06 * W, 0.06 * H, 0.88 * W, 0.17 * H, 0.06 * u), 'back', 3));
      } else {
        const slats = c.back === 'slats';
        const count = slats ? 3 : 6;
        for (let i = 0; i < count; i++) {
          if (missing()) {
            continue;
          }
          const x = 0.18 * W + ((i + 0.5) / count) * 0.64 * W;
          const w = slats ? 0.1 * W : 0.045 * W;
          parts.push(wood(rect(x - w / 2, 0.12 * H, w, 0.16 * H, w * 0.3), 'slat', 2, 'y'));
        }
        parts.push(
          wood(rect(0.06 * W, 0.06 * H, 0.88 * W, (slats ? 0.1 : 0.08) * H, 0.05 * u), 'back', 3),
        );
      }
      break;
    }
    case 'stool': {
      const legs = c.round ? 3 : 4;
      const turn = rand() * Math.PI * 2;
      for (let i = 0; i < legs; i++) {
        // A leg's foot shows beyond the seat, splayed out; a broken stool has lost one.
        if (c.wear >= 0.8 && i === 0) {
          continue;
        }
        const a = c.round
          ? turn + (i / legs) * Math.PI * 2
          : Math.PI / 4 + (i / legs) * Math.PI * 2;
        const reach = c.round ? 0.44 * u : 0.47 * u;
        parts.push(
          wood(
            circle(W / 2 + Math.cos(a) * reach, H / 2 + Math.sin(a) * reach, 0.05 * u),
            'leg',
            0,
          ),
        );
      }
      const seat = c.round
        ? circle(W / 2, H / 2, 0.4 * u)
        : rect(W / 2 - 0.37 * u, H / 2 - 0.37 * u, 0.74 * u, 0.74 * u, 0.08 * u);
      parts.push(wood(seat, 'seat', 1));
      if (c.cushion) {
        const cushion = c.round
          ? circle(W / 2, H / 2, 0.32 * u)
          : rect(W / 2 - 0.3 * u, H / 2 - 0.3 * u, 0.6 * u, 0.6 * u, 0.14 * u);
        parts.push(cloth(cushion, 'cushion', 1.5, c.cloth, 0.8));
      }
      break;
    }
    case 'armchair': {
      const body = shade(c.cloth, -0.18);
      parts.push(
        cloth(rect(0.04 * W, 0.05 * H, 0.92 * W, 0.9 * H, 0.12 * u), 'body', 1, body, 0.3),
      );
      parts.push(
        cloth(rect(0.2 * W, 0.3 * H, 0.6 * W, 0.62 * H, 0.1 * u), 'cushion', 2, c.cloth, 0.8),
      );
      for (const x of [0.04 * W, 0.8 * W]) {
        parts.push(cloth(rect(x, 0.12 * H, 0.16 * W, 0.82 * H, 0.08 * u), 'arm', 3, body, 0.8));
      }
      parts.push(
        cloth(rect(0.04 * W, 0.05 * H, 0.92 * W, 0.22 * H, 0.1 * u), 'back', 4, body, 0.9),
      );
      break;
    }
    case 'highSeat': {
      parts.push(wood(rect(0.12 * W, 0.22 * H, 0.76 * W, 0.72 * H, 0.06 * u), 'seat', 1));
      parts.push(
        cloth(rect(0.18 * W, 0.28 * H, 0.64 * W, 0.6 * H, 0.12 * u), 'cushion', 1.5, c.cloth, 0.8),
      );
      for (const x of [0.06 * W, 0.84 * W]) {
        parts.push(wood(rect(x, 0.2 * H, 0.1 * W, 0.64 * H, 0.04 * u), 'arm', 2.5, 'y'));
        parts.push(knob(x + 0.05 * W, 0.86 * H, 0.07 * u, 3));
      }
      parts.push(wood(rect(0.03 * W, 0.05 * H, 0.94 * W, 0.17 * H, 0.05 * u), 'back', 3.5));
      parts.push(knob(0.1 * W, 0.135 * H, 0.08 * u, 4));
      parts.push(knob(0.9 * W, 0.135 * H, 0.08 * u, 4));
      break;
    }
    case 'throne': {
      parts.push(wood(rect(0.1 * W, 0.25 * H, 0.8 * W, 0.7 * H, 0.05 * u), 'seat', 1));
      parts.push(
        cloth(rect(0.17 * W, 0.31 * H, 0.66 * W, 0.56 * H, 0.1 * u), 'cushion', 1.5, c.cloth, 0.7),
      );
      for (const x of [0.02 * W, 0.84 * W]) {
        parts.push(wood(rect(x, 0.2 * H, 0.14 * W, 0.72 * H, 0.05 * u), 'arm', 2.5, 'y'));
        parts.push(knob(x + 0.07 * W, 0.9 * H, 0.085 * u, 3));
      }
      // The crest of its tall back, wider than the seat, peaked in the middle.
      parts.push(
        wood(
          {
            type: 'poly',
            points: [
              { x: 0.01 * W, y: 0.23 * H },
              { x: 0.01 * W, y: 0.09 * H },
              { x: 0.35 * W, y: 0.07 * H },
              { x: 0.5 * W, y: 0.02 * H },
              { x: 0.65 * W, y: 0.07 * H },
              { x: 0.99 * W, y: 0.09 * H },
              { x: 0.99 * W, y: 0.23 * H },
            ],
          },
          'back',
          3.5,
        ),
      );
      parts.push(knob(0.08 * W, 0.15 * H, 0.07 * u, 4));
      parts.push(knob(0.92 * W, 0.15 * H, 0.07 * u, 4));
      // A stone set in the crest, in the cloth's colour.
      parts.push(cloth(circle(0.5 * W, 0.14 * H, 0.05 * u), 'finial', 4.5, c.cloth, 1));
      break;
    }
  }
  return broken(c, parts, rand, u);
}

/**
 * The parts of a chair nearly broken (wear 0.8 and over) moved as they lie: its back broken off and pushed aside, an
 * arm snapped and turned, a finial fallen next to it, a cushion pushed off its place. A chair less worn keeps them all
 * in place.
 */
function broken(c: Chair, parts: Part[], rand: Random, u: number): Part[] {
  if (c.wear < 0.8) {
    return parts;
  }
  const side = rand() < 0.5 ? -1 : 1;
  const arm = rand() < 0.5 ? 0 : 1;
  let arms = 0;
  let finials = 0;
  return parts.map((part) => {
    switch (part.role) {
      case 'back':
        return {
          ...part,
          move: { dx: side * u * 0.05, dy: u * 0.02, turn: side * between(rand, 0.12, 0.3) },
        };
      case 'arm':
        return arms++ === arm
          ? {
              ...part,
              move: {
                dx: (arm ? 1 : -1) * u * 0.02,
                dy: u * 0.04,
                turn: (arm ? 1 : -1) * between(rand, 0.2, 0.45),
              },
            }
          : part;
      case 'finial':
        return finials++ === 0 && part.material === 'knob'
          ? { ...part, move: { dx: between(rand, -1, 1) * u * 0.08, dy: u * 0.06, turn: 0 } }
          : part;
      case 'cushion':
        return {
          ...part,
          move: {
            dx: between(rand, -1, 1) * u * 0.06,
            dy: between(rand, 0, 1) * u * 0.05,
            turn: between(rand, -0.4, 0.4),
          },
        };
      default:
        return part;
    }
  });
}

/**
 * Wood seen from above, RGBA, {@code w} × {@code h}: streaks along the grain ({@code along}), a fine grain over them,
 * scuffs the more worn it is; painted, the paint over it, chipped to the wood the more worn. Stone is speckled instead
 * of grained; gilding is wood whose streaks shine.
 */
export function woodPixels(
  w: number,
  h: number,
  c: Pick<Chair, 'material' | 'paint' | 'wear' | 'stone' | 'gilt' | 'seed'>,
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
      // Scuffs: pale scratches and rubbed patches, more the more worn.
      const rubbed =
        perlin(x, y, 7, c.seed + 13) > 0.7 - c.wear * 0.6 &&
        hash(x >> 1, y >> 1, c.seed + 17) % 100 < c.wear * 40;
      if (rubbed) {
        tone += 0.12;
      }
      let rgb = base.map((v0) => v0 * tone);
      if (paint) {
        // Chipped where the noise is high; a neat chair has hardly a chip.
        const chip = perlin(x, y, 8, c.seed + 19) * 0.7 + perlin(x, y, 2.5, c.seed + 23) * 0.3;
        if (chip < 0.62 - c.wear * 0.55) {
          const brush = 0.96 + perlin(u * 0.2, v, 3, c.seed + 29) * 0.04 + fine * 0.5;
          rgb = paint.map((p) => p * brush * (rubbed ? 1.06 : 1));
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

/** The chair's wood as a picture the size of the chair's, its grain along x or y; null with no offscreen canvas. */
function woodTexture(c: Chair, along: 'x' | 'y'): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const w = Math.max(4, Math.round(c.width));
  const h = Math.max(4, Math.round(c.height));
  const key = JSON.stringify([c.material, c.paint, c.wear, c.stone, c.gilt, c.seed, along, w, h]);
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

/** The colour a wooden part shows where there is no texture: its paint, or its material. */
const surface = (c: Chair) => c.paint ?? c.material;

/**
 * Draws the chair: each part in turn, the lowest first, casting a little shadow on what is below; wood textured and lit
 * from the top left, cloth as cushions are, finials as balls; then the cracks a worn seat has, and the stuffing showing
 * through torn cloth.
 */
export function drawChair(ctx: CanvasRenderingContext2D, c: Chair): void {
  const u = Math.min(c.width, c.height);
  const parts = chairParts(c).sort((a, b) => a.level - b.level);
  const textured = { x: woodTexture(c, 'x'), y: woodTexture(c, 'y') };
  const ink = Math.max(0.8, u * 0.012);
  for (const [index, part] of parts.entries()) {
    const box = boxOf(part.shape);
    const middle = middleOf(part.shape);
    ctx.save();
    if (part.move) {
      ctx.translate(middle.x + part.move.dx, middle.y + part.move.dy);
      ctx.rotate(part.move.turn);
      ctx.translate(-middle.x, -middle.y);
    }
    if (part.material === 'cloth') {
      drawCarpet(ctx, cushionOf(c, part, index), box.x, box.y);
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
      if (
        c.trim &&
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
  }
  if (c.tufted && c.kind === 'armchair') {
    drawButtons(ctx, c, parts, u);
  }
  if (c.wear > 0.6) {
    drawStuffing(ctx, c, parts, u);
  }
}

/** A buttoned back: a row of buttons along it, each a little dimple in the cloth. */
function drawButtons(ctx: CanvasRenderingContext2D, c: Chair, parts: Part[], u: number): void {
  const back = parts.find((p) => p.role === 'back' && p.material === 'cloth');
  if (!back) {
    return;
  }
  const box = boxOf(back.shape);
  const middle = middleOf(back.shape);
  ctx.save();
  if (back.move) {
    ctx.translate(middle.x + back.move.dx, middle.y + back.move.dy);
    ctx.rotate(back.move.turn);
    ctx.translate(-middle.x, -middle.y);
  }
  const count = 5;
  for (let i = 0; i < count; i++) {
    const x = box.x + box.w * (0.2 + (0.6 * i) / (count - 1));
    const y = box.y + box.h * 0.5;
    const r = u * 0.018;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = shade(c.cloth, -0.45);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = rgba(shade(c.cloth, 0.4), 0.6);
    ctx.fill();
  }
  ctx.restore();
}

/** A cloth part as a carpet: no fringe, swelling as its part does, frayed and rumpled the more worn the chair. */
function cushionOf(c: Chair, part: Part, index: number): Carpet {
  const box = boxOf(part.shape);
  const pattern: CarpetPattern = c.trim && part.role === 'cushion' ? 'border' : 'plain';
  return {
    round: part.shape.type === 'ellipse',
    width: box.w,
    height: box.h,
    main: part.cloth ?? c.cloth,
    pattern,
    patternColor: GOLD,
    borderWidth: 0.05,
    bandInset: 0.1,
    bandWidth: 0.03,
    fringe: false,
    fringeColor: c.cloth,
    unevenness: 0.15 + c.wear * 0.5,
    ragged: c.wear * 0.5,
    grain: c.grain,
    corner: part.shape.type === 'rect' ? part.shape.r : 0,
    puff: part.puff ?? 0.6,
    seed: (c.seed + index * 7919) >>> 0,
  };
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
  c: Chair,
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
function drawStuffing(ctx: CanvasRenderingContext2D, c: Chair, parts: Part[], u: number): void {
  const rand = random(c.seed ^ 0x7a3c5e91);
  const cloth = parts.filter((p) => p.material === 'cloth' && p.role !== 'finial' && !p.move);
  const tears = Math.round((c.wear - 0.6) * 10);
  for (let i = 0; i < tears && cloth.length > 0; i++) {
    const box = boxOf(cloth[Math.floor(rand() * cloth.length)].shape);
    const x = box.x + box.w * between(rand, 0.25, 0.75);
    const y = box.y + box.h * between(rand, 0.25, 0.75);
    const r = u * between(rand, 0.025, 0.05);
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * between(rand, 0.5, 0.9), rand() * Math.PI, 0, Math.PI * 2);
    ctx.fillStyle = STUFFING;
    ctx.fill();
    ctx.strokeStyle = softInk(shade(c.cloth, -0.5), 0.6);
    ctx.lineWidth = Math.max(0.6, u * 0.008);
    ctx.stroke();
  }
}
