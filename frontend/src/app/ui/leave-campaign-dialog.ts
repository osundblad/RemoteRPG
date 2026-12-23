import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Modal, ModalActions } from './modal';

/**
 * Asks to confirm leaving a campaign, from its row on the home page: says what becomes of the characters and what
 * coming back takes, and points to archiving for whoever only wants it off their list. The parent does the leaving.
 */
@Component({
  selector: 'app-leave-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal [heading]="'Leave ' + name() + '?'" width="32rem" (canceled)="canceled.emit()">
      <p>
        You will no longer be in this campaign. Your characters stay in it, with the Game Master.
      </p>
      <p class="back">
        @if (gameMaster()) {
          To come back you need a new invitation, and the owner must make you a Game Master again.
        } @else {
          To come back you need a new invitation, and the Game Master must give you your characters
          again.
        }
        @if (guest()) {
          Your rejoin link stops working.
        }
      </p>
      <p class="hint">Only want it off your list? Archive it instead.</p>
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button #cancel type="button" (click)="canceled.emit()">Cancel</button>
        <button type="button" class="danger" [disabled]="busy()" (click)="confirmed.emit()">
          Leave campaign
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-md);
    }
  `,
})
export class LeaveCampaignDialog {
  readonly name = input.required<string>();
  /** Whether the one leaving is a GM of the campaign, besides its owner. */
  readonly gameMaster = input(false);
  /** Whether they are in it as a guest, who comes back with a rejoin link otherwise. */
  readonly guest = input(false);
  /** While they are leaving: the button waits. */
  readonly busy = input(false);
  /** Why leaving failed. */
  readonly error = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly canceled = output<void>();
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    // So that a stray Enter leaves nothing
    afterNextRender(() => this.cancelButton().nativeElement.focus());
  }
}
