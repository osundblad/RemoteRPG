import { Fog } from '../../core/models';
import { FogMask } from '../fog-mask';

/** The darkness of the fog of war. */
export const FOG_COLOR = 0x08080c;

/**
 * How dark the fog is over each cell, from 0 (clear) to 255, one per cell, row by row: unexplored cells darkest,
 * explored ones less dark, those seen now clear. Players get opaque darkness over unexplored areas; the game master sees
 * through it.
 */
export function fogAlphas(fog: Fog, mask: FogMask, isGm: boolean): Uint8ClampedArray {
  const unexplored = Math.round((isGm ? 0.55 : 1) * 255);
  const explored = Math.round((isGm ? 0.25 : 0.6) * 255);
  const alphas = new Uint8ClampedArray(fog.cols * fog.rows);
  for (let row = 0; row < fog.rows; row++) {
    for (let col = 0; col < fog.cols; col++) {
      alphas[row * fog.cols + col] = mask.isVisibleCell(col, row)
        ? 0
        : mask.isExploredCell(col, row)
          ? explored
          : unexplored;
    }
  }
  return alphas;
}

/** The cells seen now, opaque (255), and all others clear (0), one per cell, row by row. */
export function visibleAlphas(fog: Fog, mask: FogMask): Uint8ClampedArray {
  const alphas = new Uint8ClampedArray(fog.cols * fog.rows);
  for (let i = 0; i < alphas.length; i++) {
    alphas[i] = mask.isVisibleCell(i % fog.cols, Math.floor(i / fog.cols)) ? 255 : 0;
  }
  return alphas;
}
