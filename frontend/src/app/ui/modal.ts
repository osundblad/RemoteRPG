import { Component, input, output } from '@angular/core';

let nextId = 0;

/**
 * A modal dialog box over a dimmed page, with a heading and the projected content below it. Escape cancels; a click
 * on the dimmed page cancels too unless {@link closeOnBackdrop} is false (for dialogs holding a draft).
 */
@Component({
  selector: 'app-modal',
  template: `
    <div
      class="backdrop"
      (click)="closeOnBackdrop() && cancelled.emit()"
      (keydown.escape)="cancelled.emit()"
    >
      <div
        class="dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="headingId"
        [style.width]="'min(' + width() + ', calc(100vw - 2rem))'"
        (click)="$event.stopPropagation()"
      >
        <h2 [id]="headingId">{{ heading() }}</h2>
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--scrim);
      z-index: 100;
    }
    .dialog {
      max-height: calc(100vh - 2rem);
      overflow: auto;
      padding: var(--space-lg);
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      box-shadow: 0 10px 40px #000000b0;
    }
    h2 {
      margin: 0 0 0.75rem;
      font-size: var(--text-lg);
    }
  `,
})
export class Modal {
  readonly heading = input.required<string>();
  /** The widest the box gets, as a CSS length; it stays inside the window. */
  readonly width = input('26rem');
  readonly closeOnBackdrop = input(true);

  readonly cancelled = output<void>();

  protected readonly headingId = `modal-heading-${nextId++}`;
}
