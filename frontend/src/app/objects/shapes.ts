import { between, perlin, Random } from './noise';

/**
 * Outlines for the object generators, after Domination2: the lobed "cloud" of its jungle canopies, Chaikin smoothing,
 * and a lake shore warped by noise and by a few broad bays and points (its LakeShoreWarper).
 */

export interface Point {
  x: number;
  y: number;
}

/** The parts of a 2D context that trace a path, so a recording stand-in can be used in tests. */
export type PathTarget = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'closePath'
>;

/** A closed outline of curved lobes: from {@link start}, a quadratic curve to each lobe's end. */
export interface Lobed {
  start: Point;
  curves: { control: Point; end: Point }[];
}

/**
 * A lobed blob around (cx, cy): {@code lobes} bulges of about {@code radius * bulge}, between which the outline dips
 * to 82% of the radius. Treetops, bushes and puffs of smoke.
 */
export function cloud(
  cx: number,
  cy: number,
  radius: number,
  lobes: number,
  bulge: number,
  rand: Random,
): Lobed {
  const start = rand() * Math.PI * 2;
  const step = (Math.PI * 2) / lobes;
  const inner = radius * 0.82;
  const at = (angle: number, r: number): Point => ({
    x: cx + Math.cos(angle) * r,
    y: cy + Math.sin(angle) * r,
  });
  const curves = [];
  for (let lobe = 0; lobe < lobes; lobe++) {
    const lobeRadius = radius * bulge * between(rand, 0.9, 1.08);
    curves.push({
      control: at(start + step * (lobe + 0.5), lobeRadius),
      end: at(start + step * (lobe + 1), inner),
    });
  }
  return { start: at(start, inner), curves };
}

/** Starts a new path along the lobed outline. */
export function traceLobed(ctx: PathTarget, shape: Lobed): void {
  ctx.beginPath();
  ctx.moveTo(shape.start.x, shape.start.y);
  for (const { control, end } of shape.curves) {
    ctx.quadraticCurveTo(control.x, control.y, end.x, end.y);
  }
  ctx.closePath();
}

/** Starts a new path along the closed polygon. */
export function tracePolygon(ctx: PathTarget, points: readonly Point[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
}

/** A closed polygon with its corners cut, {@code rounds} times: each side keeps its points at ¼ and ¾. */
export function chaikin(points: readonly Point[], rounds = 2): Point[] {
  let current = [...points];
  for (let round = 0; round < rounds; round++) {
    const next: Point[] = [];
    current.forEach((p, i) => {
      const q = current[(i + 1) % current.length];
      next.push({ x: p.x * 0.75 + q.x * 0.25, y: p.y * 0.75 + q.y * 0.25 });
      next.push({ x: p.x * 0.25 + q.x * 0.75, y: p.y * 0.25 + q.y * 0.75 });
    });
    current = next;
  }
  return current;
}

/** The outward unit normal of a closed polygon at each point (for points in clockwise order on screen). */
export function normals(points: readonly Point[]): Point[] {
  return points.map((_, i) => {
    const before = points[(i - 1 + points.length) % points.length];
    const after = points[(i + 1) % points.length];
    const tx = after.x - before.x;
    const ty = after.y - before.y;
    const length = Math.hypot(tx, ty) || 1;
    return { x: ty / length, y: -tx / length };
  });
}

/** Each point moved along its outward normal by {@code distance} (inward when negative). */
export function offset(points: readonly Point[], distance: number): Point[] {
  const n = normals(points);
  return points.map((p, i) => ({ x: p.x + n[i].x * distance, y: p.y + n[i].y * distance }));
}

/**
 * An irregular, natural closed outline inside the ellipse (cx, cy, rx, ry), clockwise on screen: the ellipse is
 * warped by noise, then given a few broad bays and points (Gaussian bumps along the shore, as Domination2's lake
 * shores), then smoothed. {@code roughness} from 0 (almost an ellipse) to 1 (very ragged).
 */
export function shore(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  rand: Random,
  roughness = 0.5,
): Point[] {
  const count = 96;
  const size = Math.min(rx, ry);
  const base: Point[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    base.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
  }
  const bumps = Array.from({ length: 2 + Math.floor(rand() * 3) }, () => ({
    at: rand() * count,
    width: between(rand, 4, 10),
    height: (rand() < 0.5 ? -1 : 1) * between(rand, 0.08, 0.16) * size * (0.5 + roughness),
  }));
  const n = normals(base);
  const warped = base.map((p, i) => {
    let along = 0;
    for (const bump of bumps) {
      const d = Math.min(Math.abs(i - bump.at), count - Math.abs(i - bump.at));
      along += bump.height * Math.exp(-((d / bump.width) ** 2));
    }
    // Noise along the normal, broad and fine, as the coast deformation of Domination2.
    const wobble =
      (perlin(p.x, p.y, size * 0.9, seed) * 0.1 + perlin(p.x, p.y, size * 0.35, seed + 31) * 0.05) *
      size *
      roughness *
      1.6;
    const distance = Math.max(-0.3 * size, Math.min(0.12 * size, along + wobble));
    return { x: p.x + n[i].x * distance, y: p.y + n[i].y * distance };
  });
  return chaikin(warped, 2);
}

/** Whether the point is inside the closed polygon (even-odd rule). */
export function inside(points: readonly Point[], x: number, y: number): boolean {
  let result = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) {
      result = !result;
    }
  }
  return result;
}

/** The total length of the closed polygon's sides. */
export function perimeter(points: readonly Point[]): number {
  return points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);
}

/** Points about {@code spacing} apart along the closed polygon, starting at its first point. */
export function along(points: readonly Point[], spacing: number): Point[] {
  const result: Point[] = [];
  const total = perimeter(points);
  let next = 0;
  let walked = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    while (length > 0 && next < walked + length && next < total - spacing / 2) {
      const t = (next - walked) / length;
      result.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
      next += spacing;
    }
    walked += length;
  });
  return result;
}
