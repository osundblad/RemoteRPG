/** With more entries than this, the list of tokens and the list of objects offer a filter field above them. */
export const LIST_FILTER_FROM = 10;

/**
 * Styles the list of tokens and the list of objects share: the filter field over the list, and a row per entry with
 * its swatch and name (the pick button that selects it) followed by small icon buttons (the actions). Those used now and
 * then (edit, delete) are in an "extra" group right after the name, which takes room from it only while it shows. A
 * hovered row is tinted, the selected one framed in the accent. The scrolling list of rows keeps room on the right for the scrollbar.
 */
export const ENTITY_ROW_STYLES = `
  /*
   * Room on the right for the scrollbar: an overlay scrollbar (macOS) floats over the rows and would cover their
   * actions, which sit at the right. Always there, so the rows do not shift when the list starts to scroll.
   */
  .list {
    padding-right: var(--space-md);
  }
  .filter {
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-sm);
  }
  .row {
    display: flex;
    align-items: center;
    gap: var(--space-2xs);
    padding-right: var(--space-xs);
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
  }
  .row:hover {
    background: var(--tint-hover);
  }
  .row.selected {
    background: color-mix(in srgb, var(--accent) 20%, transparent);
    border-color: var(--accent);
  }
  .row.unrevealed .pick {
    opacity: 0.55;
  }
  .pick {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-xs);
    text-align: left;
    font-size: var(--text-sm);
    background: none;
    border-color: transparent;
  }
  .action {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-xs);
    background: none;
    border-color: transparent;
    color: var(--muted);
  }
  .action:hover,
  .action.active {
    color: var(--text);
  }
  /*
   * Takes no room until its row is pointed at or worked with the keyboard, or its editor is open; on a touch screen,
   * until the row is selected. Not display: none, so that Tab reaches its buttons, which shows it.
   */
  .extra {
    flex: none;
    display: flex;
    gap: var(--space-2xs);
    width: 0;
    overflow: hidden;
  }
  .row:has(:focus-visible) .extra,
  .row:has(.extra .active) .extra {
    width: auto;
    overflow: visible;
  }
  @media (hover: hover) {
    .row:hover .extra {
      width: auto;
      overflow: visible;
    }
  }
  @media (hover: none) {
    .row.selected .extra {
      width: auto;
      overflow: visible;
    }
  }
  .swatch {
    flex: none;
    width: 1rem;
    height: 1rem;
    object-fit: cover;
    border: 1px solid var(--border-strong);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
