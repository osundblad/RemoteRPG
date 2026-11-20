import { booleanAttribute, Component, input, output } from '@angular/core';
import { readNumberField } from '../../../core/number-field';
import { valueOf } from '../../../ui/dom-events';

/** The smallest size of an object, in squares. */
export const MIN_OBJECT_SIZE = 0.1;
/** The largest size of an object, in squares. */
export const MAX_OBJECT_SIZE = 50;

/**
 * The shape of an object, Rectangle or Circle, and its size in squares: width and height, or the diameter of a circle
 * (its width). Choosing a shape is reported at once. A size is reported when its field is left, to two decimals within
 * the sizes allowed and shown like that, a cleared field getting the size back; with {@link live}, as it is typed, for
 * a form that checks the size itself.
 */
@Component({
  selector: 'app-object-shape-fields',
  template: `
    <div class="shape" role="radiogroup" aria-label="Shape">
      <label class="field check">
        <input
          type="radio"
          [name]="group()"
          [checked]="!round()"
          (change)="roundChange.emit(false)"
        />
        Rectangle
      </label>
      <label class="field check" [title]="circleTitle">
        <input
          type="radio"
          [name]="group()"
          [checked]="round()"
          (change)="roundChange.emit(true)"
        />
        Circle
      </label>
    </div>
    <div class="size">
      @if (round()) {
        <label class="field"
          >Diameter (squares)
          <input
            type="number"
            [min]="minSize"
            [max]="maxSize"
            step="0.05"
            [value]="width()"
            (input)="typed('width', $event)"
            (change)="changed('width', $event)"
          />
        </label>
      } @else {
        <label class="field"
          >Width (squares)
          <input
            type="number"
            [min]="minSize"
            [max]="maxSize"
            step="0.05"
            [value]="width()"
            (input)="typed('width', $event)"
            (change)="changed('width', $event)"
          />
        </label>
        <label class="field"
          >Height (squares)
          <input
            type="number"
            [min]="minSize"
            [max]="maxSize"
            step="0.05"
            [value]="height()"
            (input)="typed('height', $event)"
            (change)="changed('height', $event)"
          />
        </label>
      }
    </div>
  `,
  styles: `
    /* The shape and the size are fields of the form around them. */
    :host {
      display: contents;
    }
    .size {
      display: flex;
      gap: var(--space-sm);
    }
    .shape {
      display: flex;
      gap: var(--space-lg);
    }
    .size .field {
      flex: 1;
      min-width: 0;
    }
    .size input {
      width: 100%;
    }
  `,
})
export class ObjectShapeFields {
  readonly round = input.required<boolean>();
  /** The width, and the diameter of a circle. */
  readonly width = input.required<number>();
  readonly height = input.required<number>();
  /** The name of the Rectangle and Circle radio buttons, unique on the page. */
  readonly group = input.required<string>();
  /** Reports each size as it is typed, as it is, instead of when its field is left. */
  readonly live = input(false, { transform: booleanAttribute });
  readonly roundChange = output<boolean>();
  readonly widthChange = output<number>();
  readonly heightChange = output<number>();

  protected readonly minSize = MIN_OBJECT_SIZE;
  protected readonly maxSize = MAX_OBJECT_SIZE;
  protected readonly circleTitle = 'A disc as wide as the diameter; the image is cut to a circle';

  /** A size as typed, when sizes are {@link live}. */
  protected typed(side: 'width' | 'height', event: Event): void {
    if (this.live()) {
      this.emit(side, Number(valueOf(event)));
    }
  }

  /** A size in squares, to two decimals, from the smallest to the largest allowed; unless sizes are {@link live}. */
  protected changed(side: 'width' | 'height', event: Event): void {
    if (this.live()) {
      return;
    }
    const size = readNumberField(event.target as HTMLInputElement, {
      current: side === 'width' ? this.width() : this.height(),
      min: MIN_OBJECT_SIZE,
      max: MAX_OBJECT_SIZE,
      decimals: 2,
    });
    if (size !== null) {
      this.emit(side, size);
    }
  }

  private emit(side: 'width' | 'height', size: number): void {
    (side === 'width' ? this.widthChange : this.heightChange).emit(size);
  }
}
