import { booleanAttribute, Component, computed, inject, input, Signal } from '@angular/core';
import { Params, RouterLink } from '@angular/router';
import { AppVersionService } from '../core/app-version';
import { BoardStore } from '../core/board.store';
import { tabParticipant } from '../core/tab-login';
import { Icon } from './icon';
import { IconName } from './icons';

/** A link at the right of a page header that leads back to where the page was opened from. */
export interface BackLink {
  /** The link's word, e.g. "Board". */
  readonly label: string;
  /** The route it opens, e.g. "/board". */
  readonly route: string;
  /** What the route is opened with, e.g. the picture to select there. */
  readonly queryParams?: Params;
  /** What it says to a screen reader, with the word in it, e.g. "Back to board". */
  readonly ariaLabel: string;
  /** Its icon; the back arrow when not given. */
  readonly icon?: IconName;
}

/** Back to the board, from a page of the campaign the tab is in. */
export const BACK_TO_BOARD: BackLink = {
  label: 'Board',
  route: '/board',
  ariaLabel: 'Back to board',
};

/** Back to the home page, from a page opened in no campaign (e.g. by an admin, or from the home page's links). */
export const BACK_HOME: BackLink = {
  label: 'Home',
  route: '/',
  ariaLabel: 'Back to the home page',
};

/**
 * The way back into the app from a page that is not opened from another one: the board for a tab in a campaign, the
 * home page otherwise. A tab is in a campaign when it has entered one, or when it has a campaign login that a page
 * without a guard (the object generator) has not restored after a reload; the board's guard restores it, or sends the
 * tab home. Called where {@code inject} works, e.g. a component's field.
 */
export function defaultBackLink(): Signal<BackLink> {
  const store = inject(BoardStore);
  return computed(() => (store.me() !== null || !!tabParticipant() ? BACK_TO_BOARD : BACK_HOME));
}

/** A link back that looks like the buttons beside it: {@code a.back}, with its icon and word. */
export const BACK_LINK_STYLES = `
  a.back {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    padding: var(--space-sm) var(--space-md);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--field);
    color: var(--text);
    text-decoration: none;
    white-space: nowrap;
  }
  a.back:hover {
    border-color: var(--accent);
  }
`;

/**
 * The header of a full page (settings, admin, random tables): the title with an optional line under it, and on the
 * right the page's own buttons (projected) and the links back. By default that is Board when the tab is in a campaign
 * and Home otherwise; a page that is opened from another one (a table project from the projects) names its own.
 * Content marked {@code pageHeaderTitle} goes beside the title, e.g. what the page shows or a button that edits it.
 * Once a new version of the app is out, Reload for new version comes before the links (see AppVersionService).
 */
@Component({
  selector: 'app-page-header',
  imports: [Icon, RouterLink],
  host: { '[class.bar]': 'bar()' },
  template: `
    <div class="title">
      @if (heading()) {
        <h1>{{ heading() }}</h1>
      }
      <ng-content select="[pageHeaderTitle]" />
      @if (subtitle()) {
        <p>{{ subtitle() }}</p>
      }
    </div>
    <div class="actions">
      <ng-content />
      @if (version.available()) {
        <button
          type="button"
          class="new-version"
          title="Reload to get the new version of RemoteRPG; nothing saved is lost."
          (click)="version.reload()"
        >
          <app-icon name="reload" [size]="16" /> Reload for new version
        </button>
      }
      @for (link of backLinks(); track link.route) {
        <a
          class="back"
          [routerLink]="link.route"
          [queryParams]="link.queryParams"
          [attr.aria-label]="link.ariaLabel"
        >
          <app-icon [name]="link.icon ?? 'back'" [size]="16" /> {{ link.label }}
        </a>
      }
    </div>
  `,
  styles: [
    BACK_LINK_STYLES,
    `
      :host {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-lg);
        margin-bottom: var(--space-xl);
      }
      /* A bar across the top of a page that fills the window (a table project), rather than the head of a column. */
      :host(.bar) {
        gap: var(--space-md);
        margin-bottom: 0;
        padding: var(--space-sm) var(--space-lg);
        background: var(--panel);
      }
      .title {
        display: flex;
        flex: 1;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 var(--space-md);
        min-width: 0;
      }
      h1,
      p {
        margin: 0;
      }
      p {
        flex-basis: 100%;
        color: var(--muted);
      }
      :host(.bar) h1 {
        font-size: var(--text-xl);
      }
      :host(.bar) p {
        font-size: var(--text-sm);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
      }
      .new-version {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        white-space: nowrap;
      }
      .new-version app-icon {
        color: var(--accent-text);
      }
    `,
  ],
})
export class PageHeader {
  protected readonly version = inject(AppVersionService);
  /** The page's title; left out while the page shows something else in its place (a form that renames it). */
  readonly heading = input.required<string>();
  /** A line under the title, e.g. what the page is for; left out when not given. */
  readonly subtitle = input<string>();
  /** Where the links back go, first the nearest; by default the board in a campaign and the home page outside one. */
  readonly back = input<BackLink | readonly BackLink[]>();
  /** Whether the header is a bar across a page that fills the window, with a smaller title. */
  readonly bar = input(false, { transform: booleanAttribute });

  private readonly defaultBack = defaultBackLink();

  protected readonly backLinks = computed((): readonly BackLink[] => {
    const back = this.back();
    if (back) {
      return Array.isArray(back) ? back : [back as BackLink];
    }
    return [this.defaultBack()];
  });
}
