import { Component, inject, input } from '@angular/core';
import { Router } from '@angular/router';
import { Icon } from './icon';

/**
 * The header of a full page (settings, admin, random tables): the title with an optional line under it, and on the
 * right the page's own buttons (projected) and the button back to the board.
 */
@Component({
  selector: 'app-page-header',
  imports: [Icon],
  template: `
    <div>
      <h1>{{ heading() }}</h1>
      @if (subtitle()) {
        <p>{{ subtitle() }}</p>
      }
    </div>
    <div class="actions">
      <ng-content />
      <button
        type="button"
        class="back"
        aria-label="Back to board"
        (click)="router.navigate(['/board'])"
      >
        <app-icon name="back" [size]="16" /> Board
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-lg);
      margin-bottom: var(--space-xl);
    }
    h1,
    p {
      margin: 0;
    }
    p {
      color: var(--muted);
    }
    .actions {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .back {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      white-space: nowrap;
    }
  `,
})
export class PageHeader {
  /** The page's title. */
  readonly heading = input.required<string>();
  /** A line under the title, e.g. what the page is for; left out when not given. */
  readonly subtitle = input<string>();

  protected readonly router = inject(Router);
}
