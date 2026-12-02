/**
 * Styles several pages share that are not global (yet): a section heading, and a table of records in a box of its
 * own.
 */

/**
 * A section of a page: its heading (h2), the same on every page (campaign, settings, random tables, the object
 * generator). A page may give it other margins.
 */
export const SECTION_HEADING_STYLES = `
  h2 {
    margin: 0 0 var(--space-sm);
    font-size: var(--text-md);
  }
`;

/**
 * A {@code table.data-table} in a box of its own ({@code .table-wrap}), which scrolls sideways when the table is too
 * wide for the page (the admin pages): the cells keep to one line and get room from the box's edge.
 */
export const BOXED_TABLE_STYLES = `
  .table-wrap {
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .table-wrap table.data-table {
    background: var(--panel);
  }
  .table-wrap th,
  .table-wrap td {
    padding: var(--space-sm) var(--space-md);
    white-space: nowrap;
  }
  .table-wrap tbody tr:last-child td {
    border-bottom: 0;
  }
`;

/**
 * A Markdown document shown as a page ({@code .guide}, the help and the terms of use): its sections ruled off, and
 * its code and tables boxed.
 */
export const GUIDE_STYLES = `
  .guide ::ng-deep h2 {
    margin-top: 2.5rem;
    padding-bottom: var(--space-xs);
    border-bottom: 1px solid var(--border);
  }
  .guide ::ng-deep h3 {
    margin-top: 1.75rem;
  }
  .guide ::ng-deep code {
    padding: 0 0.25em;
    border-radius: var(--radius-sm);
    background: var(--field);
  }
  .guide ::ng-deep pre {
    overflow-x: auto;
    padding: var(--space-md);
    border-radius: var(--radius);
    background: var(--field);
  }
  .guide ::ng-deep pre code {
    padding: 0;
  }
  .guide ::ng-deep table {
    border-collapse: collapse;
  }
  .guide ::ng-deep th,
  .guide ::ng-deep td {
    padding: var(--space-xs) var(--space-sm);
    border: 1px solid var(--border);
    vertical-align: top;
    text-align: left;
  }
`;
