/**
 * Styles the selected token's card and the selected object's card share: a small button on the top right of the
 * card's border, across from its legend (the pencil that opens the editor, then Done that closes it), and a legend
 * name that a double-click edits.
 */
export const CARD_CORNER_STYLES = `
  fieldset {
    position: relative;
  }
  legend {
    max-width: calc(100% - 4rem);
    font-weight: 600;
  }
  legend.editable {
    cursor: pointer;
    user-select: none;
  }
  /* A fieldset's box starts under its legend, so the button is lifted by its own height to sit on the legend's line. */
  .corner {
    position: absolute;
    top: 0;
    right: var(--space-sm);
    transform: translateY(-100%);
    display: inline-flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: var(--space-2xs) var(--space-xs);
    font-size: var(--text-sm);
    background: var(--panel);
  }
  .corner.icon {
    border-color: transparent;
    color: var(--muted);
  }
  .corner.icon:hover {
    color: var(--text);
  }
`;

/**
 * Closes an editor on Escape, unless a control in it used the key already (an open color picker). A text field with
 * the focus is left first, so that what was typed is saved, as when Done is pressed.
 */
export function closeOnEscape(event: KeyboardEvent, close: () => void): void {
  if (event.defaultPrevented) {
    return;
  }
  const target = event.target;
  if (target instanceof HTMLElement && target !== document.body) {
    target.blur();
  }
  event.preventDefault();
  close();
}
