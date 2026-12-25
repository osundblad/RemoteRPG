import { Component } from '@angular/core';
import { Icon } from './icon';

/**
 * How the quiet links in a page's upper right corner look (`a.quiet-link`: a tea, feedback): muted text with an icon,
 * lined up with the buttons beside them by their padding, without their border.
 */
export const QUIET_LINK_STYLES = `
  :host {
    display: contents;
  }
  .quiet-link {
    display: inline-flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-sm) var(--space-xs);
    color: var(--muted);
    font-size: var(--text-sm);
    text-decoration: none;
    white-space: nowrap;
  }
  .quiet-link:is(:hover, :focus-visible) {
    color: var(--text);
  }
  .quiet-link:is(:hover, :focus-visible) app-icon {
    color: var(--accent);
  }
`;

/**
 * The link for buying the developer a tea, in the upper right corner of the home page (before Help) and of the token
 * maker (before the link back): in sight, but quieter than what is beside it (muted text without a border), so that it
 * does not compete with joining a game. A plain link to Buy Me a Coffee in a new tab, not their widget: the page runs no
 * script from elsewhere (see SecurityConfig's content security policy).
 */
@Component({
  selector: 'app-tea-link',
  imports: [Icon],
  template: `
    <a
      class="quiet-link tea-link"
      href="https://buymeacoffee.com/osundblad"
      target="_blank"
      rel="noopener noreferrer"
      title="Every cup of tea keeps me awake for another half hour, and helps make RemoteRPG a little better"
      ><app-icon name="cup" [size]="16" />Buy me a tea<span class="sr-only">
        (opens in a new tab)</span
      ></a
    >
  `,
  styles: QUIET_LINK_STYLES,
})
export class TeaLink {}
