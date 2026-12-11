import type { Diagonals, TemplateShape, Token } from '../core/models';
import { footprintCentres, footprintSquares, sizeOf } from '../core/token-size';
import { BoardPoint, SizedPoint, squaresBetween } from './distances';

/** The shapes in the order the Play section offers them. */
export const TEMPLATE_SHAPES: readonly TemplateShape[] = ['CIRCLE', 'CONE', 'SQUARE', 'LINE'];

/** A cone's angle when the campaign gives none: as wide as it is long, as D&D 5e's. */
export const DEFAULT_CONE_DEGREES = 53;

/** The most squares an area may reach (radius, length or side), as the server takes it. */
export const MAX_TEMPLATE_SQUARES = 100;

/** Points tried across and down each square, to tell whether at least half of it is covered. */
const SAMPLES = 6;
const EPS = 1e-6;
/** How wide a line area is, in squares. */
const LINE_WIDTH = 1;
/**
 * How far a line area's middle line is moved off a grid line it would run along (down, and right), in squares: so
 * that it takes the row below or the column to the right, not both.
 */
const LINE_NUDGE = 1e-4;
/** How long a stretch of a cone's middle line a square must hold to count, in squares: not a corner touched. */
const MIN_CROSSING = 1e-3;

/**
 * Where an area starts: a point (a grid corner, or the middle of a square's side, or anywhere with Alt), or the
 * footprint of the PC or NPC it was pressed on, by the token's middle and its footprint's squares across.
 */
export interface TemplateOrigin extends BoardPoint {
  /** The footprint's squares across, when the area starts from a token; missing for a point. */
  size?: number;
  /** The token it starts from, which is never inside it. */
  tokenId?: string;
}

/** A square of the board, by column and row (the square from col·S to (col+1)·S across). */
export interface GridSquare {
  col: number;
  row: number;
}

/** How the campaign counts: diagonal steps (as the ruler does) and its cones' angle. */
export interface TemplateRules {
  diagonals: Diagonals;
  coneDegrees: number;
}

/** An area template as placed: its shape, where it starts, the way it points, and its size in squares. */
export interface Template {
  shape: TemplateShape;
  origin: TemplateOrigin;
  /** A point the area points toward (a cone or line), or the corner a square reaches toward; unused by a circle. */
  toward: BoardPoint;
  /** Its radius (circle), length (cone, line) or side (square), in squares. */
  size: number;
}

/** The squares an area covers, and the point it is measured from. */
export interface TemplateArea {
  squares: GridSquare[];
  /** "col,row" of each square, to look one up. */
  keys: ReadonlySet<string>;
  /** Where a cone or line has its point; a circle's or square's origin. */
  apex: BoardPoint;
}

/** A side of a square on the edge of an area, in board pixels. */
export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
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
 * the pointer itself; else the nearest grid corner (a circle, a square), or the nearest grid corner or middle of a
 * square's side (a cone, a line area: from a side's middle one points straight along a row or column).
 */
export function templateOrigin(
  shape: TemplateShape,
  point: BoardPoint,
  tokens: readonly (SizedPoint & { id?: string })[],
  free: boolean,
  radius: number,
  square: number,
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
      };
    }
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
 * The size of an area pressed at {@code origin} and dragged to {@code pointer}, in squares: whole squares as the
 * campaign counts them (the radius or length reaching the square under the pointer, as the ruler would count it, or as
 * far as it really is with true distance), or, with Alt, as far as the pointer is. At least one square; at most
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
  const trueDistance = measuredTrue(shape, rules.diagonals);
  if (shape === 'CIRCLE' && origin.size) {
    const box = footprintBox(origin, square);
    if (free || trueDistance) {
      const far = distanceToBox(p, box);
      return free ? far : Math.round(far);
    }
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
 * The squares an area covers. How far it reaches agrees with the ruler: under "each counts 1" and "alternate", a square
 * is within reach when the ruler would count it within the size; under true distance, as far as it really is. A circle
 * under "each counts 1" is measured as far as it really is too (else it would be a block of squares), so it is round,
 * taking the squares at least half inside it (D&D 5e's rule); under "alternate" it is an octagon (Pathfinder's burst).
 * A square takes the squares at least half inside it. A cone (its angle the campaign's) takes those at least half
 * inside its angle, and those its middle line runs through, so it never misses the squares at its point. A line area,
 * a square wide, takes the squares whose middles are within half a square of its middle line, beyond its start (along
 * a grid line, the row below it or the column to its right), so it is as many squares long as its size. A circle from
 * a token grows out from its footprint, whose own squares it leaves out.
 */
export function templateArea(
  template: Template,
  rules: TemplateRules,
  square: number,
): TemplateArea {
  const { shape, origin, size } = template;
  const squares: GridSquare[] = [];
  const add = (col: number, row: number) => squares.push({ col, row });
  const trueDistance = measuredTrue(shape, rules.diagonals);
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
          ? covered(col, row, (x, y) =>
              box
                ? outside(x, y, box) && distanceToBox({ x, y }, box) <= size + EPS
                : Math.hypot(x - point.x, y - point.y) <= size + EPS,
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
  const dx = template.toward.x / square - a.x;
  const dy = template.toward.y / square - a.y;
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
  const length = Math.hypot(dx, dy);
  const ux = length > EPS ? dx / length : 1;
  const uy = length > EPS ? dy / length : 0;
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
  // A line area's middle line, moved off a grid line it would run along.
  const from = { x: a.x + LINE_NUDGE, y: a.y + 2 * LINE_NUDGE };
  const onLine = (col: number, row: number) => {
    const vx = col + 0.5 - from.x;
    const vy = row + 0.5 - from.y;
    const along = vx * ux + vy * uy;
    return (
      along > EPS &&
      Math.abs(vx * uy - vy * ux) < LINE_WIDTH / 2 &&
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
      if (near && inside) {
        add(col, row);
      }
    }
  }
  return result(squares, apex);
}

/**
 * Where a cone or line area has its point: where it was pressed, or, from a token, on the edge of its footprint the
 * way it points (the middle of a side, or a corner when it points nearer a diagonal).
 */
export function apexOf(origin: TemplateOrigin, toward: BoardPoint, square: number): BoardPoint {
  if (!origin.size) {
    return { x: origin.x, y: origin.y };
  }
  const box = footprintBox(origin, square);
  const cx = ((box.left + box.right + 1) / 2) * square;
  const cy = ((box.top + box.bottom + 1) / 2) * square;
  const half = (origin.size / 2) * square;
  const angle = Math.atan2(toward.y - cy, toward.x - cx);
  // Eight ways round: the sides' middles and the corners.
  const eighth = Math.round(angle / (Math.PI / 4));
  const sx = Math.round(Math.cos(eighth * (Math.PI / 4)));
  const sy = Math.round(Math.sin(eighth * (Math.PI / 4)));
  return { x: cx + sx * half, y: cy + sy * half };
}

/** The sides of an area's squares that are on its edge, to draw its outline along. */
export function areaOutline(area: TemplateArea, square: number): Segment[] {
  const segments: Segment[] = [];
  for (const { col, row } of area.squares) {
    const x = col * square;
    const y = row * square;
    if (!area.keys.has(squareKey(col, row - 1))) {
      segments.push({ x1: x, y1: y, x2: x + square, y2: y });
    }
    if (!area.keys.has(squareKey(col + 1, row))) {
      segments.push({ x1: x + square, y1: y, x2: x + square, y2: y + square });
    }
    if (!area.keys.has(squareKey(col, row + 1))) {
      segments.push({ x1: x, y1: y + square, x2: x + square, y2: y + square });
    }
    if (!area.keys.has(squareKey(col - 1, row))) {
      segments.push({ x1: x, y1: y, x2: x, y2: y + square });
    }
  }
  return segments;
}

/**
 * The PCs and NPCs an area catches: those with any square of their footprint in it (the rule that says whether the
 * players see a big NPC), but for the one it starts from.
 */
export function tokensInside<T extends Pick<Token, 'id' | 'x' | 'y' | 'size'>>(
  area: TemplateArea,
  tokens: readonly T[],
  originTokenId: string | undefined,
  square: number,
): T[] {
  return tokens.filter(
    (token) =>
      token.id !== originTokenId &&
      footprintCentres(token.x, token.y, sizeOf(token), square).some((centre) =>
        area.keys.has(squareKey(Math.floor(centre.x / square), Math.floor(centre.y / square))),
      ),
  );
}

/**
 * Whether an area is measured as far as it really is: under true distance, and a circle under "each counts 1", which
 * would else be a block of squares.
 */
function measuredTrue(shape: TemplateShape, diagonals: Diagonals): boolean {
  return diagonals === 'TRUE_DISTANCE' || (shape === 'CIRCLE' && diagonals === 'EACH_COUNTS_ONE');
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

function distanceToBox(p: BoardPoint, box: Box): number {
  const dx = Math.max(box.left - p.x, 0, p.x - (box.right + 1));
  const dy = Math.max(box.top - p.y, 0, p.y - (box.bottom + 1));
  return Math.hypot(dx, dy);
}

function outside(x: number, y: number, box: Box): boolean {
  return x < box.left || x > box.right + 1 || y < box.top || y > box.bottom + 1;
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
