import { Component, input, output } from '@angular/core';
import { SafeHtml } from '@angular/platform-browser';
import { HomeRecap } from '../../core/models';
import { Modal, ModalActions } from '../../ui/modal';

/** A recap of a campaign's last session, read on the home page: its title and text. Its picture is seen in the game. */
@Component({
  selector: 'app-recap-reader',
  imports: [Modal, ModalActions],
  template: `
    <app-modal [heading]="recap().title || 'Recap'" width="34rem" (cancelled)="closed.emit()">
      <div class="md" [innerHTML]="html()"></div>
      @if (recap().picture) {
        <p class="hint">It has a picture too: enter the game to see it.</p>
      }
      <app-modal-actions>
        <button type="button" class="primary" (click)="closed.emit()">Close</button>
      </app-modal-actions>
    </app-modal>
  `,
})
export class RecapReader {
  readonly recap = input.required<HomeRecap>();
  /** Its text as HTML, cleaned of all but plain formatting (see {@code markdownHtml}). */
  readonly html = input.required<SafeHtml>();
  readonly closed = output<void>();
}
