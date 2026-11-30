import { fbm, perlin } from './noise';
import { rgba } from './object-generator';

/**
 * What makes the generated objects look like real things seen from above rather than cartoons: light from the top left,
 * shadows falling softly to the bottom right, edges shown by light and shade instead of black ink, and surfaces with a
 * texture rather than flat color.
 */

/** The color of cast shadows: a cool, deep grey-blue rather than black. */
const SHADOW_RGB = '20, 28, 40';

/**
 * A soft edge line: the object's own dark color, partly see-through, where an edge still needs a line. Never the
 * near-black ink of a drawing.
 */
export function softInk(color: string, alpha = 0.4): string {
  return rgba(color, alpha);
}

/**
 * Runs {@code draw} so that what it fills casts a soft shadow to the bottom right, {@code reach} pixels long; the
 * shadow's darkness is {@code strength} (0 to 1) of a full one.
 */
export function withCastShadow(
  ctx: CanvasRenderingContext2D,
  reach: number,
  draw: () => void,
  strength = 1,
): void {
  ctx.save();
  ctx.shadowColor = `rgba(${SHADOW_RGB}, ${(0.45 * strength).toFixed(3)})`;
  ctx.shadowBlur = reach * 0.7;
  ctx.shadowOffsetX = reach * 0.7;
  ctx.shadowOffsetY = reach;
  draw();
  ctx.restore();
}

/** A canvas to make a texture on; null where there is none (tests, very old browsers). */
export function scratch(width: number, height: number): OffscreenCanvasRenderingContext2D | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  return new OffscreenCanvas(Math.max(1, width), Math.max(1, height)).getContext('2d');
}

/** How a {@link mottle} looks. */
export interface Mottling {
  /** The size of the patches, in pixels. */
  scale: number;
  /** How strongly the light and dark patches show, from 0 to 255 (alpha). */
  light?: number;
  dark?: number;
  /** Patches of another color where a second noise is high (moss, stains), with how much of the surface they cover. */
  stain?: { color: [number, number, number]; cover: number; alpha?: number };
}

/**
 * Lays a mottled texture over the area from (x, y), {@code width} by {@code height}, within the current clip: lighter and
 * darker patches like those of stone, wood or leaves, made at half resolution (they are soft anyway). Does nothing
 * where there is no offscreen canvas (tests).
 */
export function mottle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  seed: number,
  look: Mottling,
): void {
  const w = Math.max(1, Math.round(width / 2));
  const h = Math.max(1, Math.round(height / 2));
  const texture = scratch(w, h);
  if (!texture) {
    return;
  }
  const image = texture.createImageData(w, h);
  const scale = Math.max(2, look.scale / 2);
  const light = look.light ?? 60;
  const dark = look.dark ?? 75;
  const stain = look.stain;
  // A stain covers more where its threshold is lower; the noise is roughly within ±0.5.
  const threshold = stain ? 0.45 - stain.cover * 0.9 : 2;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j * w + i) * 4;
      if (stain) {
        const s = fbm(i, j, scale * 1.4, seed + 21, 3);
        if (s > threshold) {
          image.data[k] = stain.color[0];
          image.data[k + 1] = stain.color[1];
          image.data[k + 2] = stain.color[2];
          image.data[k + 3] = Math.min(stain.alpha ?? 150, (s - threshold) * 700);
          continue;
        }
      }
      const n = fbm(i, j, scale, seed, 4) + perlin(i, j, scale * 0.14, seed + 9) * 0.25;
      const v = n > 0 ? 255 : 20;
      image.data[k] = v;
      image.data[k + 1] = v;
      image.data[k + 2] = v + (n > 0 ? 0 : 10);
      image.data[k + 3] = Math.min(255, Math.abs(n) * (n > 0 ? light : dark));
    }
  }
  texture.putImageData(image, 0, 0);
  ctx.drawImage(texture.canvas, x, y, width, height);
}

/**
 * Draws with {@code draw} onto a layer the size of the picture and puts the layer over the picture in one go, casting a
 * single soft shadow {@code shadowReach} long; where there is no offscreen canvas (tests), draws straight onto the
 * picture without the shadow.
 */
export function drawLayered(
  ctx: CanvasRenderingContext2D,
  shadowReach: number,
  draw: (layer: CanvasRenderingContext2D) => void,
): void {
  const layer =
    typeof OffscreenCanvas === 'undefined'
      ? null
      : new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height).getContext('2d');
  if (!layer) {
    draw(ctx);
    return;
  }
  // An offscreen context draws the same way as the picture's.
  draw(layer as unknown as CanvasRenderingContext2D);
  withCastShadow(ctx, shadowReach, () => ctx.drawImage(layer.canvas, 0, 0));
}
