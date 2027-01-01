import { Component, computed, inject } from '@angular/core';
import { TravelSite } from '../core/models';
import { BoardTravel } from '../pages/board/board-travel';
import { BoardStore } from '../core/board.store';
import { Icon } from '../ui/icon';
import { UnsavedMark } from '../ui/unsaved-text';
import { siteKind, siteName } from './site-kinds';

/** Names in alphabetical order: ignoring case, numbers by value (Camp 2 before Camp 10). */
const NAME_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * The Sites section of a travel map: the sites by name, shown on the map with a click and opened with a double-click (or
 * Enter). The GM also shows and hides them, and deletes them here; players have those they know of.
 */
@Component({
  selector: 'app-site-list',
  imports: [Icon, UnsavedMark],
  template: `
    <ul class="plain-list" aria-label="Sites on this map">
      @for (site of sorted(); track site.id) {
        @let name = nameOf(site);
        <li
          tabindex="0"
          [class.hidden-site]="site.hidden"
          [title]="name + ': click to show it on the map, double-click (or Enter) to open it'"
          (click)="travel.showSite(site.id)"
          (dblclick)="travel.open(site.id)"
          (keydown.enter)="travel.open(site.id)"
        >
          <app-icon [name]="kindOf(site.type).icon" [size]="16" />
          <span class="name ellipsis">{{ name }}</span>
          @if (unsaved().has(site.id)) {
            <app-unsaved-mark />
          }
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
              (click)="$event.stopPropagation(); travel.setSiteHidden(site.id, !site.hidden)"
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
              (click)="$event.stopPropagation(); travel.deleteSite(site.id)"
              (dblclick)="$event.stopPropagation()"
              (keydown.enter)="$event.stopPropagation()"
            >
              <app-icon name="trash" [size]="16" />
            </button>
          }
        </li>
      } @empty {
        <li class="empty">
          {{
            travel.isGm()
              ? 'No sites yet. Add one with Sites in Paint, or click a hex in Travel.'
              : 'No sites found yet.'
          }}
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
  /** GM: the ids of the things with a text that is not saved. */
  protected readonly unsaved = inject(BoardStore).unsavedIds;
  protected readonly kindOf = siteKind;
  protected readonly nameOf = siteName;
  protected readonly sorted = computed<readonly TravelSite[]>(() =>
    [...(this.travel.travel()?.sites ?? [])].sort(
      (a, b) => NAME_ORDER.compare(siteName(a), siteName(b)) || a.id.localeCompare(b.id),
    ),
  );
}
