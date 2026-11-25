import type { Sight } from '../fog-mask';

/** Draws only within the circle of a field of vision from now on. */
export function clipToCircle(ctx: CanvasRenderingContext2D, sight: Sight): void {
  ctx.beginPath();
  ctx.arc(sight.x, sight.y, sight.radius, 0, Math.PI * 2);
  ctx.clip();
}

/** Makes the polygon, x and y of each corner in turn, the current path. */
export function tracePolygon(ctx: CanvasRenderingContext2D, polygon: Float32Array): void {
  ctx.beginPath();
  for (let i = 0; i + 1 < polygon.length; i += 2) {
    ctx.lineTo(polygon[i], polygon[i + 1]);
  }
  ctx.closePath();
}
