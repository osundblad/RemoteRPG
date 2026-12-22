import { CarpetPattern } from './carpets';
import { Fold } from './carpet-fold';
import { Carving } from './carvings';
import { Stuffed } from './pillows';
import { Corner } from './seat-decoration';
import { Point } from './shapes';

/**
 * The parts furniture is built of, whatever the piece (chairs.ts, beds.ts): each a shape at a height, of wood, cloth
 * or another material, with how it has moved when the piece is broken; the shapes' measures, and how far the moved
 * parts reach past the picture. part-drawing.ts draws them.
 */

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
  clip?: Box;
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

/** A box in the picture: its left, top, width and height, in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The box round a shape: its left, top, width and height. */
export function boxOf(shape: Shape): Box {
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

export const rect = (x: number, y: number, w: number, h: number, r: number): Shape => ({
  type: 'rect',
  x,
  y,
  w,
  h,
  r,
});
export const circle = (x: number, y: number, r: number): Shape => ({
  type: 'ellipse',
  x,
  y,
  rx: r,
  ry: r,
});

/** A bar from p to q, {@code width} wide, as a four-cornered shape. */
export function bar(p: Point, q: Point, width: number): Shape {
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

/** A band along a polyline, {@code width} wide, as one shape. */
export function band(line: Point[], width: number): Shape {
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
