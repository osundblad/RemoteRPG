import { Component, computed, inject, input } from '@angular/core';
import { Icon } from '../../ui/icon';
import { DesignerLayout } from './designer-layout';

/**
 * A pane of the sheet designer's side (Components, Outline) under its heading, which folds and unfolds with a click on
 * the heading's line, as the token list's PCs and NPCs do, or with the arrow after the heading (the one to focus from
 * the keyboard), which shows while the pointer is on the heading (always on touch screens). Whether it is folded is
 * remembered with the designer's other folds ({@link DesignerLayout}, under {@link foldKey}).
 *
 * Content marked {@code paneActions} goes at the end of the heading's line (the button that hides the side); the rest
 * is the pane's body, hidden rather than removed while folded, so what is typed or chosen in it stays.
 */
@Component({
  selector: 'app-designer-pane',
  imports: [Icon],
  host: {
    role: 'region',
    '[attr.aria-labelledby]': 'headingId()',
    '[class.folded]': 'folded()',
  },
  template: `
    <!-- The click on the line is for the pointer only: the arrow is the control to focus and press from the keyboard,
         with aria-expanded, so the line is no second one. -->
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
    <div class="pane-head" (click)="headClicked($event)">
      <h2 [id]="headingId()">{{ heading() }}</h2>
      <button
        type="button"
        class="fold"
        [class.closed]="folded()"
        [attr.aria-expanded]="!folded()"
        [attr.aria-label]="(folded() ? 'Unfold ' : 'Fold ') + heading()"
        [title]="folded() ? 'Unfold' : 'Fold'"
      >
        <app-icon name="chevron-down" [size]="14" />
      </button>
      <span class="actions"><ng-content select="[paneActions]" /></span>
    </div>
    <div class="body" [hidden]="folded()">
      <ng-content />
    </div>
  `,
  styles: `
    :host {
      display: block;
      padding: var(--space-sm);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .pane-head {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-height: 1.75rem;
      user-select: none;
      cursor: pointer;
    }
    :host(:not(.folded)) .pane-head {
      margin-bottom: var(--space-xs);
    }
    h2 {
      margin: 0;
      font-size: var(--text-sm);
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
    .pane-head:hover .fold,
    .fold:focus-visible {
      opacity: 1;
    }
    @media (hover: none) {
      .fold {
        opacity: 1;
      }
    }
    .actions {
      display: flex;
      margin-left: auto;
      color: var(--muted);
    }
  `,
})
export class DesignerPane {
  /** The pane's name, on its heading and its arrow. */
  readonly heading = input.required<string>();
  /** The id of the heading, which names the pane. */
  readonly headingId = input.required<string>();
  /** The name its fold is remembered by among the designer's folds. */
  readonly foldKey = input.required<string>();

  private readonly layout = inject(DesignerLayout);
  /** Whether only the heading shows. */
  readonly folded = computed(() => !this.layout.isOpen(this.foldKey()));

  /**
   * A click on the heading's line or its arrow folds or unfolds the pane; one on another control there (the button
   * that hides the side) is that control's. The second click of a double-click is left alone, so a double-click folds
   * once rather than folding and unfolding again. A click from the keyboard counts no clicks (0).
   */
  protected headClicked(event: MouseEvent): void {
    const head = event.currentTarget as Element;
    const control = (event.target as Element).closest('button, input, label, select, a');
    const other = control && head.contains(control) && !control.classList.contains('fold');
    if (!other && event.detail <= 1) {
      this.layout.setOpen(this.foldKey(), this.folded());
    }
  }
}
