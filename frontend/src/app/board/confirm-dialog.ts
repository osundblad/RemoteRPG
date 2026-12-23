import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';
import { Modal, ModalActions } from '../ui/modal';

/**
 * A modal confirmation dialog. Shown while {@link open} is true; the parent decides what confirming does.
 * Cancel is focused first so that a stray Enter never destroys anything; Escape and a click outside cancel.
 * Content given to it goes under the message, e.g. pictures of what is about to be deleted.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [Modal, ModalActions],
  template: `
    @if (open()) {
      <app-modal [heading]="heading()" (canceled)="canceled.emit()">
        <p>{{ message() }}</p>
        <ng-content />
        <app-modal-actions>
          <button type="button" #cancel (click)="canceled.emit()">Cancel</button>
          <button type="button" class="danger" (click)="confirmed.emit()">
            {{ confirmLabel() }}
          </button>
        </app-modal-actions>
      </app-modal>
    }
  `,
  styles: `
    p {
      margin: 0 0 1.25rem;
      color: var(--muted);
      /* A long email or name breaks onto the next line: cut off, the end of it (an email's domain) would not show. */
      overflow-wrap: anywhere;
    }
  `,
})
export class ConfirmDialog {
  readonly open = input.required<boolean>();
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input('Confirm');

  readonly confirmed = output<void>();
  readonly canceled = output<void>();

  private readonly cancelButton = viewChild<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    effect(() => this.cancelButton()?.nativeElement.focus());
  }
}
