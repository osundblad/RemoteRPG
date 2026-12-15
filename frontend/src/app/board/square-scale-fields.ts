import { Component, input, output } from '@angular/core';
import {
  MAX_SQUARE_SIZE,
  MAX_UNIT_LENGTH,
  SQUARE_UNITS,
  SquareScale,
} from '../core/models/distances';

let lists = 0;

/**
 * "1 square = [1.5] [m]": how long a board square is in the game. The unit is free text, with the usual ones offered
 * (ft, m, yd, mi, km); left empty, distances are counted in squares. Tells of each change as it is typed
 * ({@link edited}), and once it is done with, on Enter or leaving the field ({@link committed}).
 */
@Component({
  selector: 'app-square-scale-fields',
  template: `
    <span class="lead">1 {{ hexes() ? 'hex' : 'square' }} =</span>
    <input
      type="number"
      class="size"
      [attr.aria-label]="label() + ': length of a ' + (hexes() ? 'hex' : 'square')"
      min="0"
      [max]="maxSize"
      step="any"
      [value]="scale().size"
      [disabled]="disabled()"
      (input)="edit({ size: sizeOf($event) })"
      (change)="commit({ size: sizeOf($event) })"
    />
    <input
      type="text"
      class="unit"
      [attr.aria-label]="label() + ': unit'"
      [attr.list]="listId"
      [attr.maxlength]="maxUnit"
      [placeholder]="hexes() ? 'hexes' : 'squares'"
      [value]="scale().unit"
      [disabled]="disabled()"
      (input)="edit({ unit: unitOf($event) })"
      (change)="commit({ unit: unitOf($event) })"
    />
    <datalist [id]="listId">
      @for (unit of units; track unit) {
        <option [value]="unit"></option>
      }
    </datalist>
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      flex-wrap: wrap;
    }

    .lead {
      white-space: nowrap;
    }

    .size {
      width: 5.5rem;
    }

    .unit {
      width: 5.5rem;
    }
  `,
})
export class SquareScaleFields {
  readonly scale = input.required<SquareScale>();
  /** What the fields are for, before the words of each ("Campaign square: unit"). */
  readonly label = input('Square');
  /** Whether the map has hexes: a hex across is as long as a square. */
  readonly hexes = input(false);
  readonly disabled = input(false);
  /** The square as typed so far: a size left empty is NaN. */
  readonly edited = output<SquareScale>();
  /** The square once a field is done with: Enter, or the field left. */
  readonly committed = output<SquareScale>();

  protected readonly units = SQUARE_UNITS;
  protected readonly maxSize = MAX_SQUARE_SIZE;
  protected readonly maxUnit = MAX_UNIT_LENGTH;
  protected readonly listId = `square-units-${++lists}`;

  protected edit(change: Partial<SquareScale>): void {
    this.edited.emit({ ...this.scale(), ...change });
  }

  protected commit(change: Partial<SquareScale>): void {
    this.committed.emit({ ...this.scale(), ...change });
  }

  protected sizeOf(event: Event): number {
    const text = (event.target as HTMLInputElement).value;
    return text.trim() === '' ? NaN : Number(text);
  }

  protected unitOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
