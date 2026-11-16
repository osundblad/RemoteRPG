import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';
import { Modal } from '../ui/modal';

/**
 * A modal confirmation dialog. Shown while {@link open} is true; the parent decides what confirming does.
 * Cancel is focused first so that a stray Enter never destroys anything; Escape and a click outside cancel.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Modal],
  template: `
    @if (open()) {
      <app-modal [heading]="heading()" (cancelled)="cancelled.emit()">
        <p>{{ message() }}</p>
        <div class="buttons">
          <button type="button" #cancel (click)="cancelled.emit()">Cancel</button>
          <button type="button" class="danger" (click)="confirmed.emit()">
            {{ confirmLabel() }}
          </button>
        </div>
      </app-modal>
    }
  `,
  styles: `
    p {
      margin: 0 0 1.25rem;
      color: var(--muted);
    }
    .buttons {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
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
