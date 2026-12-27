import {
  afterNextRender,
  Component,
  ElementRef,
  input,
  linkedSignal,
  output,
  viewChild,
  inject,
} from '@angular/core';
import { LimitsService } from '../core/limits';
import { valueOf } from './dom-events';
import { Modal, ModalActions } from './modal';

/**
 * Renaming a campaign from its row on the home page: a field with its name, selected to type over, Save and Cancel. The
 * page saves it (the server trims it) and closes the dialog; a refusal shows under the field, the name typed kept.
 */
@Component({
  selector: 'app-rename-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal heading="Rename campaign" [closeOnBackdrop]="false" (canceled)="canceled.emit()">
      <form (submit)="$event.preventDefault(); submit()">
        <label class="field">
          <span>Campaign name</span>
          <input
            #field
            name="campaignName"
            autocomplete="off"
            [maxLength]="limits().campaignNameLength"
            [value]="typed()"
            (input)="typed.set(valueOf($event))"
          />
        </label>
        <p class="hint">Everybody in the campaign sees the new name.</p>
        @if (error(); as message) {
          <p class="problem" role="alert">{{ message }}</p>
        }
        <app-modal-actions>
          <button type="button" (click)="canceled.emit()">Cancel</button>
          <button type="submit" class="primary" [disabled]="busy() || !changed()">Save</button>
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
export class RenameCampaignDialog {
  protected readonly limits = inject(LimitsService).limits;
  /** The name now, which the field starts with. */
  readonly name = input.required<string>();
  /** While the new name is being saved. */
  readonly busy = input(false);
  /** Why the last name was refused. */
  readonly error = input<string | null>(null);
  /** The new name, trimmed. */
  readonly save = output<string>();
  /** Cancel or Escape. */
  readonly canceled = output<void>();

  protected readonly valueOf = valueOf;
  protected readonly typed = linkedSignal(() => this.name());
  private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

  constructor() {
    // Before the dialog's own focus, which then leaves it in the field.
    afterNextRender(() => {
      const field = this.field().nativeElement;
      field.focus();
      field.select();
    });
  }

  /** Whether there is a name to save, other than the one the campaign has. */
  protected changed(): boolean {
    const name = this.typed().trim();
    return name !== '' && name !== this.name();
  }

  protected submit(): void {
    if (this.changed() && !this.busy()) {
      this.save.emit(this.typed().trim());
    }
  }
}
