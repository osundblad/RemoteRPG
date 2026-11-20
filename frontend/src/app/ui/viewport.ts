/** Distance in pixels that overlays keep from the edges of the browser window. */
export const VIEWPORT_MARGIN = 8;

/**
 * Where a popup wants to start along one axis of the window (its left, or its top): one coordinate, or one on each
 * side of what it belongs to, {@code after} it (to its right, or below it) and {@code before} it (to its left, or
 * above it). The popup goes {@code before} only when it does not fit {@code after}.
 */
export type WantedStart = number | { after: number; before: number };

/**
 * Places a popup of the given size in the browser window: at the wanted left and top (see {@link WantedStart}), then
 * moved inside the window, keeping {@code margin} from its edges. A popup larger than the window is pinned to the top
 * left margin.
 */
export function placeInViewport(
  size: { width: number; height: number },
  wanted: { left: WantedStart; top: WantedStart },
  margin = VIEWPORT_MARGIN,
): { left: number; top: number } {
  return {
    left: placeOnAxis(wanted.left, size.width, window.innerWidth, margin),
    top: placeOnAxis(wanted.top, size.height, window.innerHeight, margin),
  };
}

/**
 * Moves a box of the given size, wanted with its top left corner at (x, y), so that it lies inside the browser window
 * (keeping {@link VIEWPORT_MARGIN} from the edges). A box larger than the window is pinned to the top left margin.
 */
export function fitInViewport(
  x: number,
  y: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const { left, top } = placeInViewport({ width, height }, { left: x, top: y });
  return { x: left, y: top };
}

/** The start of a popup {@code size} long on an axis of the window {@code extent} long. */
function placeOnAxis(wanted: WantedStart, size: number, extent: number, margin: number): number {
  const last = extent - margin - size;
  const start =
    typeof wanted === 'number' ? wanted : wanted.after <= last ? wanted.after : wanted.before;
  return Math.max(margin, Math.min(start, last));
}
