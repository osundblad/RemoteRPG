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

/**
 * The tags, headings and pictures of a Markdown page made by helpGuide (the help and the step-by-step guides): "(GM)"
 * and "(admin)" tags, pictures at their own size, boxes for pictures still to come, and small pictures beside their
 * text.
 */
export const PICTURE_STYLES = `
  .guide ::ng-deep .tag {
    margin-left: 0.3em;
    padding: 0 0.35em;
    border: 1px solid currentColor;
    border-radius: var(--radius-sm);
    font-size: 0.7rem;
    font-weight: 600;
    vertical-align: middle;
    color: var(--gold);
  }
  .guide ::ng-deep .tag.admin {
    color: var(--accent);
  }
  .guide ::ng-deep :is(h2, h3) {
    scroll-margin-top: var(--space-lg);
    clear: both; /* a small picture stays in its section */
  }
  .guide ::ng-deep img {
    display: block;
    max-width: 100%;
    height: auto;
    margin: var(--space-md) auto;
    border-radius: var(--radius);
  }
  .guide ::ng-deep .picture-mock {
    display: grid;
    gap: var(--space-xs);
    place-content: center;
    min-height: 9rem;
    margin: var(--space-md) 0;
    padding: var(--space-lg);
    border: 2px dashed var(--border-strong);
    border-radius: var(--radius-lg);
    background: var(--panel-sunken);
    color: var(--muted);
    text-align: center;
  }
  .guide ::ng-deep .mock-label {
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    font-size: var(--text-sm);
  }
  .guide ::ng-deep .mock-shows {
    color: var(--text);
  }
  .guide ::ng-deep .mock-file {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
  /*
   * A step and its slim picture: side by side, every slim picture as wide as the others so that the steps line up;
   * under the text, in the middle, on a window too narrow for both.
   */
  .guide ::ng-deep .beside {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    column-gap: var(--space-lg);
  }
  .guide ::ng-deep .beside-text {
    flex: 1 1 20rem;
    min-width: 0;
  }
  .guide ::ng-deep .beside-picture {
    flex: 0 1 22rem;
    min-width: 0;
    margin-inline: auto;
  }
  .guide ::ng-deep .beside-picture img {
    width: 100%;
    margin: 0;
  }
  /* One of the app's icons in the text, in a box as on its tool's button, so it is found again in the toolbar. */
  .guide ::ng-deep .tool-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.75rem;
    height: 1.75rem;
    margin-right: 0.35em;
    vertical-align: middle;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--field);
    color: var(--text);
  }
  /* A list of tools, each starting with its icon: the icon is the bullet, the text wrapping in line after it. */
  .guide ::ng-deep ul:has(> li > .tool-icon:first-child) {
    list-style: none;
    padding-left: 0;
  }
  .guide ::ng-deep li:has(> .tool-icon:first-child) {
    margin: var(--space-sm) 0;
    padding-left: 2.25rem;
    text-indent: -2.25rem;
  }
  /* With the space after it in the text, as wide as the indent. */
  .guide ::ng-deep li > .tool-icon:first-child {
    margin-right: 0.25rem;
  }
  /* A small picture: to the right of the paragraph or list item it starts, the text going round it. */
  .guide ::ng-deep .small {
    float: right;
    clear: right;
    width: 15rem;
    margin: 0.3rem 0 var(--space-sm) var(--space-lg);
  }
  .guide ::ng-deep .picture-mock.small {
    min-height: 6rem;
    padding: var(--space-sm) var(--space-md);
    font-size: var(--text-sm);
    line-height: 1.35;
  }
  @media (max-width: 640px) {
    .guide ::ng-deep .small {
      float: none;
      width: auto;
      margin: var(--space-sm) 0;
    }
  }
`;
