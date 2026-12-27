import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { LimitsService } from '../core/limits';
import { valueOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';

/** Asks an admin on a phone for a user's new name. The page saves it, and closes the dialog or says what was wrong. */
@Component({
  selector: 'app-admin-rename-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Rename ' + name()"
      [closeOnBackdrop]="false"
      (canceled)="canceled.emit()"
    >
      <form (submit)="$event.preventDefault(); save.emit(typed())">
        <label class="field">
          New name
          <input
            #field
            name="newName"
            autocomplete="off"
            [attr.maxlength]="limits().displayNameLength"
            [value]="typed()"
            (input)="typed.set(valueOf($event))"
          />
        </label>
        @if (error(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        }
        <app-modal-actions>
          <button type="button" (click)="canceled.emit()">Cancel</button>
          <button type="submit" [disabled]="busy()">{{ busy() ? 'Saving...' : 'Save' }}</button>
        </app-modal-actions>
      </form>
    </app-modal>
  `,
  styles: `
    button,
    input {
      min-height: 44px;
    }
    input {
      font-size: 1rem; /* an iPhone zooms in on a field with smaller text */
    }
    .problem {
      white-space: pre-line;
    }
  `,
})
export class AdminRenameDialog {
  protected readonly limits = inject(LimitsService).limits;
  /** The name the user has now, which the field starts with. */
  readonly name = input.required<string>();
  /** Whether the name is being saved. */
  readonly busy = input(false);
  /** Why the last name was refused. */
  readonly error = input<string | null>(null);

  /** The name typed, to be saved. */
  readonly save = output<string>();
  readonly canceled = output<void>();

  protected readonly typed = linkedSignal(() => this.name());
  protected readonly valueOf = valueOf;
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    afterNextRender(() => this.field().nativeElement.select());
  }
}
