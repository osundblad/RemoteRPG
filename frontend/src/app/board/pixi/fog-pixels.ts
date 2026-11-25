import { Fog } from '../../core/models';
import { FogMask } from '../fog-mask';

/** The darkness of the fog of war. */
export const FOG_COLOR = 0x08080c;

/**
 * The fog as a small picture with a pixel per fog cell, as RGBA bytes row by row: unexplored cells darkest, explored
 * ones less dark. Players get opaque darkness over unexplored areas; the game master sees through it. With
 * {@code clearVisible} the cells seen now are clear (for fog saved before the exact fields of vision existed, which
 * are otherwise cut out of the picture afterwards).
 */
/** How dark the fog is over each cell, from 0 (clear) to 255, one per cell, row by row; see {@link fogPixels}. */
export function fogAlphas(
  fog: Fog,
  mask: FogMask,
  isGm: boolean,
  clearVisible: boolean,
): Uint8ClampedArray {
  const pixels = fogPixels(fog, mask, isGm, clearVisible);
  const alphas = new Uint8ClampedArray(fog.cols * fog.rows);
  for (let i = 0; i < alphas.length; i++) {
    alphas[i] = pixels[i * 4 + 3];
  }
  return alphas;
}

export function fogPixels(
  fog: Fog,
  mask: FogMask,
  isGm: boolean,
  clearVisible: boolean,
): Uint8ClampedArray {
  const unexplored = isGm ? 0.55 : 1;
  const explored = isGm ? 0.25 : 0.6;
  const data = new Uint8ClampedArray(fog.cols * fog.rows * 4);
  for (let row = 0; row < fog.rows; row++) {
    for (let col = 0; col < fog.cols; col++) {
      const alpha =
        mask.isVisibleCell(col, row) && clearVisible
          ? 0
          : mask.isExploredCell(col, row)
            ? explored
            : unexplored;
      const offset = (row * fog.cols + col) * 4;
      data[offset] = (FOG_COLOR >> 16) & 0xff;
      data[offset + 1] = (FOG_COLOR >> 8) & 0xff;
      data[offset + 2] = FOG_COLOR & 0xff;
      data[offset + 3] = Math.round(alpha * 255);
    }
  }
  return data;
}

/**
 * The visible cells, and those next to one, as opaque pixels: drawn within the PCs' fields of vision, which end at the
 * walls, so the light reaches all the way to them rather than half a cell short.
 */
export function litPixels(fog: Fog, mask: FogMask): Uint8ClampedArray {
  const data = new Uint8ClampedArray(fog.cols * fog.rows * 4);
  for (let row = 0; row < fog.rows; row++) {
    for (let col = 0; col < fog.cols; col++) {
      if (!mask.isVisibleCell(col, row)) {
        continue;
      }
      for (let r = Math.max(0, row - 1); r <= Math.min(fog.rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(fog.cols - 1, col + 1); c++) {
          data[(r * fog.cols + c) * 4 + 3] = 255;
        }
      }
    }
  }
  return data;
}
