/**
 * What keeps the browser's own context menu where it helps: in text fields (paste, spelling), on links (open in a new
 * tab) and on text that was selected before the right-click (copy, look up). Shift+right-click always gets it, as a
 * way through to Inspect, Print or Translate.
 */
const KEEPS_MENU =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), a[href]';

/** The element an event happened on, or the element holding the text node it happened on. */
function elementOf(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  return target instanceof Node ? target.parentElement : null;
}

/**
 * Whether the document's selection, as it is now, is where the event points: under the pointer (an event's target is
 * the element, which may hold much more than what is selected), or, for a menu opened from the keyboard, in its
 * target.
 */
function selectedAt(doc: Document, event: MouseEvent, pointed: boolean): boolean {
  const selection = doc.getSelection();
  if (!selection || selection.isCollapsed) {
    return false;
  }
  for (let i = 0; i < selection.rangeCount; i++) {
    const range = selection.getRangeAt(i);
    const hit = pointed
      ? [...range.getClientRects()].some(
          (r) =>
            event.clientX >= r.left &&
            event.clientX <= r.right &&
            event.clientY >= r.top &&
            event.clientY <= r.bottom,
        )
      : event.target instanceof Node && range.intersectsNode(event.target);
    if (hit) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a right-click is left to the browser's menu: with Shift held, in a text field, on a link, or on text that
 * was already selected ({@link selected}, as it was when the button went down: a right-click on a Mac selects the
 * word under the pointer before the menu opens).
 */
export function keepsBrowserMenu(event: MouseEvent, selected: boolean): boolean {
  return event.shiftKey || selected || !!elementOf(event.target)?.closest(KEEPS_MENU);
}

/**
 * Keeps the browser's context menu shut everywhere in the app but where {@link keepsBrowserMenu} keeps it, so that a
 * right-click does what the app gives it (the board's menu, the rings, a roll) or nothing. Where the menu is kept
 * shut, the press of the right button is cancelled too, so that it does not select the word under the pointer (as on
 * a Mac). Elements that handle the right-click themselves still do, before this. Returns what takes it off again.
 */
export function guardBrowserMenu(doc: Document): () => void {
  /** Whether the press that opens the menu was on text already selected; null when no press came first (a key). */
  let selectedOnPress: boolean | null = null;
  const pressed = (event: MouseEvent) => {
    // The right button, or Ctrl with the left one: a right-click on a Mac.
    if (event.button !== 2 && !(event.button === 0 && event.ctrlKey)) {
      return;
    }
    const selected = selectedAt(doc, event, true);
    selectedOnPress = selected;
    // Only the right button's press is cancelled: a Ctrl+left press may start a drag.
    if (event.button === 2 && !keepsBrowserMenu(event, selected)) {
      event.preventDefault();
    }
  };
  const menu = (event: MouseEvent) => {
    const selected = selectedOnPress ?? selectedAt(doc, event, false);
    selectedOnPress = null;
    if (!keepsBrowserMenu(event, selected)) {
      event.preventDefault();
    }
  };
  doc.addEventListener('mousedown', pressed, true);
  doc.addEventListener('contextmenu', menu);
  return () => {
    doc.removeEventListener('mousedown', pressed, true);
    doc.removeEventListener('contextmenu', menu);
  };
}
