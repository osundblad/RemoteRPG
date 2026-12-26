import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Modal, ModalActions } from './modal';

/**
 * Asks the campaign's owner whether to offer it to another GM: that nothing changes until they say yes, and what the
 * owner no longer can after that. The parent makes the offer. Nothing is lost by it, so its button is no warning.
 */
@Component({
  selector: 'app-offer-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Offer the campaign to ' + name() + '?'"
      width="32rem"
      (canceled)="canceled.emit()"
    >
      <p>
        Nothing changes until {{ name() }} says yes. The offer waits on their home page, so tell
        them.
      </p>
      <p class="after">
        Then the campaign is theirs: they can delete it, and remove you. You stay a Game Master, but
        can't take it back, delete it or download it.
      </p>
      <p class="hint">Want a copy? Download it first, on the Campaign page.</p>
      <app-modal-actions>
        <button #cancel type="button" (click)="canceled.emit()">Cancel</button>
        <button type="button" class="primary" (click)="confirmed.emit()">Offer it</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p {
      margin: 0 0 var(--space-md);
      overflow-wrap: anywhere;
    }
  `,
})
export class OfferCampaignDialog {
  /** The name of the GM it is offered to. */
  readonly name = input.required<string>();

  readonly confirmed = output<void>();
  readonly canceled = output<void>();
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    afterNextRender(() => this.cancelButton().nativeElement.focus());
  }
}
