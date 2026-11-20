import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

/**
 * A number stepped down and up as "− value +" (a true minus sign, U+2212, not a hyphen): the buttons ask for one less
 * or one more, and the owner saves the change and gives the new value back. A button is off at its end of the range.
 * What each button does is its name, for screen readers, and its tooltip: where a stepper is used, what it steps is
 * already shown. Between the buttons goes the content given (e.g. "3/12" or a stat's abbreviation), or else the value.
 *
 * The buttons can be hidden until the pointer is over what the stepper belongs to: set
 * {@code --stepper-buttons-opacity} to 0 there, and to 1 on hover. A button with the keyboard focus always shows.
 */
@Component({
  selector: 'app-stepper',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.accent]': 'accent()' },
  template: `
    <button
      type="button"
      class="step"
      [attr.aria-label]="less()"
      [title]="less()"
      [disabled]="!canLower()"
      (click)="step(-1)"
    >
      −
    </button>
    <ng-content
      ><span class="count" [attr.aria-label]="label()">{{ value() }}</span></ng-content
    >
    <button
      type="button"
      class="step"
      [attr.aria-label]="more()"
      [title]="more()"
      [disabled]="!canRaise()"
      (click)="step(1)"
    >
      +
    </button>
  `,
  styles: `
    :host {
      display: inline-flex;
      flex: none;
      align-items: center;
      gap: var(--space-2xs);
      color: var(--muted);
      font-size: var(--text-xs);
    }
    .count {
      min-width: 1.4rem;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    :host(.accent) .count {
      color: var(--accent-text);
    }
    .step {
      width: 1.1rem;
      height: 1.1rem;
      padding: 0;
      line-height: 1;
      font-size: var(--text-sm);
      opacity: var(--stepper-buttons-opacity, 1);
    }
    .step:disabled {
      opacity: calc(var(--stepper-buttons-opacity, 1) * 0.5);
    }
    .step:focus-visible {
      opacity: 1;
    }
  `,
})
export class Stepper {
  readonly value = input.required<number>();
  /** The lowest value: − is off there. */
  readonly min = input(0);
  /** The highest value, where + is off; null for none. */
  readonly max = input<number | null>(null);
  /** What the − button does, e.g. "Less experience in Dodge": its name and its tooltip. */
  readonly less = input.required<string>();
  /** What the + button does, e.g. "More experience in Dodge". */
  readonly more = input.required<string>();
  /** The name of the value shown when no content is given, e.g. "Experience in Dodge". */
  readonly label = input<string | null>(null);
  /** Sets the value shown off in the accent colour, e.g. experience the GM holds back from the player. */
  readonly accent = input(false);
  /** The value asked for: one less or one more than {@link value}, within the range. */
  readonly valueChange = output<number>();

  protected readonly canLower = computed(() => this.value() > this.min());
  protected readonly canRaise = computed(() => {
    const max = this.max();
    return max === null || this.value() < max;
  });

  protected step(by: 1 | -1): void {
    if (by < 0 ? this.canLower() : this.canRaise()) {
      this.valueChange.emit(this.value() + by);
    }
  }
}
