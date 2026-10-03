import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

/**
 * A modal confirmation dialog. Shown while {@link open} is true; the parent decides what confirming does.
 * Cancel is focused first so that a stray Enter never destroys anything; Escape and a click outside cancel.
 */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    @if (open()) {
      <div class="backdrop" (click)="cancelled.emit()" (keydown.escape)="cancelled.emit()">
        <div
          class="dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-heading"
          (click)="$event.stopPropagation()"
        >
          <h2 id="confirm-heading">{{ heading() }}</h2>
          <p>{{ message() }}</p>
          <div class="buttons">
            <button type="button" #cancel (click)="cancelled.emit()">Cancel</button>
            <button type="button" class="danger" (click)="confirmed.emit()">
              {{ confirmLabel() }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #000000a0;
      z-index: 100;
    }
    .dialog {
      width: min(26rem, calc(100vw - 2rem));
      padding: 1.25rem;
      background: var(--panel);
      border: 1px solid #ffffff22;
      border-radius: 12px;
      box-shadow: 0 10px 40px #000000b0;
    }
    h2 {
      margin: 0 0 0.5rem;
      font-size: 1.1rem;
    }
    p {
      margin: 0 0 1.25rem;
      color: var(--muted);
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
    }
  `,
})
export class ConfirmDialog {
  readonly open = input.required<boolean>();
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input('Confirm');

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    effect(() => this.cancelButton()?.nativeElement.focus());
  }
}
