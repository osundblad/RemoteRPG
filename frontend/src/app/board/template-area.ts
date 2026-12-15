import {
  Hex,
  HEX_RADIUS,
  HEX_WIDTH,
  hexAt,
  hexCentre,
  hexesWithin,
  hexFootprint,
  hexSteps,
  isHexes,
  nearestHexCorner,
} from '../core/hexes';
import type { Diagonals, GridShape, TemplateShape, Token } from '../core/models';
import { footprintCentres, footprintSquares, sizeOf } from '../core/token-size';
import {
  BoardPoint,
  hexDistance,
  measureSquares,
  placeEnds,
  RulerEnd,
  rulerEnd,
  SizedPoint,
  squaresBetween,
} from './distances';
import {
  elevationOf,
  endLevels,
  heightOf,
  levelGap,
  levelsAt,
  levelsOf,
  nearestLevels,
} from './elevation';
import { distanceToSegment, Segment } from './geometry';

/** The shapes in the order the Play section offers them: the line of fire first, used every round. */
export const TEMPLATE_SHAPES: readonly TemplateShape[] = [
  'LINE_OF_FIRE',
  'CIRCLE',
  'CONE',
  'SQUARE',
  'LINE',
];

/** A cone's angle when the campaign gives none: as wide as it is long, as D&D 5e's. */
export const DEFAULT_CONE_DEGREES = 53;

/** The most squares an area may reach (radius, length or side), as the server takes it. */
export const MAX_TEMPLATE_SQUARES = 100;

/**
 * The longest line of fire, in squares, as the server takes it: across the largest map from corner to corner, however
 * diagonals count.
 */
export const MAX_LINE_OF_FIRE_SQUARES = 300;

/** Points tried across and down each square, to tell whether at least half of it is covered. */
const SAMPLES = 6;
const EPS = 1e-6;
/** How wide a line area is, in squares. */
const LINE_WIDTH = 1;
/** How long a stretch of a cone's middle line a square must hold to count, in squares: not a corner touched. */
const MIN_CROSSING = 1e-3;
/** How near (board pixels) two crossings of walls are one: where a line passes the corner two walls share. */
const SAME_CROSSING = 1;
/** Points round a whole circle, as an area's real shape is drawn; a cone's arc or a rounded corner has its share. */
const CIRCLE_POINTS = 96;

/**
 * Where an area starts: a point (a grid corner, or the middle of a square's side, or anywhere with Alt), or the
 * footprint of the PC or NPC it was pressed on, by the token's middle and its footprint's squares across.
 */
export interface TemplateOrigin extends BoardPoint {
  /** The footprint's squares across, when the area starts from a token; missing for a point. */
  size?: number;
  /** The token it starts from, which is never inside it. */
  tokenId?: string;
  /**
   * How high the token it starts from is above the ground, in squares; missing on the ground, as for a point. An area
   * reaches as far above and below as across from there.
   */
  elevation?: number;
}

/**
 * A square of the board, by column and row (the square from col·S to (col+1)·S across); on a hex map a hex, by its
 * axial coordinates (col the q, row the r).
 */
export interface GridSquare {
  col: number;
  row: number;
}

/** How the campaign counts: diagonal steps (as the ruler does) and its cones' angle; and the map's grid. */
export interface TemplateRules {
  diagonals: Diagonals;
  coneDegrees: number;
  /** Squares (missing) or hexes, which an area covers and counts in instead. */
  shape?: GridShape;
}

/** An area template as placed: its shape, where it starts, the way it points, and its size in squares. */
export interface Template {
  shape: TemplateShape;
  origin: TemplateOrigin;
  /**
   * A point the area points toward (a cone or line), the corner a square reaches toward, or where a line of fire ends;
   * unused by a circle.
   */
  toward: BoardPoint;
  /** Its radius (circle), length (cone, line, line of fire) or side (square), in squares. */
  size: number;
  /**
   * How high a line of fire's target is above the ground, in squares, as its placer saw it (they may see what others
   * do not); missing without one (the ground).
   */
  towardElevation?: number;
}

/** The squares an area covers, and the point it is measured from. */
export interface TemplateArea {
  squares: GridSquare[];
  /** "col,row" of each square, to look one up. */
  keys: ReadonlySet<string>;
  /** Where a cone or line has its point; a circle's or square's origin. */
  apex: BoardPoint;
}

/** A square's key, "col,row". */
export function squareKey(col: number, row: number): string {
  return `${col},${row}`;
}

/** A box of squares, columns {@code left..right} and rows {@code top..bottom}, inclusive. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Where an area pressed at {@code point} starts: on a PC's or NPC's disc (but for a square), its footprint; with Alt,
 * the pointer itself; else the nearest grid corner (a circle, a square), the nearest grid corner or middle of a
 * square's side (a cone, a line area: from a side's middle one points straight along a row or column), or the middle
 * of the square under it (a line of fire, as the ruler's ends).
 */
export function templateOrigin(
  shape: TemplateShape,
  point: BoardPoint,
  tokens: readonly (SizedPoint & { id?: string })[],
  free: boolean,
  radius: number,
  square: number,
  grid: GridShape = 'SQUARES',
): TemplateOrigin {
  if (free) {
    return { x: point.x, y: point.y };
  }
  if (shape !== 'SQUARE') {
    let nearest: (SizedPoint & { id?: string }) | null = null;
    let nearestDistance = Infinity;
    for (const token of tokens) {
      const distance = Math.hypot(token.x - point.x, token.y - point.y);
      if (distance <= radius * (token.size ?? 1) && distance <= nearestDistance) {
        nearest = token;
        nearestDistance = distance;
      }
    }
    if (nearest) {
      return {
        x: nearest.x,
        y: nearest.y,
        size: footprintSquares(nearest.size ?? 1),
        ...(nearest.id ? { tokenId: nearest.id } : {}),
        ...(nearest.elevation ? { elevation: nearest.elevation } : {}),
      };
    }
  }
  if (isHexes(grid)) {
    return hexOrigin(shape, point, grid);
  }
  if (shape === 'LINE_OF_FIRE') {
    return {
      x: (Math.floor(point.x / square) + 0.5) * square,
      y: (Math.floor(point.y / square) + 0.5) * square,
    };
  }
  const step = shape === 'CONE' || shape === 'LINE' ? square / 2 : square;
  let x = Math.round(point.x / step) * step;
  let y = Math.round(point.y / step) * step;
  if (step < square && !onGrid(x, square) && !onGrid(y, square)) {
    // A square's middle: to whichever of its sides' middles the pointer is nearer.
    if (Math.abs(point.x - x) >= Math.abs(point.y - y)) {
      x += point.x >= x ? step : -step;
    } else {
      y += point.y >= y ? step : -step;
    }
  }
  return { x, y };
}

/**
 * The size of an area pressed at {@code origin} and dragged to {@code pointer}, in squares: whole squares, as far as
 * the pointer really is (so the shape drawn reaches it), or, under "alternate", as the ruler counts to the square under
 * the pointer (1, 2, 1...); with Alt, as far as the pointer is. At least one square; at most
 * {@link MAX_TEMPLATE_SQUARES}.
 */
export function templateSize(
  shape: TemplateShape,
  origin: TemplateOrigin,
  pointer: BoardPoint,
  rules: TemplateRules,
  square: number,
  free: boolean,
): number {
  const size = rawSize(shape, origin, pointer, rules, square, free);
  return Math.min(MAX_TEMPLATE_SQUARES, Math.max(free ? 0.1 : 1, size));
}

function rawSize(
  shape: TemplateShape,
  origin: TemplateOrigin,
  pointer: BoardPoint,
  rules: TemplateRules,
  square: number,
  free: boolean,
): number {
  if (isHexes(rules.shape) && shape !== 'SQUARE') {
    return hexSize(shape, origin, pointer, rules.shape, free);
  }
  const p = { x: pointer.x / square, y: pointer.y / square };
  if (shape === 'SQUARE') {
    const dx = p.x - origin.x / square;
    const dy = p.y - origin.y / square;
    return free
      ? Math.max(Math.abs(dx), Math.abs(dy))
      : Math.max(Math.abs(Math.round(dx)), Math.abs(Math.round(dy)));
  }
  const col = Math.floor(p.x);
  const row = Math.floor(p.y);
  const trueDistance = measuredStraight(rules.diagonals);
  if (shape === 'CIRCLE' && origin.size) {
    if (free || trueDistance) {
      const far = Math.hypot(p.x - origin.x / square, p.y - origin.y / square) - origin.size / 2;
      return free ? far : Math.round(far);
    }
    const box = footprintBox(origin, square);
    return squaresBetween(
      boxSteps(col, box.left, box.right),
      boxSteps(row, box.top, box.bottom),
      rules.diagonals,
    );
  }
  const apex = shape === 'CIRCLE' ? origin : apexOf(origin, pointer, square);
  const a = { x: apex.x / square, y: apex.y / square };
  if (free || trueDistance) {
    const far = Math.hypot(p.x - a.x, p.y - a.y);
    return free ? far : Math.round(far);
  }
  return squaresBetween(pointSteps(a.x, col), pointSteps(a.y, row), rules.diagonals);
}

/**
 * The squares an area covers, on a map where tokens go on the squares: those at least half inside its real shape
 * ({@link templateShape}, D&D 5e's rule), so a circle is round. Under "alternate" a square is within reach when the
 * ruler counts it within the size instead (1, 2, 1...: Pathfinder's), so a circle is an octagon. A cone (its angle the
 * campaign's) also takes the squares its middle line runs through, so it never misses those at its point. A line area,
 * a square wide, takes the squares whose middles it covers (along a grid line, half of each row on either side: both).
 * An area from a PC or NPC never takes the squares the token stands on.
 */
export function templateArea(
  template: Template,
  rules: TemplateRules,
  square: number,
): TemplateArea {
  const { shape, origin, size } = template;
  const squares: GridSquare[] = [];
  if (shape === 'LINE_OF_FIRE') {
    return result(squares, origin); // a thin line covers no squares: it catches whom it touches
  }
  if (isHexes(rules.shape)) {
    return hexArea(template, rules, rules.shape);
  }
  const add = (col: number, row: number) => squares.push({ col, row });
  const trueDistance = measuredStraight(rules.diagonals);
  if (shape === 'CIRCLE') {
    const point = { x: origin.x / square, y: origin.y / square };
    const box = origin.size ? footprintBox(origin, square) : null;
    const reach = Math.ceil(size) + 1;
    const left = box ? box.left - reach : Math.floor(point.x) - reach;
    const top = box ? box.top - reach : Math.floor(point.y) - reach;
    const right = box ? box.right + reach : Math.floor(point.x) + reach;
    const bottom = box ? box.bottom + reach : Math.floor(point.y) + reach;
    for (let col = left; col <= right; col++) {
      for (let row = top; row <= bottom; row++) {
        if (box && col >= box.left && col <= box.right && row >= box.top && row <= box.bottom) {
          continue; // the token's own squares
        }
        const inside = trueDistance
          ? covered(
              col,
              row,
              (x, y) => Math.hypot(x - point.x, y - point.y) <= radius(template) + EPS,
            )
          : steps(col, row, point, box, rules.diagonals) <= size + EPS;
        if (inside) {
          add(col, row);
        }
      }
    }
    return result(squares, origin);
  }
  const apex =
    shape === 'SQUARE' ? { x: origin.x, y: origin.y } : apexOf(origin, template.toward, square);
  const a = { x: apex.x / square, y: apex.y / square };
  const dx = template.toward.x - origin.x;
  const dy = template.toward.y - origin.y;
  if (shape === 'SQUARE') {
    const x1 = dx >= 0 ? a.x : a.x - size;
    const y1 = dy >= 0 ? a.y : a.y - size;
    for (let col = Math.floor(x1); col < Math.ceil(x1 + size); col++) {
      for (let row = Math.floor(y1); row < Math.ceil(y1 + size); row++) {
        if (
          covered(
            col,
            row,
            (x, y) =>
              x >= x1 - EPS && x <= x1 + size + EPS && y >= y1 - EPS && y <= y1 + size + EPS,
          )
        ) {
          add(col, row);
        }
      }
    }
    return result(squares, apex);
  }
  const { ux, uy } = heading(template);
  // The token it starts from stands on its own squares, which are not in it.
  const box = origin.size ? footprintBox(origin, square) : null;
  const cosHalf = Math.cos(halfAngle(rules.coneDegrees));
  const withinAngle = (x: number, y: number) => {
    const vx = x - a.x;
    const vy = y - a.y;
    const far = Math.hypot(vx, vy);
    return (
      far > EPS &&
      (vx * ux + vy * uy) / far >= cosHalf - EPS &&
      (!trueDistance || far <= size + EPS)
    );
  };
  // A cone's middle line: as long as the size as far as it really is; else as far as the ruler's count of the size can
  // go, the ruler's count then saying where it ends.
  const axisLength = trueDistance ? size : size * Math.SQRT2 + 1;
  const onAxis = (col: number, row: number) =>
    crossing(a, ux, uy, axisLength, col, row) > MIN_CROSSING;
  const onLine = (col: number, row: number) => {
    const vx = col + 0.5 - a.x;
    const vy = row + 0.5 - a.y;
    const along = vx * ux + vy * uy;
    return (
      along > EPS &&
      Math.abs(vx * uy - vy * ux) <= LINE_WIDTH / 2 + EPS &&
      (!trueDistance || along <= size + EPS)
    );
  };
  const reach = Math.ceil(size) + 1;
  for (let col = Math.floor(a.x) - reach; col <= Math.floor(a.x) + reach; col++) {
    for (let row = Math.floor(a.y) - reach; row <= Math.floor(a.y) + reach; row++) {
      const near =
        trueDistance ||
        squaresBetween(pointSteps(a.x, col), pointSteps(a.y, row), rules.diagonals) <= size + EPS;
      const inside =
        shape === 'CONE' ? covered(col, row, withinAngle) || onAxis(col, row) : onLine(col, row);
      const own = box && col >= box.left && col <= box.right && row >= box.top && row <= box.bottom;
      if (near && inside && !own) {
        add(col, row);
      }
    }
  }
  return result(squares, apex);
}

/**
 * Where a cone or line area has its point: where it was pressed, or, from a PC or NPC, on its edge the way it points:
 * half its squares across from its middle (half a square for a token of one square, one for one of 2×2), wherever the
 * token stands and whatever the map snaps to.
 */
export function apexOf(origin: TemplateOrigin, toward: BoardPoint, square: number): BoardPoint {
  if (!origin.size) {
    return { x: origin.x, y: origin.y };
  }
  const { ux, uy } = heading({ origin, toward });
  const half = (origin.size / 2) * square;
  return { x: origin.x + ux * half, y: origin.y + uy * half };
}

/**
 * Which way a cone or line area points, as a unit step: from where it was pressed (a PC's or NPC's middle) toward the
 * point it reaches; to the right when the two are one.
 */
export function heading(template: Pick<Template, 'origin' | 'toward'>): { ux: number; uy: number } {
  const dx = template.toward.x - template.origin.x;
  const dy = template.toward.y - template.origin.y;
  const length = Math.hypot(dx, dy);
  return length > EPS ? { ux: dx / length, uy: dy / length } : { ux: 1, uy: 0 };
}

/**
 * An area's real shape, as the points round its edge in board pixels: a circle round its centre (from a PC or NPC,
 * round its middle, as far beyond its edge as its size), a cone from its point at the campaign's angle, a square from
 * corner to corner, a line area a square wide from its point; a line of fire, its two ends. It is the outline drawn; where tokens are not put on the squares,
 * a PC or NPC is inside when it overlaps it ({@link tokensTouched}).
 */
export function templateShape(
  template: Template,
  rules: TemplateRules,
  square: number,
): BoardPoint[] {
  const { shape, origin } = template;
  const reach = template.size * square;
  if (shape === 'LINE_OF_FIRE') {
    return [
      { x: origin.x, y: origin.y },
      { x: template.toward.x, y: template.toward.y },
    ];
  }
  if (shape === 'CIRCLE') {
    return isHexes(rules.shape)
      ? hexRing(origin, radius(template) * square, rules.shape)
      : arc(origin, radius(template) * square, 0, 2 * Math.PI, CIRCLE_POINTS);
  }
  const apex =
    shape === 'SQUARE' ? { x: origin.x, y: origin.y } : apexOf(origin, template.toward, square);
  const dx = template.toward.x - apex.x;
  const dy = template.toward.y - apex.y;
  if (shape === 'SQUARE') {
    const x = dx >= 0 ? apex.x : apex.x - reach;
    const y = dy >= 0 ? apex.y : apex.y - reach;
    return [
      { x, y },
      { x: x + reach, y },
      { x: x + reach, y: y + reach },
      { x, y: y + reach },
    ];
  }
  const { ux, uy } = heading(template);
  if (shape === 'CONE') {
    const angle = Math.atan2(uy, ux);
    const half = halfAngle(rules.coneDegrees);
    const steps = Math.max(4, Math.ceil((CIRCLE_POINTS * half) / Math.PI));
    return [apex, ...arc(apex, reach, angle - half, angle + half, steps)];
  }
  const hx = (-uy * LINE_WIDTH * square) / 2;
  const hy = (ux * LINE_WIDTH * square) / 2;
  return [
    { x: apex.x + hx, y: apex.y + hy },
    { x: apex.x + hx + ux * reach, y: apex.y + hy + uy * reach },
    { x: apex.x - hx + ux * reach, y: apex.y - hy + uy * reach },
    { x: apex.x - hx, y: apex.y - hy },
  ];
}

/**
 * The PCs and NPCs an area catches where tokens are not put on the squares: those whose disc ({@code radius} for a
 * token of one square) overlaps its real shape ({@link templateShape}), but for the one it starts from.
 */
export function tokensTouched<T extends Pick<Token, 'id' | 'x' | 'y' | 'size'>>(
  shape: readonly BoardPoint[],
  tokens: readonly T[],
  originTokenId: string | undefined,
  radius: number,
): T[] {
  return tokens.filter(
    (token) =>
      token.id !== originTokenId &&
      (contains(shape, token) || distanceToEdge(shape, token) < radius * sizeOf(token)),
  );
}

/**
 * The PCs and NPCs an area catches where tokens go on the squares: those with any square of their footprint in it (the
 * rule that says whether the players see a big NPC), but for the one it starts from.
 */
export function tokensInside<T extends Pick<Token, 'id' | 'x' | 'y' | 'size'>>(
  area: TemplateArea,
  tokens: readonly T[],
  originTokenId: string | undefined,
  square: number,
  grid: GridShape = 'SQUARES',
): T[] {
  const keyOf = (centre: BoardPoint) => {
    if (isHexes(grid)) {
      const hex = hexAt(grid, centre.x, centre.y);
      return squareKey(hex.q, hex.r);
    }
    return squareKey(Math.floor(centre.x / square), Math.floor(centre.y / square));
  };
  return tokens.filter(
    (token) =>
      token.id !== originTokenId &&
      footprintCentres(token.x, token.y, sizeOf(token), square, grid).some((centre) =>
        area.keys.has(keyOf(centre)),
      ),
  );
}

/**
 * How far a circle reaches from its centre, in squares: its size, and from a PC or NPC half the token's squares across
 * besides, as it reaches its size beyond the token's edge.
 */
function radius(template: Template): number {
  return template.size + (template.origin.size ?? 0) / 2;
}

/**
 * Whether areas are measured as far as they really are, as their shapes are drawn: but under "alternate", where they
 * reach as far as the ruler counts (1, 2, 1...), which is near it. Under "each counts 1" the ruler's count would make
 * a circle a block of squares, and a cone or line along a diagonal reach beyond its shape.
 */
function measuredStraight(diagonals: Diagonals): boolean {
  return diagonals !== 'ALTERNATE';
}

/** Points along an arc round {@code centre}, {@code steps} apart, both ends included unless it goes all the way round. */
function arc(
  centre: BoardPoint,
  radius: number,
  from: number,
  to: number,
  steps: number,
): BoardPoint[] {
  const count = to - from >= 2 * Math.PI - EPS ? steps : steps + 1;
  return Array.from({ length: count }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) };
  });
}

/** Whether a point is inside a shape given by the points round its edge. */
function contains(shape: readonly BoardPoint[], p: BoardPoint): boolean {
  let inside = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const a = shape[i];
    const b = shape[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** How far a point is from the nearest edge of a shape given by the points round it. */
function distanceToEdge(shape: readonly BoardPoint[], p: BoardPoint): number {
  let nearest = Infinity;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    nearest = Math.min(
      nearest,
      distanceToSegment(p.x, p.y, shape[j].x, shape[j].y, shape[i].x, shape[i].y),
    );
  }
  return nearest;
}

/**
 * How long a stretch of the line from {@code p} along ({@code ux}, {@code uy}), {@code far} long, lies in a square
 * (its sides included, so a line along a grid line lies in the squares on both sides), in squares.
 */
function crossing(
  p: BoardPoint,
  ux: number,
  uy: number,
  far: number,
  col: number,
  row: number,
): number {
  let start = 0;
  let end = far;
  for (const [at, step, low] of [
    [p.x, ux, col],
    [p.y, uy, row],
  ]) {
    if (Math.abs(step) < EPS) {
      if (at < low - EPS || at > low + 1 + EPS) {
        return 0;
      }
      continue;
    }
    const enter = (low - EPS - at) / step;
    const leave = (low + 1 + EPS - at) / step;
    start = Math.max(start, Math.min(enter, leave));
    end = Math.min(end, Math.max(enter, leave));
  }
  return Math.max(0, end - start);
}

/**
 * Half a cone's angle, in radians. 53° stands for "as wide as it is long" (D&D 5e), which is 2·atan(½), 53.13°: the
 * exact angle, so that a cone's first square, from the middle of a side, is half covered.
 */
function halfAngle(degrees: number): number {
  return degrees === DEFAULT_CONE_DEGREES ? Math.atan(0.5) : (degrees / 2) * (Math.PI / 180);
}

function result(squares: GridSquare[], apex: BoardPoint): TemplateArea {
  return { squares, keys: new Set(squares.map((s) => squareKey(s.col, s.row))), apex };
}

/** The squares of a token's footprint, round its middle, as whole columns and rows. */
function footprintBox(origin: TemplateOrigin, square: number): Box {
  const across = origin.size ?? 1;
  const left = Math.round(origin.x / square - across / 2);
  const top = Math.round(origin.y / square - across / 2);
  return { left, top, right: left + across - 1, bottom: top + across - 1 };
}

/** Whole steps along one axis from a point (in squares) to a column or row: the squares next to it are one away. */
function pointSteps(at: number, cell: number): number {
  return Math.floor(Math.abs(cell + 0.5 - at) + 0.5 + EPS);
}

/** Whole steps along one axis from a footprint's columns or rows to another: none within them. */
function boxSteps(cell: number, low: number, high: number): number {
  return cell < low ? low - cell : cell > high ? cell - high : 0;
}

/** How far the ruler counts a square from a point or a footprint, in squares. */
function steps(
  col: number,
  row: number,
  point: BoardPoint,
  box: Box | null,
  diagonals: Diagonals,
): number {
  return box
    ? squaresBetween(
        boxSteps(col, box.left, box.right),
        boxSteps(row, box.top, box.bottom),
        diagonals,
      )
    : squaresBetween(pointSteps(point.x, col), pointSteps(point.y, row), diagonals);
}

/**
 * Where a line of fire from {@code origin} ends for a pointer at {@code pointer}, and how long it is: on the middle of
 * the PC or NPC under the pointer (one the placer sees, not the one it starts from), else on the middle of the square
 * under it, or with Alt on the pointer itself. Its length is what the ruler measures between the two, the campaign's
 * diagonals counting, at most {@link MAX_LINE_OF_FIRE_SQUARES}, a target higher or lower than the shooter too; with it
 * goes how high the target is ({@code towardElevation}; missing on the ground, as on a bare square).
 */
export function lineOfFireTo(
  origin: TemplateOrigin,
  pointer: BoardPoint,
  tokens: readonly (SizedPoint & { id?: string })[],
  free: boolean,
  diagonals: Diagonals,
  radius: number,
  square: number,
  grid: GridShape = 'SQUARES',
): { toward: BoardPoint; size: number; towardElevation?: number } {
  const end = rulerEnd(
    pointer,
    tokens.filter((token) => !origin.tokenId || token.id !== origin.tokenId),
    free,
    radius,
  );
  const start: RulerEnd = {
    x: origin.x,
    y: origin.y,
    free,
    ...(origin.size ? { size: origin.size } : {}),
    ...(origin.elevation !== undefined ? { elevation: origin.elevation } : {}),
  };
  const [from, to] = placeEnds(start, end, square, grid);
  const [fromLevel, toLevel] = nearestLevels(endLevels(start), endLevels(end));
  // A token's middle as it is; any other end on the middle of its square, as the ruler counts it.
  const toward = end.size === undefined ? to : { x: end.x, y: end.y };
  const size = Math.min(
    MAX_LINE_OF_FIRE_SQUARES,
    measureSquares(from, to, diagonals, square, toLevel - fromLevel, grid),
  );
  return end.elevation ? { toward, size, towardElevation: end.elevation } : { toward, size };
}

/** Whom a line of fire catches: the PC or NPC it ends on, and those in the way. */
export interface LineOfFireCatch<T> {
  target: T | null;
  inTheWay: T[];
}

/**
 * Whom a line of fire catches of the PCs and NPCs shown ({@code radius} the disc of a token of one square): its
 * target, the one whose disc its end lies on (the nearest middle of several), and those in the way, whose discs it
 * touches between its ends. The one it starts from never counts, and neither do those standing where it starts or ends
 * (a rider on a mount, a swarm round its target), whose discs hold one of its ends. Up and down, the line runs from the
 * middle of the shooter's height to the middle of its target's (the ground at a bare end), and a PC or NPC is in the way
 * only where the line passes its disc within its height: an arrow at a harpy flies over the fighter in between.
 */
export function lineOfFireCatch<T extends Pick<Token, 'id' | 'x' | 'y' | 'size' | 'elevation'>>(
  template: Template,
  tokens: readonly T[],
  radius: number,
): LineOfFireCatch<T> {
  const from = template.origin;
  const to = template.toward;
  const others = tokens.filter((token) => token.id !== from.tokenId);
  const reach = (token: T) => radius * sizeOf(token);
  const holds = (token: T, point: BoardPoint) =>
    Math.hypot(token.x - point.x, token.y - point.y) <= reach(token) + EPS;
  const aimedAt = template.towardElevation;
  const nearer = (token: T, than: T) => {
    const distance = Math.hypot(token.x - to.x, token.y - to.y);
    const thanDistance = Math.hypot(than.x - to.x, than.y - to.y);
    // Of two as near (a harpy over a goblin), the one as high as its placer aimed.
    return (
      distance < thanDistance ||
      (distance === thanDistance &&
        (token.elevation ?? 0) === aimedAt &&
        (than.elevation ?? 0) !== aimedAt)
    );
  };
  let target: T | null = null;
  for (const token of others) {
    if (holds(token, to) && (!target || nearer(token, target))) {
      target = token;
    }
  }
  const startHeight = from.size
    ? (from.elevation ?? 0) + heightOf(from.size) / 2
    : (from.elevation ?? 0);
  const endHeight = target
    ? (aimedAt ?? elevationOf(target)) + heightOf(target.size) / 2
    : (aimedAt ?? 0);
  const inTheWay = others.filter(
    (token) =>
      token !== target &&
      !holds(token, from) &&
      !holds(token, to) &&
      distanceToSegment(token.x, token.y, from.x, from.y, to.x, to.y) < reach(token) &&
      passesWithin(token, from, to, reach(token), startHeight, endHeight),
  );
  return { target, inTheWay };
}

/**
 * How much higher (lower when negative) a line of fire's end is than its start, in squares, as the ruler counts it:
 * between the levels of the shooter and the target nearest each other; from or to a bare square, the ground.
 */
export function lineOfFireRise(
  template: Template,
  target: Pick<Token, 'size' | 'elevation'> | null,
): number {
  const end = target
    ? { elevation: template.towardElevation ?? elevationOf(target), levels: levelsOf(target.size) }
    : { elevation: template.towardElevation ?? 0, levels: 1 };
  const [from, to] = nearestLevels(endLevels(template.origin), end);
  return to - from;
}

/**
 * Whether a line from {@code from}, {@code startHeight} squares up, to {@code to}, {@code endHeight} up, is within the
 * height of a PC or NPC (from its height above the ground, as tall as it is wide) where it passes over its disc
 * ({@code reach} pixels round its middle).
 */
function passesWithin(
  token: Pick<Token, 'x' | 'y' | 'size' | 'elevation'>,
  from: BoardPoint,
  to: BoardPoint,
  reach: number,
  startHeight: number,
  endHeight: number,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length2 = dx * dx + dy * dy;
  // Where along the line (0 at its start, 1 at its end) it is within the disc: a quadratic's roots.
  let enters = 0;
  let leaves = 1;
  if (length2 > EPS) {
    const fx = from.x - token.x;
    const fy = from.y - token.y;
    const b = (fx * dx + fy * dy) / length2;
    const c = (fx * fx + fy * fy - reach * reach) / length2;
    const root = Math.sqrt(Math.max(0, b * b - c));
    enters = Math.max(0, -b - root);
    leaves = Math.min(1, -b + root);
  }
  const heightAt = (t: number) => startHeight + (endHeight - startHeight) * t;
  const low = Math.min(heightAt(enters), heightAt(leaves));
  const high = Math.max(heightAt(enters), heightAt(leaves));
  const bottom = elevationOf(token);
  const top = bottom + heightOf(token.size);
  return high >= bottom - EPS && low <= top + EPS;
}

/**
 * Whom an area catches, up and down too: it reaches as far above and below the levels it starts from (those of the PC
 * or NPC it was pressed on, or the ground) as it reaches across: a cone, line area or square as high as it is long; a
 * circle is a ball, as wide at each height as the ruler allows there, so its whole radius at its own height and less
 * further up or down (under "each counts 1", as the ruler counts, the same all the way). {@code flat} says whom an area
 * catches on the ground, as drawn; it is asked once for each height the PCs and NPCs stand at.
 */
export function caughtAtHeights<T extends Pick<Token, 'size' | 'elevation'>>(
  template: Template,
  tokens: readonly T[],
  diagonals: Diagonals,
  flat: (template: Template, tokens: readonly T[]) => T[],
): T[] {
  const from = endLevels(template.origin);
  const byGap = new Map<number, T[]>();
  for (const token of tokens) {
    const gap = levelGap(from, levelsAt(token));
    byGap.set(gap, [...(byGap.get(gap) ?? []), token]);
  }
  const caught = new Set<T>();
  for (const [gap, standing] of byGap) {
    const reach = gap === 0 ? template.size : widthAtHeight(template, gap, diagonals);
    if (reach === null) {
      continue;
    }
    for (const token of flat(
      reach === template.size ? template : { ...template, size: reach },
      standing,
    )) {
      caught.add(token);
    }
  }
  return tokens.filter((token) => caught.has(token));
}

/**
 * How far across an area reaches {@code gap} squares above or below where it starts, in squares; null when it does
 * not reach that high. A circle narrows as a ball does, the way the ruler counts; the other shapes reach as high as
 * their size, as wide all the way.
 */
function widthAtHeight(template: Template, gap: number, diagonals: Diagonals): number | null {
  if (gap > template.size) {
    return null;
  }
  if (template.shape !== 'CIRCLE') {
    return template.size;
  }
  // The widest whole tenth of a square across that the ruler counts within the radius together with the gap.
  for (let tenths = Math.round(template.size * 10); tenths > 0; tenths--) {
    if (squaresBetween(tenths / 10, 0, diagonals, gap) <= template.size + EPS) {
      return tenths / 10;
    }
  }
  return null;
}

/**
 * Where a line from {@code from} to {@code to} crosses the walls given (those that block the view, the caller picks),
 * in order from its start; where it passes the corner two walls share, once.
 */
export function wallCrossings(
  from: BoardPoint,
  to: BoardPoint,
  walls: readonly Segment[],
): BoardPoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const found: { t: number; at: BoardPoint }[] = [];
  for (const wall of walls) {
    const wx = wall.x2 - wall.x1;
    const wy = wall.y2 - wall.y1;
    const denominator = dx * wy - dy * wx;
    if (Math.abs(denominator) < EPS) {
      continue; // along the wall, or no line at all: it crosses nothing there
    }
    const t = ((wall.x1 - from.x) * wy - (wall.y1 - from.y) * wx) / denominator;
    const u = ((wall.x1 - from.x) * dy - (wall.y1 - from.y) * dx) / denominator;
    if (t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS) {
      found.push({ t, at: { x: from.x + t * dx, y: from.y + t * dy } });
    }
  }
  found.sort((a, b) => a.t - b.t);
  const crossings: BoardPoint[] = [];
  for (const { at } of found) {
    const last = crossings[crossings.length - 1];
    if (!last || Math.hypot(at.x - last.x, at.y - last.y) > SAME_CROSSING) {
      crossings.push(at);
    }
  }
  return crossings;
}

// ---- on hex maps ----

/**
 * {@link templateOrigin} on hexes, but for a PC or NPC: a line of fire from the middle of the hex under the pointer,
 * as the ruler's ends; any other area from the nearer of that middle and the nearest corner, where three hexes meet.
 * A cone or line from a hex's middle is from that hex, as from a PC or NPC of one hex: it starts on the hex's edge,
 * the way it points, and leaves the hex out, so it takes whole hexes along a row.
 */
function hexOrigin(
  shape: TemplateShape,
  point: BoardPoint,
  grid: 'HEX_FLAT' | 'HEX_POINTY',
): TemplateOrigin {
  const middle = hexCentre(grid, hexAt(grid, point.x, point.y));
  if (shape === 'LINE_OF_FIRE') {
    return middle;
  }
  const corner = nearestHexCorner(grid, point.x, point.y);
  const squared = (p: BoardPoint) => (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
  if (squared(corner) < squared(middle)) {
    return corner;
  }
  return shape === 'CONE' || shape === 'LINE' ? { ...middle, size: 1 } : middle;
}

/**
 * {@link templateSize} on hexes, but for a square: a circle reaches as far as the ruler counts, to the hex under the
 * pointer (whole hexes, the hex taken in) or, with Alt, to the pointer; from a PC or NPC, from the nearest hex it
 * stands on. A cone or line is as long as the pointer is far, in hexes across.
 */
function hexSize(
  shape: TemplateShape,
  origin: TemplateOrigin,
  pointer: BoardPoint,
  grid: 'HEX_FLAT' | 'HEX_POINTY',
  free: boolean,
): number {
  if (shape === 'CIRCLE') {
    const under = hexAt(grid, pointer.x, pointer.y);
    if (origin.size) {
      const own = hexFootprint(grid, origin.x, origin.y, origin.size);
      return free
        ? Math.min(...own.map((hex) => hexDistance(grid, hexCentre(grid, hex), pointer)))
        : Math.min(...own.map((hex) => hexSteps(hex, under)));
    }
    return free
      ? hexDistance(grid, origin, pointer)
      : Math.ceil(hexDistance(grid, origin, hexCentre(grid, under)) - EPS);
  }
  const apex = apexOf(origin, pointer, HEX_WIDTH);
  const far = Math.hypot(pointer.x - apex.x, pointer.y - apex.y) / HEX_WIDTH;
  return free ? far : Math.round(far);
}

/**
 * {@link templateArea} on hexes: a circle takes the hexes the ruler counts within its size (from a PC or NPC, from
 * the nearest hex it stands on), so it is a hexagon of hexes; a cone, a line or a square the hexes at least half
 * inside its real shape, a cone also those its middle line runs through. An area from a PC or NPC never takes the
 * hexes the token stands on.
 */
function hexArea(
  template: Template,
  rules: TemplateRules,
  grid: 'HEX_FLAT' | 'HEX_POINTY',
): TemplateArea {
  const { shape, origin, size } = template;
  const own = origin.size ? hexFootprint(grid, origin.x, origin.y, origin.size) : [];
  const ownKeys = new Set(own.map((hex) => squareKey(hex.q, hex.r)));
  const hexes: Hex[] = [];
  const take = (hex: Hex) => {
    const key = squareKey(hex.q, hex.r);
    if (!ownKeys.has(key)) {
      ownKeys.add(key); // taken once
      hexes.push(hex);
    }
  };
  if (shape === 'CIRCLE') {
    const middle = hexAt(grid, origin.x, origin.y);
    for (const hex of hexesWithin(middle, Math.ceil(size) + (origin.size ?? 0) + 2)) {
      const within = own.length
        ? Math.min(...own.map((cell) => hexSteps(cell, hex))) <= size + EPS
        : hexDistance(grid, origin, hexCentre(grid, hex)) <= size + EPS;
      if (within) {
        take(hex);
      }
    }
    return result(asSquares(hexes), origin);
  }
  const apex =
    shape === 'SQUARE' ? { x: origin.x, y: origin.y } : apexOf(origin, template.toward, HEX_WIDTH);
  const outline = templateShape(template, rules, HEX_WIDTH);
  const xs = outline.map((p) => p.x);
  const ys = outline.map((p) => p.y);
  const [left, right] = [Math.min(...xs) - HEX_RADIUS, Math.max(...xs) + HEX_RADIUS];
  const [top, bottom] = [Math.min(...ys) - HEX_RADIUS, Math.max(...ys) + HEX_RADIUS];
  const middle = hexAt(grid, apex.x, apex.y);
  const reach = Math.ceil((Math.max(right - left, bottom - top) / HEX_WIDTH) * 1.2) + 2;
  for (const hex of hexesWithin(middle, reach)) {
    const centre = hexCentre(grid, hex);
    if (
      centre.x >= left &&
      centre.x <= right &&
      centre.y >= top &&
      centre.y <= bottom &&
      hexCovered(grid, centre, (x, y) => contains(outline, { x, y }))
    ) {
      take(hex);
    }
  }
  if (shape === 'CONE') {
    // Its middle line, stepped along a little past its point, so a hex only touched at its corner is not taken.
    const { ux, uy } = heading(template);
    const length = size * HEX_WIDTH;
    for (let along = AXIS_STEP; along <= length; along += AXIS_STEP) {
      take(hexAt(grid, apex.x + ux * along, apex.y + uy * along));
    }
  }
  return result(asSquares(hexes), apex);
}

/** How far apart the points tried along a cone's middle line are, in board pixels. */
const AXIS_STEP = 2;

/** Hexes as the cells of an area: col the q, row the r. */
function asSquares(hexes: readonly Hex[]): GridSquare[] {
  return hexes.map((hex) => ({ col: hex.q, row: hex.r }));
}

/**
 * A circle's real shape on hexes: the hexagon the ruler counts within {@code reach} pixels of its centre, its corners
 * the way the hexes' neighbours lie.
 */
function hexRing(centre: BoardPoint, reach: number, grid: 'HEX_FLAT' | 'HEX_POINTY'): BoardPoint[] {
  const first = grid === 'HEX_FLAT' ? Math.PI / 6 : 0;
  return Array.from({ length: 6 }, (_, i) => {
    const angle = first + (i * Math.PI) / 3;
    return { x: centre.x + reach * Math.cos(angle), y: centre.y + reach * Math.sin(angle) };
  });
}

/** Points spread evenly over a pointy-top hex round its middle, to tell how much of it a shape covers. */
const HEX_SAMPLES: readonly BoardPoint[] = (() => {
  const points: BoardPoint[] = [];
  const steps = 8;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const x = -HEX_WIDTH / 2 + ((i + 0.5) * HEX_WIDTH) / steps;
      const y = -HEX_RADIUS + ((j + 0.5) * 2 * HEX_RADIUS) / steps;
      if (Math.abs(y) <= HEX_RADIUS - Math.abs(x) / Math.sqrt(3)) {
        points.push({ x, y });
      }
    }
  }
  return points;
})();

/** Whether at least half of the hex round {@code centre} is inside a shape, tried at points spread evenly over it. */
function hexCovered(
  grid: 'HEX_FLAT' | 'HEX_POINTY',
  centre: BoardPoint,
  inside: (x: number, y: number) => boolean,
): boolean {
  let count = 0;
  for (const { x, y } of HEX_SAMPLES) {
    // Flat-top hexes are pointy-top ones mirrored along the diagonal.
    const [dx, dy] = grid === 'HEX_FLAT' ? [y, x] : [x, y];
    if (inside(centre.x + dx, centre.y + dy)) {
      count++;
    }
  }
  return count * 2 >= HEX_SAMPLES.length;
}

/** Whether at least half of a square is inside a shape, tried at points spread evenly over it. */
function covered(col: number, row: number, inside: (x: number, y: number) => boolean): boolean {
  let count = 0;
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < SAMPLES; j++) {
      if (inside(col + (i + 0.5) / SAMPLES, row + (j + 0.5) / SAMPLES)) {
        count++;
      }
    }
  }
  return count * 2 >= SAMPLES * SAMPLES;
}

function onGrid(value: number, square: number): boolean {
  return Math.abs(value / square - Math.round(value / square)) < EPS;
}
