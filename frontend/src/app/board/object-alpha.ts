import { MapObject } from '../core/models';

/** How opaque the game master sees darkness, so that what it covers shows through. */
export const GM_DARKNESS_ALPHA = 0.4;

/**
 * How opaque an object is drawn. Players see objects as they are. The game master sees darkness see-through, and
 * dims what the players cannot see: an object that is not revealed, or one whose centre is unexplored. The centre of
 * darkness usually stays unexplored, as the PCs cannot see into it, so for darkness only being revealed counts.
 */
export function objectAlpha(object: MapObject, isGm: boolean, centreExplored: boolean): number {
  if (!isGm) {
    return 1;
  }
  const darkness = object.visionLimit !== null;
  const shown = object.revealed && (darkness || centreExplored);
  const alpha = darkness ? GM_DARKNESS_ALPHA : 1;
  return shown ? alpha : alpha / 2;
}
