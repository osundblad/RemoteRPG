/**
 * Styles the sheet's view and its editor share: the grid of stats and the list of hit points (current HP in the
 * view, max HP in the editor).
 */
export const STATS_GRID_STYLES = `
  .stats {
    display: grid;
    /* A block of the sheet's layout may set how many columns. */
    grid-template-columns: var(--block-columns, repeat(auto-fill, minmax(4.2rem, 1fr)));
    gap: var(--space-xs);
    margin: 0;
  }
`;

export const HP_LIST_STYLES = `
  .hp {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-2xs);
    font-size: var(--text-sm);
  }
  .hp li {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }
  .hp .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hp input,
  .hp .current-hp {
    width: 3.6rem;
    flex-shrink: 0;
  }
  .hp li.hp-columns {
    margin: 0.2rem 0 -0.1rem;
    color: var(--muted);
    font-size: var(--text-xs);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .hp-columns .spacer-col {
    flex: 1;
    display: flex;
    justify-content: flex-end;
  }
  .hp-columns .hp-col {
    width: 3.6rem;
    flex-shrink: 0;
    text-align: center;
  }
  .hp-columns .ap-col {
    width: 3rem;
    flex-shrink: 0;
    text-align: center;
  }
`;

/** The list of gear and the list of weapons: a piece per line, turned on and off with its checkbox. */
export const GEAR_LIST_STYLES = `
  .gear-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: var(--block-columns, minmax(0, 1fr));
    gap: var(--space-2xs) var(--space-md);
    font-size: var(--text-sm);
  }
  .gear-list li {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--space-sm);
  }
  .gear-list label {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    cursor: pointer;
  }
  .gear-list .effects {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .gear-list .off label {
    color: var(--muted);
  }
`;
