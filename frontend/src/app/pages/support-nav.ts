import { booleanAttribute, Component, input, signal } from '@angular/core';
import { inHelpTab } from '../core/help-tab';
import { FEEDBACK_TITLE } from '../ui/feedback-link';
import { Icon } from '../ui/icon';
import { BACK_LINK_STYLES, defaultBackLink } from '../ui/page-header';

/** One of the pages that tell about RemoteRPG rather than play it, by its route. */
export type SupportPage = 'help' | 'guide' | 'feedback' | 'about' | 'terms';

/** The support pages in the order they are linked, each with what it is for (as on the home page's footer). */
export const SUPPORT_PAGES: readonly { page: SupportPage; label: string; title: string }[] = [
  { page: 'help', label: 'Help', title: 'How everything works' },
  {
    page: 'guide',
    label: 'Step-by-step guides',
    title: 'One topic a page, with pictures, in a suggested order',
  },
  { page: 'feedback', label: 'Feedback', title: FEEDBACK_TITLE },
  { page: 'about', label: 'About', title: 'Who made it, and the open source it is made with' },
  {
    page: 'terms',
    label: 'Terms & privacy',
    title: 'The rules of this server, and what it keeps about you',
  },
];

/**
 * The line at the top of the support pages (the help, the step-by-step guides, feedback, About, the terms of use): links among
 * them, and on the right the way back into the app. In the help tab the board opened, that is Board, which closes the
 * tab so that the browser shows the game again (going to the board here would open a second one); should the browser
 * refuse to close it, a line says where the game is instead. Anywhere else it is the way back of the tool pages: the
 * board for a tab in a campaign (a page of the campaign links to the help in its own tab), the home page otherwise.
 * Marked {@code end}, at the bottom of the page, it is only that way back, for whoever has read to the end, with
 * what the page puts before it (a guide asks what was unclear). Plain
 * links, as the rest of these pages have, so they need no router to be shown.
 */
@Component({
  selector: 'app-support-nav',
  imports: [Icon],
  host: { '[class.end]': 'end()' },
  template: `
    @if (!end()) {
      <nav aria-label="Help and information">
        @for (link of pages; track link.page) {
          <a
            [href]="'#/' + link.page"
            [title]="link.title"
            [attr.aria-current]="link.page === current() ? 'page' : null"
            >{{ link.label }}</a
          >
        }
      </nav>
    }
    <ng-content />
    @if (!helpTab) {
      <a class="back" [href]="'#' + back().route" [attr.aria-label]="back().ariaLabel">
        <app-icon name="back" [size]="16" /> {{ back().label }}
      </a>
    } @else if (closeRefused()) {
      <p class="game-open" role="status">
        Your game is open in the tab you came from. You can close this one.
      </p>
    } @else {
      <button
        type="button"
        class="back"
        aria-label="Back to the board (closes this tab)"
        title="Your game is still open in the tab you came from; this closes the help."
        (click)="closeTab()"
      >
        <app-icon name="back" [size]="16" /> Board
      </button>
    }
  `,
  styles: [
    BACK_LINK_STYLES,
    `
      :host {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-sm) var(--space-lg);
        margin-bottom: var(--space-lg);
        font-size: var(--text-sm);
      }
      /* At the bottom: the way back alone, on the right as at the top, under a line that ends the page. */
      :host(.end) {
        justify-content: flex-end;
        margin: var(--space-xl) 0 0;
        padding-top: var(--space-lg);
        border-top: 1px solid var(--border);
      }
      /* The help tab's Board closes the tab, so it is a button, looking as the link back does elsewhere. */
      button.back {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        padding: var(--space-sm) var(--space-md);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--field);
        color: var(--text);
        font: inherit;
        white-space: nowrap;
        cursor: pointer;
      }
      button.back:hover {
        border-color: var(--accent);
      }
      .game-open {
        margin: 0;
        color: var(--muted);
      }
      nav {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
      }
      nav a {
        color: var(--muted);
        text-decoration: none;
      }
      nav a:hover {
        color: var(--text);
        text-decoration: underline;
      }
      nav a[aria-current] {
        color: var(--text);
        font-weight: 600;
      }
      /* Between the links; with no text of its own (after the slash), so it is not read as part of a link's name. */
      nav a + a::before {
        content: '•' / '';
        display: inline-block;
        margin: 0 var(--space-md);
        color: var(--muted);
        font-weight: normal;
      }
    `,
  ],
})
export class SupportNav {
  /** The support page it is on, marked as the current one; none on a page under one (a single guide). */
  readonly current = input<SupportPage>();
  /** Whether it is the one at the bottom of the page, with only the way back. */
  readonly end = input(false, { transform: booleanAttribute });

  protected readonly pages = SUPPORT_PAGES;
  protected readonly back = defaultBackLink();
  /** Whether this is the help tab the board opened. */
  protected readonly helpTab = inHelpTab();
  /** Whether the browser kept the tab open when Board asked it to close. */
  protected readonly closeRefused = signal(false);

  /** Closes the help tab; a browser that refuses (a tab no script opened) leaves it open, and then it says so. */
  protected closeTab(): void {
    window.close();
    setTimeout(() => {
      if (!window.closed) {
        this.closeRefused.set(true);
      }
    }, CLOSE_WAIT_MS);
  }
}

/** How long Board waits for the browser to close the tab before taking it as refused. */
export const CLOSE_WAIT_MS = 500;
