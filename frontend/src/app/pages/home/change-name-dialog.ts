import {
  afterNextRender,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
  inject,
} from '@angular/core';
import { Modal, ModalActions } from '../../ui/modal';
import { LimitsService } from '../../core/limits';

/**
 * Changing the signed-in user's name, from the account menu's "Change your name...": a field with their name, Save
 * and Cancel. A dialog of its own, as a field cannot be one of a menu's items. It opens with the name in focus,
 * selected, to type over it. The page saves it (the server trims it) and closes it; a refusal shows under the field,
 * the name typed kept.
 */
@Component({
  selector: 'app-change-name-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal heading="Your name" [closeOnBackdrop]="false" (canceled)="canceled.emit()">
      <form (submit)="$event.preventDefault(); submit(field.value)">
        <label class="field">
          <span>The name the others see, in all your campaigns</span>
          <input
            #field
            name="displayName"
            [attr.maxlength]="limits().displayNameLength"
            required
            [value]="value()"
          />
        </label>
        @if (error(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        }
        <app-modal-actions>
          <button type="button" (click)="canceled.emit()">Cancel</button>
          <button type="submit" class="primary" [disabled]="busy()">Save</button>
        </app-modal-actions>
      </form>
    </app-modal>
  `,
  styles: `
    form {
      display: flex;
      flex-direction: column;
      gap: var(--space-md);
    }
    .problem {
      margin: 0;
    }
  `,
})
export class ChangeNameDialog {
  protected readonly limits = inject(LimitsService).limits;
  /** The name now. */
  readonly value = input.required<string>();
  /** While the new name is being saved. */
  readonly busy = input(false);
  /** Why the last name was refused. */
  readonly error = input<string | null>(null);
  /** The new name, as typed; not sent when it is only spaces. */
  readonly save = output<string>();
  /** Cancel or Escape. */
  readonly canceled = output<void>();

  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    // Before the dialog's own focus, which then leaves it in the field.
    afterNextRender(() => {
      const field = this.field().nativeElement;
      field.focus();
      field.select();
    });
  }

  protected submit(name: string): void {
    if (name.trim()) {
      this.save.emit(name);
    }
  }
}
