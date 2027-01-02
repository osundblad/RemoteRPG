import { Component, inject, input, output } from '@angular/core';
import { BoardJourney } from '../pages/board/board-journey';
import { Modal, ModalActions } from '../ui/modal';
import { WhoComes } from './who-comes';

/** GM: adds those of the parties to the map shown who were not taken along to it. */
@Component({
  selector: 'app-add-from-parties-dialog',
  imports: [Modal, ModalActions, WhoComes],
  template: `
    <app-modal heading="Add from the parties" (canceled)="closed.emit()">
      <app-who-comes #who [mapId]="mapId()" departure="LATER" />
      <app-modal-actions>
        <button type="button" (click)="closed.emit()">Cancel</button>
        <button
          type="button"
          class="primary"
          [disabled]="!who.tokenIds().length"
          (click)="add(who.tokenIds())"
        >
          Add {{ who.tokenIds().length || '' }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
})
export class AddFromPartiesDialog {
  private readonly journey = inject(BoardJourney);

  /** The map shown. */
  readonly mapId = input.required<string>();
  readonly closed = output<void>();

  protected add(tokenIds: readonly string[]): void {
    this.journey.addHere(tokenIds);
    this.closed.emit();
  }
}
