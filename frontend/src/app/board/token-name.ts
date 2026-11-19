/** The size of a token's name under it, in board pixels (a square is 70). */
export const TOKEN_NAME_FONT_SIZE = 14;
/** Token names are drawn at least this tall on screen, in pixels, so they stay readable when zoomed out. */
export const MIN_TOKEN_NAME_SCREEN_SIZE = 12;
/** How far a name may grow over its board size, so a far zoomed-out board is not covered in names. */
const MAX_TOKEN_NAME_SCALE = 2;

/**
 * How much to enlarge the token names at a zoom (screen pixels per board pixel): not at all while they show at least
 * {@link MIN_TOKEN_NAME_SCREEN_SIZE} tall, otherwise just enough for that, up to {@link MAX_TOKEN_NAME_SCALE}.
 */
export function tokenNameScale(zoom: number): number {
  if (!(zoom > 0)) {
    return 1;
  }
  const needed = MIN_TOKEN_NAME_SCREEN_SIZE / (TOKEN_NAME_FONT_SIZE * zoom);
  return Math.min(MAX_TOKEN_NAME_SCALE, Math.max(1, needed));
}
