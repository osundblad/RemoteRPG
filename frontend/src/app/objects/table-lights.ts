import { shade } from './object-generator';
import { softInk, withCastShadow } from './realism';
import { Chandelier, Thing } from './table-layout';
import { turned, turnedRect } from './tableware';

/**
 * The lights of a table, drawn where its layout (table-layout.ts) puts them: candles and lanterns on the top, a
 * chandelier hanging over it, each with its warm glow.
 */

/** A light's warm glow round (x, y), {@code reach} pixels out. */
function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  reach: number,
  strength: number,
): void {
  const lit = ctx.createRadialGradient(x, y, 0, x, y, reach);
  lit.addColorStop(0, `rgba(255, 220, 120, ${strength})`);
  lit.addColorStop(1, 'rgba(255, 220, 120, 0)');
  ctx.fillStyle = lit;
  ctx.beginPath();
  ctx.arc(x, y, reach, 0, Math.PI * 2);
  ctx.fill();
}

/** A candle from above: its glow, the wax and the flame. */
export function drawCandle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  ink: number,
): void {
  glow(ctx, x, y, r * 3, 0.55);
  withCastShadow(ctx, r * 0.3, () => {
    ctx.fillStyle = '#f3ead2';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.strokeStyle = softInk('#8a7a5a', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  ctx.fillStyle = '#ffcf4a';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.3, 0, Math.PI * 2);
  ctx.fill();
}

/** A lantern from above: the iron frame, the lit glass between it and the roof, and the ring to carry it by. */
export function drawLantern(
  ctx: CanvasRenderingContext2D,
  lantern: Extract<Thing, { kind: 'lantern' }>,
  ink: number,
): void {
  const { x, y, r } = lantern;
  const p = turned(x, y, lantern.angle);
  const square = (half: number) => turnedRect(ctx, p, -half, -half, half, half);
  glow(ctx, x, y, r * 5, 0.5);
  withCastShadow(ctx, r * 0.4, () => {
    ctx.beginPath();
    square(r);
    ctx.fillStyle = '#2f2b27';
    ctx.fill();
  });
  const lit = ctx.createRadialGradient(x, y, 0, x, y, r);
  lit.addColorStop(0, '#fff1b8');
  lit.addColorStop(1, '#e0a040');
  ctx.beginPath();
  square(r * 0.8);
  ctx.fillStyle = lit;
  ctx.fill();
  // The roof, a low pyramid with its ridges, and the ring on top.
  ctx.beginPath();
  square(r * 0.58);
  ctx.fillStyle = '#3d3833';
  ctx.fill();
  ctx.strokeStyle = 'rgba(160, 150, 135, 0.6)';
  ctx.lineWidth = ink * 0.3;
  ctx.beginPath();
  ctx.moveTo(...p(-r * 0.58, -r * 0.58));
  ctx.lineTo(...p(r * 0.58, r * 0.58));
  ctx.moveTo(...p(r * 0.58, -r * 0.58));
  ctx.lineTo(...p(-r * 0.58, r * 0.58));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.22, 0, Math.PI * 2);
  ctx.strokeStyle = '#1f1c19';
  ctx.lineWidth = Math.max(1, ink * 0.6);
  ctx.stroke();
}

/** A chandelier hanging high over the table, so its shadow falls far: a brass ring of candles on arms from a hub. */
export function drawChandelier(ctx: CanvasRenderingContext2D, c: Chandelier, ink: number): void {
  const { x, y, r } = c;
  const brass = '#b48a3c';
  const ring = r * 0.85;
  glow(ctx, x, y, r * 2.6, 0.45);
  const candles = Array.from({ length: c.arms }, (_, i) => {
    const a = c.angle + (i / c.arms) * Math.PI * 2;
    return { x: x + Math.cos(a) * ring, y: y + Math.sin(a) * ring };
  });
  withCastShadow(
    ctx,
    r * 0.6,
    () => {
      ctx.strokeStyle = brass;
      ctx.lineWidth = Math.max(2, r * 0.07);
      ctx.beginPath();
      ctx.arc(x, y, ring, 0, Math.PI * 2);
      for (const candle of candles) {
        ctx.moveTo(x, y);
        ctx.lineTo(candle.x, candle.y);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = brass;
      ctx.fill();
    },
    0.45,
  );
  ctx.strokeStyle = softInk('#4a3410', 0.6);
  ctx.lineWidth = ink * 0.4;
  ctx.stroke();
  for (const candle of candles) {
    glow(ctx, candle.x, candle.y, r * 0.35, 0.5);
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = shade(brass, -0.15);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.07, 0, Math.PI * 2);
    ctx.fillStyle = '#f3ead2';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(candle.x, candle.y, r * 0.035, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcf4a';
    ctx.fill();
  }
}
