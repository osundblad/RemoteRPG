import { afterNextRender, Component, ElementRef, input, output, viewChild } from '@angular/core';
import { Modal, ModalActions } from './modal';

/**
 * Asks a GM whether to become the owner of the campaign offered to them, on the home page or the board: what only the
 * owner can do, what they take on, and that they can't simply leave it afterwards. The parent does the accepting; Not
 * now leaves the offer waiting.
 */
@Component({
  selector: 'app-accept-campaign-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'Become the owner of ' + campaign() + '?'"
      width="32rem"
      (canceled)="canceled.emit()"
    >
      <p>{{ owner() }} offers it to you.</p>
      <ul>
        <li>Only you can then delete it, download it, make Game Masters and remove them.</li>
        <li>
          You answer for what is in it, its pictures too (<a
            href="#/terms"
            target="_blank"
            rel="noopener"
            >terms of use</a
          >).
        </li>
        <li>
          You can't leave it without deleting it, or giving it to another Game Master, who must say
          yes too.
        </li>
      </ul>
      <p>{{ owner() }} stays a Game Master and can't take it back.</p>
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button #cancel type="button" (click)="canceled.emit()">Not now</button>
        <button type="button" class="primary" [disabled]="busy()" (click)="confirmed.emit()">
          Become owner
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    p,
    ul {
      margin: 0 0 var(--space-md);
      overflow-wrap: anywhere;
    }
    ul {
      padding-left: 1.25rem;
    }
    li + li {
      margin-top: var(--space-xs);
    }
  `,
})
export class AcceptCampaignDialog {
  readonly campaign = input.required<string>();
  /** The name of the owner, who offers it. */
  readonly owner = input.required<string>();
  /** While it is being accepted: the button waits. */
  readonly busy = input(false);
  /** Why accepting failed. */
  readonly error = input<string | null>(null);

  readonly confirmed = output<void>();
  readonly canceled = output<void>();
  private readonly cancelButton = viewChild.required<ElementRef<HTMLButtonElement>>('cancel');

  constructor() {
    // So that a stray Enter takes nothing on
    afterNextRender(() => this.cancelButton().nativeElement.focus());
  }
}
