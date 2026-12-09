/**
 * Styles the two panels beside the board share, the tools panel on the left and the side panel on the right: a strip
 * of section icons (the host, on the panel's color), and the column of the section shown, which lies over the board
 * beside the strip instead of narrowing it, so the map stays where it is as the panel opens, closes or is resized. The
 * column scrolls its section ({@code .content}, with a {@code .head} and its {@code .title}), and may keep a pinned
 * section ({@code .dock}) as tall as it needs, or the whole column when it is alone there. Each panel says which side
 * the column flies out to, how wide it is, its shadow, and where its dock lies.
 */
export const FLYOUT_PANEL_STYLES = `
  :host {
    position: relative;
    display: flex;
    flex-shrink: 0;
    min-height: 0;
    background: var(--panel);
  }
  .column {
    position: absolute;
    top: 0;
    bottom: 0;
    z-index: var(--z-flyout);
    display: flex;
    flex-direction: column;
    max-width: calc(100vw - 7rem);
    min-height: 0;
    background: var(--panel);
  }
  .content {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    flex: 1 1 auto;
    min-height: 0;
    padding: var(--space-md);
    overflow-y: auto;
  }
  .dock {
    flex: 0 0 auto;
  }
  /* Alone in the column: the page's resize handle beside it is no div. */
  .dock:only-of-type {
    flex: 1 1 auto;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .title {
    margin: 0;
    font-size: var(--text-md);
  }
`;
