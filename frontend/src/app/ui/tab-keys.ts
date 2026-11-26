/**
 * The tab an arrow key, Home or End moves to in a list of {@code count} tabs, from the tab at {@code index}, as in any
 * tab list: the arrows to the next or previous tab, round from the last to the first and back, Home and End to the
 * first and the last. Null for any other key.
 */
export function nextTab(key: string, index: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
      return (index + 1) % count;
    case 'ArrowLeft':
      return (index - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
