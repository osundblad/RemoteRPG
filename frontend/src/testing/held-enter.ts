/** Whether Enter held down on the element would click it again and again, as the browser does at each repeat. */
export function clicksWhileHeld(element: Element): boolean {
  return element.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }),
  );
}
