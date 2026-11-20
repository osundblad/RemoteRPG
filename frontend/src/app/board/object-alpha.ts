import { MapObject } from '../core/models';

/** How opaque the game master sees darkness, so that what it covers shows through. */
export const GM_DARKNESS_ALPHA = 0.4;

/**
 * How opaque an object is drawn. Players see objects with their own opacity. The game master sees darkness at most
 * {@link GM_DARKNESS_ALPHA}, and dims what the players cannot see to half: an object that is not revealed, or one
 * whose centre is unexplored. The PCs see only a little way into darkness, so its centre often stays unexplored: for
 * darkness only being revealed counts.
 */
export function objectAlpha(object: MapObject, isGm: boolean, centreExplored: boolean): number {
  if (!isGm) {
    return object.opacity;
  }
  const darkness = object.visionLimit !== null;
  const shown = object.revealed && (darkness || centreExplored);
  const alpha = darkness ? Math.min(object.opacity, GM_DARKNESS_ALPHA) : object.opacity;
  return shown ? alpha : alpha / 2;
}

/** How opaque an object's picture over the tokens is drawn, compared with the object, while a token is under it. */
export const OVERHEAD_FADED_ALPHA = 0.35;

/**
 * How opaque an object's picture over the tokens (a crown, a roof) is drawn: as the object (see {@link objectAlpha}),
 * and see-through while {@code covering} a token the viewer sees, so the token shows.
 */
export function overheadAlpha(
  object: MapObject,
  isGm: boolean,
  centreExplored: boolean,
  covering: boolean,
): number {
  const alpha = objectAlpha(object, isGm, centreExplored);
  return covering ? alpha * OVERHEAD_FADED_ALPHA : alpha;
}
