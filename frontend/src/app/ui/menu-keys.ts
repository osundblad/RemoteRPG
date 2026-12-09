/**
 * The item of a menu a key moves the focus to, from the item in focus: Down and Up go round the items, Home and End to
 * the first and the last. Null for any other key, or a menu without items. With no item in focus, Down goes to the
 * first and Up to the last.
 */
export function menuItemFor<T extends Element>(
  key: string,
  items: readonly T[],
  focused: Element | null = document.activeElement,
): T | null {
  if (!items.length) {
    return null;
  }
  const at = items.indexOf(focused as T);
  switch (key) {
    case 'ArrowDown':
      return items[(at + 1) % items.length];
    case 'ArrowUp':
      return items[at <= 0 ? items.length - 1 : at - 1];
    case 'Home':
      return items[0];
    case 'End':
      return items[items.length - 1];
    default:
      return null;
  }
}
