import { boundsOf, pointsOf } from './floor-geometry';

/** The longest side, in pixels, of the picture of a soft edge: a fade is soft, so a small one will do. */
export const MAX_SOFT_MASK = 1024;
/** In how many steps an edge fades. */
const STEPS = 24;

/** Traces a polygon (a flat list of corners) as the path of a canvas. */
export function tracePoints(ctx: CanvasRenderingContext2D, points: readonly number[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i + 1 < points.length; i += 2) {
    ctx.lineTo(points[i], points[i + 1]);
  }
  ctx.closePath();
}

/** How solid a floor still is after the step from its edge inwards, from 0 at the edge to 1 at the last. */
function solid(step: number): number {
  const t = Math.min(1, (step - 0.5) / STEPS);
  return t * t * (3 - 2 * t);
}

/**
 * Paints a floor's shape, white where it is solid and fading to nothing at its edge over {@code soft} units inwards, so
 * nothing lies beyond the edge. The context's units are those of the points.
 */
export function paintSoftShape(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  soft: number,
): void {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineJoin = 'round';
  tracePoints(ctx, points);
  ctx.fill();
  // Lines along the edge, from the widest to the narrowest, each taking away some more of what is left.
  ctx.globalCompositeOperation = 'destination-out';
  for (let step = STEPS; step >= 1; step--) {
    ctx.globalAlpha = 1 - solid(step) / (step === STEPS ? 1 : solid(step + 1));
    ctx.lineWidth = (2 * soft * step) / STEPS;
    ctx.stroke();
  }
  ctx.restore();
}

/** The picture of a floor's soft shape, and where it lies on the board: from {@code left}, {@code top}, at {@code scale} pixels to a board pixel. */
export interface SoftMask {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
  scale: number;
}

/** Makes the picture of a floor's soft shape; null where there is no canvas. */
export function softMask(
  points: readonly number[],
  soft: number,
  most = MAX_SOFT_MASK,
): SoftMask | null {
  const { left, top, width, height } = boundsOf(pointsOf(points));
  const scale = Math.min(1, most / Math.max(width, height, 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return null;
  }
  ctx.scale(scale, scale);
  ctx.translate(-left, -top);
  paintSoftShape(ctx, points, soft);
  return { canvas, left, top, scale };
}
