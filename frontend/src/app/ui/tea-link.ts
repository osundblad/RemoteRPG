import { Component } from '@angular/core';
import { Icon } from './icon';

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
      class="tea-link"
      href="https://buymeacoffee.com/osundblad"
      target="_blank"
      rel="noopener noreferrer"
      title="Every cup of tea keeps me awake for another half hour, and helps make RemoteRPG a little better"
      ><app-icon name="cup" [size]="16" />Buy me a tea<span class="sr-only">
        (opens in a new tab)</span
      ></a
    >
  `,
  styles: `
    :host {
      display: contents;
    }
    /* Lined up with the buttons beside it: their padding, without their border. */
    .tea-link {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-sm) var(--space-xs);
      color: var(--muted);
      font-size: var(--text-sm);
      text-decoration: none;
    }
    .tea-link:is(:hover, :focus-visible) {
      color: var(--text);
    }
    .tea-link:is(:hover, :focus-visible) app-icon {
      color: var(--accent);
    }
  `,
})
export class TeaLink {}
