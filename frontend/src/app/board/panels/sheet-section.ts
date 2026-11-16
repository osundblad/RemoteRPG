import { Component, input, model } from '@angular/core';
import { Icon } from '../../ui/icon';

/**
 * A boxed section of a character sheet (Stats, Skills, ...) under its heading. It folds and unfolds by double-clicking
 * the heading, or with the arrow after it, which shows while the pointer is on the heading (always on touch screens).
 */
@Component({
  selector: 'app-sheet-section',
  imports: [Icon],
  host: { '[class.folded]': 'folded()' },
  template: `
    <div class="section-head" (dblclick)="toggle()">
      <span class="heading">{{ heading() }}</span>
      <button
        type="button"
        class="fold"
        [class.closed]="folded()"
        [attr.aria-expanded]="!folded()"
        [attr.aria-label]="(folded() ? 'Unfold ' : 'Fold ') + heading()"
        [title]="
          folded() ? 'Unfold (or double-click the heading)' : 'Fold (or double-click the heading)'
        "
        (click)="toggle()"
        (dblclick)="$event.stopPropagation()"
      >
        <app-icon name="chevron-down" [size]="14" />
      </button>
    </div>
    @if (!folded()) {
      <div class="section-body">
        <ng-content />
      </div>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 0;
      padding: 0.25rem 0.4rem 0.35rem;
      border: 1px solid #444;
      border-radius: 4px;
    }
    :host(.folded) {
      padding-bottom: 0.25rem;
    }
    .section-head {
      display: flex;
      align-items: center;
      gap: 0.2rem;
      user-select: none;
      cursor: default;
    }
    .heading {
      color: var(--muted);
      font-size: 0.75rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .fold {
      display: inline-flex;
      align-items: center;
      padding: 0;
      border: none;
      background: none;
      color: var(--muted);
      cursor: pointer;
      opacity: 0;
      transition: transform 0.15s;
    }
    .fold.closed {
      transform: rotate(-90deg);
    }
    .section-head:hover .fold,
    .fold:focus-visible {
      opacity: 1;
    }
    @media (hover: none) {
      .fold {
        opacity: 1;
      }
    }
    .section-body {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      min-width: 0;
    }
  `,
})
export class SheetSection {
  readonly heading = input.required<string>();
  readonly folded = model(false);

  protected toggle(): void {
    this.folded.update((folded) => !folded);
  }
}
