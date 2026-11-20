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

/**
 * Handles a key pressed on a tab of a tab list (role="tablist", the tabs its only children): an arrow key, Home or End
 * moves the focus to the tab it goes to (see {@link nextTab}) and returns that tab's index, for the caller to select
 * it. Any other key is left alone and returns null.
 */
export function tabKeyTarget(event: KeyboardEvent, index: number, count: number): number | null {
  const next = nextTab(event.key, index, count);
  if (next === null) {
    return null;
  }
  event.preventDefault();
  const tablist = (event.target as HTMLElement).parentElement;
  (tablist?.children[next] as HTMLElement | undefined)?.focus();
  return next;
}
