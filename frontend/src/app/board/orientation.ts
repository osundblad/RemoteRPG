/** A window's size, in pixels. */
export interface WindowSize {
  windowWidth: number;
  windowHeight: number;
}

/**
 * Whether the window turned between portrait and landscape, as a tablet or phone does when it is turned: the board is
 * then fitted to the window again, as the view that suited the old shape no longer does.
 */
export function orientationFlipped(before: WindowSize, after: WindowSize): boolean {
  const landscape = (s: WindowSize) => s.windowWidth > s.windowHeight;
  return landscape(before) !== landscape(after);
}
