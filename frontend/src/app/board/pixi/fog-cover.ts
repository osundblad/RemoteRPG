/** Where the fog's picture lies on the board: its top left corner, its scale and its size in picture pixels. */
export interface FogPlacement {
  x: number;
  y: number;
  /** Board pixels per picture pixel. */
  scaleX: number;
  scaleY: number;
  width: number;
  height: number;
}

/**
 * The piece of the fog's picture, in whole picture pixels, that covers {@code bounds} (in board pixels), cut to the
 * picture; null when they do not overlap.
 */
export function coverFrame(
  fog: FogPlacement,
  bounds: { left: number; top: number; right: number; bottom: number },
): { x: number; y: number; width: number; height: number } | null {
  const left = Math.max(0, Math.floor((bounds.left - fog.x) / fog.scaleX));
  const top = Math.max(0, Math.floor((bounds.top - fog.y) / fog.scaleY));
  const right = Math.min(fog.width, Math.ceil((bounds.right - fog.x) / fog.scaleX));
  const bottom = Math.min(fog.height, Math.ceil((bounds.bottom - fog.y) / fog.scaleY));
  if (right <= left || bottom <= top) {
    return null;
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}
