import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { valueOf } from './dom-events';
import { Modal, ModalActions } from './modal';

/** What is typed to confirm: short, whatever the campaign's name. */
const CONFIRM_WORD = 'delete';

/**
 * Asks to confirm deleting a campaign in the trash for good, on the home page or the admins' page. With anybody else in
 * it, it is confirmed by typing "delete", so a stray click never takes a campaign from its players; one's own empty
 * campaign needs only the button. The parent does the deleting.
 */
@Component({
  selector: 'app-delete-for-good-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Delete ' + name() + ' for good?'"
      width="32rem"
      [closeOnBackdrop]="!others()"
      (canceled)="canceled.emit()"
    >
      <p>
        Its maps, PCs and NPCs with their sheets, pictures, notes, handouts and logs are deleted
        now{{ others() ? ', for everybody in it' : '' }}. This cannot be undone.
      </p>
      @if (downloadUrl(); as url) {
        <p><a class="button small" [href]="url" download>Download campaign first</a></p>
      }
      @if (others()) {
        <label>
          <span
            >Type <strong>{{ word }}</strong> to confirm</span
          >
          <input
            #field
            name="confirmDelete"
            autocomplete="off"
            autocapitalize="none"
            [value]="typed()"
            (input)="typed.set(valueOf($event))"
          />
        </label>
      }
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button #cancel type="button" (click)="canceled.emit()">Cancel</button>
        <button
          type="button"
          class="danger"
          [disabled]="busy() || !confirmable()"
          (click)="confirmed.emit()"
        >
          Delete for good
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-md);
    }
    label {
      display: grid;
      gap: var(--space-xs);
    }
  `,
})
export class DeleteForGoodDialog {
  readonly name = input.required<string>();
  /** Whether anybody else is in the campaign: then the word is asked for. */
  readonly others = input.required<boolean>();
  /** Where the campaign downloads from, to keep a copy first; null when the viewer may not download it. */
  readonly downloadUrl = input<string | null>(null);
  /** While the deletion is under way: the button waits. */
  readonly busy = input(false);
  /** Why deleting failed. */
  readonly error = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly canceled = output<void>();

  protected readonly word = CONFIRM_WORD;
  protected readonly typed = signal('');
  protected readonly confirmable = computed(
    () => !this.others() || this.typed().trim().toLowerCase() === CONFIRM_WORD,
  );
  protected readonly valueOf = valueOf;
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    // The word to type, else Cancel, so that a stray Enter deletes nothing.
    afterNextRender(() => (this.field() ?? this.cancelButton()).nativeElement.focus());
  }
}
