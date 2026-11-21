import { between, Random } from './noise';
import { PX_PER_SQUARE, rgba, shade } from './object-generator';
import { softInk } from './realism';
import { Point, tracePolygon } from './shapes';

/**
 * Parts of a building's inside drawn the same in a generated house and a designed one: floors, a hearth, a closed
 * door, rubble. Each is drawn in its own coordinates (a along, b across) that {@code at} turns into the picture's,
 * so a generated house can lie either way in its picture.
 */

/** From the part's coordinates (a along, b across) to the picture's. */
export type At = (a: number, b: number) => Point;

/** The picture's own coordinates. */
export const AS_IS: At = (a, b) => ({ x: a, y: b });

/** Starts a path along the rectangle from (a0, b0) to (a1, b1). */
export function quad(
  ctx: CanvasRenderingContext2D,
  at: At,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
): void {
  tracePolygon(ctx, [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)]);
}

function line(ctx: CanvasRenderingContext2D, from: Point, to: Point): void {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
}

/** Planks along a, of slightly different shades, their ends staggered. */
export function plankFloor(
  ctx: CanvasRenderingContext2D,
  at: At,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  rand: Random,
  ink: number,
): void {
  const plank = PX_PER_SQUARE * 0.2;
  for (let b = b0, i = 0; b < b1; b += plank, i++) {
    quad(ctx, at, a0, b, a1, Math.min(b + plank, b1));
    ctx.fillStyle = shade('#9a7048', between(rand, -0.12, 0.06));
    ctx.fill();
    ctx.strokeStyle = rgba('#3a2614', 0.35);
    ctx.lineWidth = ink * 0.4;
    ctx.stroke();
    for (let a = a0 + (i % 3) * PX_PER_SQUARE * 0.4; a < a1; a += PX_PER_SQUARE * 1.2) {
      line(ctx, at(a, b), at(a, Math.min(b + plank, b1)));
    }
  }
}

/** Flagstones in courses along a, each of its own length and shade. */
export function flagFloor(
  ctx: CanvasRenderingContext2D,
  at: At,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  rand: Random,
  ink: number,
): void {
  const course = PX_PER_SQUARE * 0.4;
  for (let b = b0, i = 0; b < b1; b += course, i++) {
    for (let a = a0 - (i % 2) * course * 0.5; a < a1;) {
      const step = course * between(rand, 0.8, 1.4);
      quad(ctx, at, Math.max(a, a0), b, Math.min(a + step, a1), Math.min(b + course, b1));
      ctx.fillStyle = shade('#b3ab9b', between(rand, -0.15, 0.08));
      ctx.fill();
      ctx.strokeStyle = rgba('#3f3c37', 0.45);
      ctx.lineWidth = ink * 0.45;
      ctx.stroke();
      a += step;
    }
  }
}

/** A woven carpet: a deep red ground with a lattice of lighter threads, of a colour drawn from {@code rand}. */
export function carpetFloor(
  ctx: CanvasRenderingContext2D,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  rand: Random,
  ink: number,
): void {
  const ground = ['#7a2630', '#2f4a6b', '#5a3a6e', '#6b4a24'][Math.floor(rand() * 4)];
  quad(ctx, AS_IS, a0, b0, a1, b1);
  ctx.fillStyle = ground;
  ctx.fill();
  const step = PX_PER_SQUARE * 0.25;
  ctx.strokeStyle = rgba(shade(ground, 0.45), 0.55);
  ctx.lineWidth = ink * 0.5;
  for (let k = a0 - (b1 - b0); k < a1; k += step) {
    for (const [from, to] of [
      [
        { x: k, y: b0 },
        { x: k + (b1 - b0), y: b1 },
      ],
      [
        { x: k + (b1 - b0), y: b0 },
        { x: k, y: b1 },
      ],
    ]) {
      const kept = withinBox(from, to, a0, b0, a1, b1);
      if (kept) {
        line(ctx, kept[0], kept[1]);
      }
    }
  }
  ctx.strokeStyle = rgba(shade(ground, -0.4), 0.5);
  ctx.lineWidth = ink * 0.3;
  for (let b = b0; b < b1; b += PX_PER_SQUARE * 0.05) {
    line(ctx, { x: a0, y: b }, { x: a1, y: b });
  }
}

/** The part of the line from {@code from} to {@code to} inside the box, or null when none of it is (Liang–Barsky). */
function withinBox(
  from: Point,
  to: Point,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [Point, Point] | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [
    [-dx, from.x - x0],
    [dx, x1 - from.x],
    [-dy, from.y - y0],
    [dy, y1 - from.y],
  ]) {
    if (p === 0) {
      if (q < 0) {
        return null;
      }
      continue;
    }
    const t = q / p;
    if (p < 0) {
      t0 = Math.max(t0, t);
    } else {
      t1 = Math.min(t1, t);
    }
  }
  if (t0 >= t1) {
    return null;
  }
  return [
    { x: from.x + t0 * dx, y: from.y + t0 * dy },
    { x: from.x + t1 * dx, y: from.y + t1 * dy },
  ];
}

/** Beaten earth: brown, speckled with grit. */
export function earthFloor(
  ctx: CanvasRenderingContext2D,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  rand: Random,
): void {
  quad(ctx, AS_IS, a0, b0, a1, b1);
  ctx.fillStyle = '#6e5538';
  ctx.fill();
  const specks = Math.round((((a1 - a0) * (b1 - b0)) / (PX_PER_SQUARE * PX_PER_SQUARE)) * 40);
  for (let i = 0; i < specks; i++) {
    ctx.fillStyle = rand() < 0.5 ? rgba('#3e2e1c', 0.5) : rgba('#a08560', 0.45);
    const r = PX_PER_SQUARE * between(rand, 0.008, 0.02);
    ctx.beginPath();
    ctx.arc(between(rand, a0, a1), between(rand, b0, b1), r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * A hearth at (a, b): a stone surround, its long side along a ({@code alongA}) or along b, with a fire glowing in it,
 * or cold ashes in a ruin.
 */
export function hearth(
  ctx: CanvasRenderingContext2D,
  at: At,
  a: number,
  b: number,
  alongA: boolean,
  ruined: boolean,
  ink: number,
): void {
  const half = PX_PER_SQUARE * 0.3;
  const deep = PX_PER_SQUARE * 0.15;
  if (alongA) {
    quad(ctx, at, a - half, b - deep, a + half, b + deep);
  } else {
    quad(ctx, at, a - deep, b - half, a + deep, b + half);
  }
  ctx.fillStyle = '#6f6a62';
  ctx.fill();
  ctx.strokeStyle = softInk('#2f2c28', 0.55);
  ctx.lineWidth = ink * 0.5;
  ctx.stroke();
  fire(ctx, at(a, b), ruined);
}

/** A fire glowing at the point, or cold ashes in a ruin. */
export function fire(
  ctx: CanvasRenderingContext2D,
  point: { x: number; y: number },
  ruined: boolean,
): void {
  if (ruined) {
    ctx.beginPath();
    ctx.arc(point.x, point.y, PX_PER_SQUARE * 0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#4a4744';
    ctx.fill();
    return;
  }
  const glow = ctx.createRadialGradient(
    point.x,
    point.y,
    0,
    point.x,
    point.y,
    PX_PER_SQUARE * 0.35,
  );
  glow.addColorStop(0, 'rgba(255, 210, 100, 0.85)');
  glow.addColorStop(0.4, 'rgba(240, 120, 40, 0.5)');
  glow.addColorStop(1, 'rgba(240, 120, 40, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(point.x, point.y, PX_PER_SQUARE * 0.35, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * A closed plank door filling the opening from {@code a0} to {@code a1} of a wall running along a, whose thickness
 * spans {@code b0} (the room's side) to {@code b1}: a frame post at each end, the leaf in the middle of the wall's
 * thickness with its planks across it, and a latch on the room's side.
 */
export function closedDoor(
  ctx: CanvasRenderingContext2D,
  at: At,
  ink: number,
  a0: number,
  a1: number,
  b0: number,
  b1: number,
): void {
  const t = b1 - b0;
  const post = Math.min(PX_PER_SQUARE * 0.06, (a1 - a0) * 0.1);
  for (const [from, to] of [
    [a0, a0 + post],
    [a1 - post, a1],
  ]) {
    quad(ctx, at, from, b0, to, b1);
    ctx.fillStyle = '#4a3220';
    ctx.fill();
    ctx.strokeStyle = '#2a1a0c';
    ctx.lineWidth = ink * 0.5;
    ctx.stroke();
  }
  const leaf0 = b0 + t * 0.2;
  const leaf1 = b1 - t * 0.2;
  quad(ctx, at, a0 + post, leaf0, a1 - post, leaf1);
  ctx.fillStyle = '#6b4a2b';
  ctx.fill();
  ctx.strokeStyle = '#2a1a0c';
  ctx.lineWidth = ink * 0.6;
  ctx.stroke();
  // The planks' joints, across the leaf.
  ctx.strokeStyle = rgba('#2a1a0c', 0.6);
  ctx.lineWidth = ink * 0.4;
  const planks = 4;
  for (let i = 1; i < planks; i++) {
    const a = a0 + post + ((a1 - a0 - 2 * post) * i) / planks;
    line(ctx, at(a, leaf0), at(a, leaf1));
  }
  // The latch, near the far end, on the side of the leaf facing the room.
  const latch = at(a1 - post - (a1 - a0) * 0.12, leaf0);
  ctx.beginPath();
  ctx.arc(latch.x, latch.y, Math.max(1.5, Math.abs(t) * 0.12), 0, Math.PI * 2);
  ctx.fillStyle = '#2b2b2b';
  ctx.fill();
}

/** A lump of rubble at {@code p}: a broken stone of the walls' colour, or a splintered beam. */
export function rubble(
  ctx: CanvasRenderingContext2D,
  p: Point,
  rand: Random,
  wallColor: string,
  wallLine: string,
  ink: number,
): void {
  const r = PX_PER_SQUARE * between(rand, 0.05, 0.12);
  tracePolygon(
    ctx,
    [0, 1, 2, 3, 4].map((k) => {
      const a = (k / 5) * Math.PI * 2 + rand();
      return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r * 0.8 };
    }),
  );
  ctx.fillStyle = rand() < 0.5 ? shade(wallColor, between(rand, -0.2, 0.1)) : '#5a3c22';
  ctx.fill();
  ctx.strokeStyle = wallLine;
  ctx.lineWidth = ink * 0.5;
  ctx.stroke();
}

/** A tuft of weeds at {@code p}. */
export function weeds(ctx: CanvasRenderingContext2D, p: Point, rand: Random, ink: number): void {
  ctx.strokeStyle = '#5f7d33';
  ctx.lineWidth = ink * 0.6;
  for (let k = 0; k < 5; k++) {
    const a = rand() * Math.PI * 2;
    line(ctx, p, {
      x: p.x + Math.cos(a) * PX_PER_SQUARE * 0.08,
      y: p.y + Math.sin(a) * PX_PER_SQUARE * 0.08,
    });
  }
}
