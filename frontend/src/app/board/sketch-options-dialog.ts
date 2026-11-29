import { Component, output, signal } from '@angular/core';
import { checkedOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import { rememberedSketchOptions, rememberSketchOptions, SketchOptions } from './sketch-options';

/**
 * Asks what a hand-drawn picture of the map shows before it is drawn: in pencil or in pen, the grid only inside the
 * rooms or everywhere, and the rock outside the walls hatched or not (the walls end as they are drawn on the board). It starts with what this browser chose
 * last, and keeps what is drawn with for the next picture.
 */
@Component({
  selector: 'app-sketch-options-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal heading="Hand-drawn picture of the map" (cancelled)="cancelled.emit()">
      <fieldset class="drawn-with">
        <legend>Drawn with</legend>
        <label>
          <input
            type="radio"
            name="drawnWith"
            value="pencil"
            [checked]="drawnWith() === 'pencil'"
            (change)="drawnWith.set('pencil')"
          />
          Pencil
        </label>
        <label>
          <input
            type="radio"
            name="drawnWith"
            value="pen"
            [checked]="drawnWith() === 'pen'"
            (change)="drawnWith.set('pen')"
          />
          Pen
        </label>
      </fieldset>
      <p class="hint">
        Pencil: grey, grainy graphite, lighter where the hand is quick. Pen: dark ink lines of a
        steady width.
      </p>
      <label class="field check">
        <input
          type="checkbox"
          name="gridInRooms"
          [checked]="gridInRooms()"
          (change)="gridInRooms.set(on($event))"
        />
        Grid only inside the rooms
      </label>
      <p class="hint">The rooms are where the map has floors; without floors there is no grid.</p>
      <label class="field check">
        <input
          type="checkbox"
          name="hatching"
          [checked]="hatching()"
          (change)="hatching.set(on($event))"
        />
        Dyson hatching outside the walls
      </label>
      <p class="hint">
        The rock outside thin walls that bound a floor, hatched as on Dyson Logos's dungeon maps.
      </p>
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" (click)="draw()">Draw</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    /* The two tools side by side. */
    .drawn-with {
      display: flex;
      gap: var(--space-md);
      margin: 0 0 var(--space-xs);
      padding: 0;
      border: 0;
    }
    .drawn-with legend {
      float: left;
      margin-right: var(--space-sm);
      padding: 0;
    }
    .drawn-with label {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .hint {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
})
export class SketchOptionsDialog {
  /** Draw was pressed, with these options (kept in this browser for the next picture). */
  readonly drawn = output<SketchOptions>();
  readonly cancelled = output<void>();

  private readonly start = rememberedSketchOptions();
  protected readonly gridInRooms = signal(this.start.gridInRooms);
  protected readonly hatching = signal(this.start.hatching);
  protected readonly drawnWith = signal(this.start.drawnWith);

  protected on(event: Event): boolean {
    return checkedOf(event);
  }

  protected draw(): void {
    const options: SketchOptions = {
      gridInRooms: this.gridInRooms(),
      hatching: this.hatching(),
      drawnWith: this.drawnWith(),
    };
    rememberSketchOptions(options);
    this.drawn.emit(options);
  }
}
