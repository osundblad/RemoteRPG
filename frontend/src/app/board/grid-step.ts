/**
 * The cell an arrow key leads to in a grid laid out row by row in {@code columns} columns, where only the cells marked
 * in {@code usable} can be landed on: left and right go to the previous or next usable cell, up and down to the nearest
 * usable cell (by column) in the closest row above or below that has one. Null when there is none that way.
 */
export function gridStep(
  usable: readonly boolean[],
  from: number,
  dx: -1 | 0 | 1,
  dy: -1 | 0 | 1,
  columns: number,
): number | null {
  if (dx !== 0) {
    for (let i = from + dx; i >= 0 && i < usable.length; i += dx) {
      if (usable[i]) {
        return i;
      }
    }
    return null;
  }
  const column = from % columns;
  for (
    let row = Math.floor(from / columns) + dy;
    row >= 0 && row * columns < usable.length;
    row += dy
  ) {
    let best: number | null = null;
    for (let i = row * columns; i < Math.min((row + 1) * columns, usable.length); i++) {
      if (
        usable[i] &&
        (best === null || Math.abs((i % columns) - column) < Math.abs((best % columns) - column))
      ) {
        best = i;
      }
    }
    if (best !== null) {
      return best;
    }
  }
  return null;
}

/** The step of an arrow key, or null for any other key. */
export function arrowStep(key: string): { dx: -1 | 0 | 1; dy: -1 | 0 | 1 } | null {
  switch (key) {
    case 'ArrowLeft':
      return { dx: -1, dy: 0 };
    case 'ArrowRight':
      return { dx: 1, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: -1 };
    case 'ArrowDown':
      return { dx: 0, dy: 1 };
    default:
      return null;
  }
}
