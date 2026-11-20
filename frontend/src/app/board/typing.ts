/**
 * The input types that take typed text (or numbers and dates typed in), so a key pressed in them is not a shortcut.
 * A missing or unknown type reads as text.
 */
const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'email',
  'number',
  'password',
  'tel',
  'url',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
]);

/** The input types that move with the arrow keys themselves: a slider, and a radio button to the next of its group. */
const ARROW_INPUT_TYPES = new Set(['range', 'radio']);

/** The type of an input element (which reads as text when it is missing or unknown), or null for other elements. */
function inputType(element: HTMLElement): string | null {
  return element.tagName === 'INPUT' ? (element as HTMLInputElement).type || 'text' : null;
}

/**
 * Whether a key press goes into a text field, a select or other editable element, rather than being a shortcut.
 * Checkboxes, sliders, color inputs and the like are not typed in, so the shortcuts work on them.
 */
export function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) {
    return false;
  }
  const type = inputType(element);
  if (type !== null) {
    return TEXT_INPUT_TYPES.has(type);
  }
  const tag = element.tagName;
  return tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable === true;
}

/**
 * Whether the arrow keys pressed in {@code target} are its own: it is typed in ({@link isTyping}), or it is a slider
 * or radio button, which the arrows move.
 */
export function usesArrowKeys(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) {
    return false;
  }
  const type = inputType(element);
  return isTyping(element) || (type !== null && ARROW_INPUT_TYPES.has(type));
}
