import { Component, computed, inject } from '@angular/core';
import { TravelSite } from '../core/models';
import { BoardTravel } from '../pages/board/board-travel';
import { Icon } from '../ui/icon';
import { siteKind, siteName } from './site-kinds';

/** Names in alphabetical order: ignoring case, numbers by value (Camp 2 before Camp 10). */
const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The Sites section of a travel map: the sites by name, to open with a double-click (or Enter). The GM also puts new
 * ones on the map, shows and hides them, and deletes them here; players have those they know of.
 */
@Component({
  selector: 'app-site-list',
  imports: [Icon],
  template: `
    @if (travel.mayChange()) {
      <button
        type="button"
        [class.active]="adding()"
        [attr.aria-pressed]="adding()"
        title="Put a site on the map: a town, a cave, a temple..."
        (click)="travel.startPlacing()"
      >
        + Site
      </button>
    }
    @if (travel.placing(); as placing) {
      <p class="hint" role="status">
        Click where the site {{ placing.siteId ? 'moves to' : 'goes' }}: the middle of a hex, or a
        corner. Escape cancels.
      </p>
    }
    <ul class="plain-list" aria-label="Sites on this map">
      @for (site of sorted(); track site.id) {
        @let name = nameOf(site);
        <li
          tabindex="0"
          [class.hidden-site]="site.hidden"
          [title]="name + ': double-click (or Enter) to open'"
          (dblclick)="travel.open(site.id)"
          (keydown.enter)="travel.open(site.id)"
        >
          <app-icon [name]="kindOf(site.type).icon" [size]="16" />
          <span class="name ellipsis">{{ name }}</span>
          @if (travel.mayChange()) {
            <button
              type="button"
              class="action"
              [attr.aria-label]="(site.hidden ? 'Stop hiding ' : 'Hide ') + name"
              [title]="
                site.hidden
                  ? 'Hidden from players, even when the hex is explored. Click to stop hiding it'
                  : 'Players see it once the hex is explored. Click to hide it'
              "
              (click)="travel.editSite(site.id, { hidden: !site.hidden })"
              (dblclick)="$event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon [name]="site.hidden ? 'eye-off' : 'eye'" [size]="14" />
            </button>
            <button
              type="button"
              class="trash"
              [attr.aria-label]="'Delete ' + name"
              title="Delete the site"
              (click)="travel.deleteSite(site.id)"
              (dblclick)="$event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          }
        </li>
      } @empty {
        <li class="empty">
          {{ travel.isGm() ? 'No sites on this map.' : 'No sites found yet.' }}
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .hint {
      margin: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
      margin: 0;
      font-size: var(--text-sm);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-xs);
      border-radius: var(--radius-sm);
      cursor: pointer;
      user-select: none;
    }
    li:hover,
    li:focus-visible {
      background: var(--tint);
    }
    li app-icon {
      flex: none;
    }
    li.empty {
      color: var(--muted);
      cursor: default;
      background: none;
    }
    .name {
      flex: 1;
    }
    .hidden-site .name {
      color: var(--muted);
    }
    /* Small and without a box, to fit the row; the trashcan keeps the colors of every trashcan. */
    .action,
    .trash {
      display: inline-flex;
      align-items: center;
      padding: var(--space-2xs);
      border: none;
      background: none;
    }
    .action {
      color: var(--muted);
    }
    .action:hover,
    .action:focus-visible {
      color: inherit;
    }
  `,
})
export class SiteList {
  protected readonly travel = inject(BoardTravel);
  protected readonly kindOf = siteKind;
  protected readonly nameOf = siteName;
  /** Whether the next hex clicked gets a new site. */
  protected readonly adding = computed(() => this.travel.placing()?.siteId === null);
  protected readonly sorted = computed<readonly TravelSite[]>(() =>
    [...(this.travel.travel()?.sites ?? [])].sort(
      (a, b) => NAME_ORDER.compare(siteName(a), siteName(b)) || a.id.localeCompare(b.id),
    ),
  );
}
