import { hash, perlin, unitHash } from './noise';
import { channels } from './object-generator';
import { BARED, grimeAt } from './worn-wood';
import { PartLook } from './parts';

/**
 * The wood (or stone, or gilding) furniture's wooden parts are drawn with, pixel by pixel, as worn as the piece is:
 * made once for each look and size, and kept.
 */

/**
 * Wood seen from above, RGBA, {@code w} × {@code h}: streaks along the grain ({@code along}), a fine grain over them,
 * dark scuffs and patches of grime the more worn it is; painted, the paint over it, chipped to the wood the more worn. Stone is speckled instead of grained; gilding is wood whose streaks shine.
 */
export function woodPixels(
  w: number,
  h: number,
  c: Pick<PartLook, 'material' | 'paint' | 'wear' | 'stone' | 'gilt' | 'seed' | 'grime'>,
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
      const fine = (unitHash(x, y, c.seed + 3) - 0.5) * 0.08;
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
      // Scuffs: scratches and rubbed patches, more the more worn.
      const rubbed =
        perlin(x, y, 7, c.seed + 13) > 0.7 - c.wear * 0.6 &&
        hash(x >> 1, y >> 1, c.seed + 17) % 100 < c.wear * 40;
      // Grime darkens paint and wood alike, in the scuffs the most.
      const patch = Math.max(0, perlin(u * 0.5, v, 24, c.seed + 31) + 0.2);
      const grime = grimeAt(c.grime ?? c.wear, patch) - (rubbed ? 0.1 : 0);
      tone *= grime;
      let rgb = base.map((v0) => v0 * tone);
      if (paint) {
        // Chipped where the noise is high; a neat chair has hardly a chip.
        const chip = perlin(x, y, 8, c.seed + 19) * 0.7 + perlin(x, y, 2.5, c.seed + 23) * 0.3;
        if (chip < 0.62 - c.wear * 0.55) {
          const brush = 0.96 + perlin(u * 0.2, v, 3, c.seed + 29) * 0.04 + fine * 0.5;
          rgb = paint.map((p) => p * brush * grime);
        } else {
          // Bared by the paint's chipping, the wood is dirtier than the paint, so no chip makes a piece paler.
          rgb = rgb.map((v0) => v0 * (1 - BARED * (c.grime ?? c.wear)));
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

/** The piece's wood as a picture of its size, its grain along x or y; null with no offscreen canvas. */
export function woodTexture(c: PartLook, along: 'x' | 'y'): OffscreenCanvas | null {
  if (typeof OffscreenCanvas === 'undefined') {
    return null;
  }
  const w = Math.max(4, Math.round(c.width));
  const h = Math.max(4, Math.round(c.height));
  const key = JSON.stringify([
    c.material,
    c.paint,
    c.wear,
    c.stone,
    c.gilt,
    c.seed,
    c.grime ?? c.wear,
    along,
    w,
    h,
  ]);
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
