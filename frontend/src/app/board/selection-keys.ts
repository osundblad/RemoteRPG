/**
 * Whether a click or a box adds to a selection (or, on an item already selected, takes it away) rather than starting
 * a new one: Ctrl held, or Cmd on a Mac. One key for it on the whole board, as in a file manager's icons: objects,
 * walls and lines on the map, and the rows of the object list (where Shift selects a range). A Mac's Ctrl+click,
 * which elsewhere opens the context menu, reaches the board as a left press with Ctrl, as the board cancels the menu.
 */
export function addsToSelection(event: Pick<MouseEvent, 'ctrlKey' | 'metaKey'>): boolean {
  return event.ctrlKey || event.metaKey;
}
