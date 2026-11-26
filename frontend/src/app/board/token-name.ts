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

/** How wide a name may run before it goes on to a next line, in board pixels before enlarging: 1.5 squares. */
export const TOKEN_NAME_WRAP_WIDTH = 105;

/** The room a token's name takes on the board, in board pixels. */
export interface NameBox {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Names closer than this, in board pixels, count as running into each other. */
const NAME_GAP = 2;

/**
 * Which names to show so that none runs into another: the boxes are taken most important first, and each is shown
 * unless it overlaps one shown already. Boxes are looked up in a grid of cells as large as the largest box, so a
 * board full of tokens costs little.
 */
export function namesShown(boxes: readonly NameBox[]): Set<string> {
  const shown = new Set<string>();
  if (boxes.length === 0) {
    return shown;
  }
  const cell = Math.max(
    1,
    ...boxes.map((b) => Math.max(b.right - b.left, b.bottom - b.top) + NAME_GAP),
  );
  const grid = new Map<string, NameBox[]>();
  const cellsOf = (b: NameBox): string[] => {
    const keys: string[] = [];
    for (let cx = Math.floor(b.left / cell); cx <= Math.floor(b.right / cell); cx++) {
      for (let cy = Math.floor(b.top / cell); cy <= Math.floor(b.bottom / cell); cy++) {
        keys.push(`${cx},${cy}`);
      }
    }
    return keys;
  };
  const overlap = (a: NameBox, b: NameBox): boolean =>
    a.left < b.right + NAME_GAP &&
    b.left < a.right + NAME_GAP &&
    a.top < b.bottom + NAME_GAP &&
    b.top < a.bottom + NAME_GAP;
  for (const box of boxes) {
    const keys = cellsOf(box);
    if (keys.some((key) => grid.get(key)?.some((other) => overlap(box, other)))) {
      continue;
    }
    shown.add(box.id);
    for (const key of keys) {
      const list = grid.get(key);
      if (list) {
        list.push(box);
      } else {
        grid.set(key, [box]);
      }
    }
  }
  return shown;
}
