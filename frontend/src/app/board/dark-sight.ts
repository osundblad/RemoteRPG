import { brightness } from './color';
import type { Token } from '../core/models';
import { sizeOf } from '../core/token-size';
import { SQUARE_PX } from './board-growth';

/** How bright it must be for the PCs to see without lights, in percent, until the GM chooses (the same). */
export const DEFAULT_AMBIENT_SIGHT = 25;

/** Where a PC sees without light on a dark map: round where it stands, as far as {@code radius} board pixels. */
export interface DarkSight {
  x: number;
  y: number;
  radius: number;
}

/**
 * How far the PCs see on a dark map without light, as the server works it out: as far as their dark sight, or half their
 * vision when the ambient light is bright enough, and never beyond their vision; a large token as much further as its
 * edge is from its middle. What of it they see past the walls, the fog's visible cells say.
 */
export function darkSights(
  tokens: readonly Token[],
  ambientLight: string,
  ambientSight: number,
): DarkSight[] {
  const bright = Math.round(100 * brightness(ambientLight)) >= ambientSight;
  const sights: DarkSight[] = [];
  for (const token of tokens) {
    if (token.type !== 'PC') {
      continue;
    }
    const byAmbient = bright ? Math.floor((token.visionRadius + 1) / 2) : 0;
    const squares = Math.min(token.visionRadius, Math.max(token.darkSight ?? 0, byAmbient));
    if (squares > 0) {
      const extra = Math.max(0, (sizeOf(token) - 1) / 2);
      sights.push({ x: token.x, y: token.y, radius: (squares + extra) * SQUARE_PX });
    }
  }
  return sights;
}
