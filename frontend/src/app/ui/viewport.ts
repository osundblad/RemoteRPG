/** Distance in pixels that overlays keep from the edges of the browser window. */
export const VIEWPORT_MARGIN = 8;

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
  const maxX = window.innerWidth - width - VIEWPORT_MARGIN;
  const maxY = window.innerHeight - height - VIEWPORT_MARGIN;
  return {
    x: Math.max(VIEWPORT_MARGIN, Math.min(x, maxX)),
    y: Math.max(VIEWPORT_MARGIN, Math.min(y, maxY)),
  };
}
