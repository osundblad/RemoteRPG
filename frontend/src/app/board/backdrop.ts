/**
 * Keeps the browser's context menu off a menu over the board, where Ctrl+click (a right click on a Mac) is for the
 * menus of the board; a real right click in a text field still gets it, for pasting.
 */
export function suppressContextMenu(event: MouseEvent): void {
  const target = event.target as HTMLElement | null;
  const textField = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (!textField || event.ctrlKey) {
    event.preventDefault();
  }
}

/**
 * Closes a popup from a press on its backdrop. A Ctrl/Cmd or Shift press (which opens the hit points or states of a
 * PC/NPC) goes on to the board below, so pressing another token opens its popup at once. The backdrop takes the
 * pointer again afterwards: the popup may stay open, showing the other token. Backdrops must also prevent the
 * context menu, which a Ctrl+click brings up on macOS.
 */
export function closeFromBackdrop(event: PointerEvent, close: () => void): void {
  const backdrop = event.currentTarget as HTMLElement | null;
  const passOn = event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey);
  let below: Element | null = null;
  if (backdrop && passOn) {
    backdrop.style.pointerEvents = 'none';
    below = document.elementFromPoint(event.clientX, event.clientY);
    backdrop.style.pointerEvents = '';
  }
  close();
  if (below instanceof HTMLCanvasElement) {
    below.dispatchEvent(new PointerEvent('pointerdown', event));
  }
}
