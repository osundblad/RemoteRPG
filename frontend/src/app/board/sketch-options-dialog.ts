import { Component, output, signal } from '@angular/core';
import { checkedOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';
import type { LineCap } from './pixi/pencil';
import { rememberedSketchOptions, rememberSketchOptions, SketchOptions } from './sketch-options';

/**
 * Asks what a hand-drawn picture of the map shows before it is drawn: the grid only inside the rooms or everywhere, the
 * rock outside the walls hatched or not, and how the walls' ends are drawn. It starts with what this browser chose
 * last, and keeps what is drawn with for the next picture.
 */
@Component({
  selector: 'app-sketch-options-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal heading="Hand-drawn picture of the map" (cancelled)="cancelled.emit()">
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
      <fieldset class="caps">
        <legend>Wall ends</legend>
        @for (choice of caps; track choice.value) {
          <label class="field check">
            <input
              type="radio"
              name="wallCaps"
              [value]="choice.value"
              [checked]="wallCaps() === choice.value"
              (change)="wallCaps.set(choice.value)"
            />
            {{ choice.label }}
          </label>
        }
      </fieldset>
      <app-modal-actions>
        <button type="button" (click)="cancelled.emit()">Cancel</button>
        <button type="button" class="primary" (click)="draw()">Draw</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .hint {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .caps {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: 0;
      border: none;
      padding: 0;
    }
    .caps legend {
      padding: 0;
      margin-bottom: var(--space-xs);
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
  protected readonly wallCaps = signal<LineCap>(this.start.wallCaps);
  protected readonly caps: readonly { value: LineCap; label: string }[] = [
    { value: 'butt', label: 'Flat, right at the end (butt)' },
    { value: 'round', label: 'Round' },
    { value: 'square', label: 'Flat, half the wall’s width past the end (square)' },
  ];

  protected on(event: Event): boolean {
    return checkedOf(event);
  }

  protected draw(): void {
    const options: SketchOptions = {
      gridInRooms: this.gridInRooms(),
      hatching: this.hatching(),
      wallCaps: this.wallCaps(),
    };
    rememberSketchOptions(options);
    this.drawn.emit(options);
  }
}
