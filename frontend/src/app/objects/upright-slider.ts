import { Component, input, output } from '@angular/core';
import { valueOf } from '../ui/dom-events';

/**
 * An upright slider beside the object generator's preview: the least at the bottom, the most at the top, each end
 * named and picked out while the slider is at it. It moves in steps, or freely with the step "any".
 */
@Component({
  selector: 'app-upright-slider',
  template: `
    <div class="slider" [class.off]="disabled()" [title]="hint()">
      <span class="end" [class.active]="!disabled() && value() >= max()">{{ top() }}</span>
      <input
        type="range"
        [name]="name()"
        [attr.aria-label]="label()"
        [min]="min()"
        [max]="max()"
        [step]="step()"
        [value]="value()"
        [disabled]="disabled()"
        [attr.aria-valuetext]="valueText() || null"
        (input)="chosen($event)"
        (change)="chosen($event)"
      />
      <span class="end" [class.active]="!disabled() && value() <= min()">{{ bottom() }}</span>
      @if (note()) {
        <span class="note">{{ note() }}</span>
      }
    </div>
  `,
  styles: `
    .slider {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.35rem;
      height: 100%;
      min-height: 10rem;
      font-size: var(--text-sm);
      color: var(--muted);
    }
    .slider.off {
      opacity: 0.45;
    }
    input {
      flex: 1;
      writing-mode: vertical-lr;
      direction: rtl;
      width: 1.5rem;
      margin: 0;
      cursor: pointer;
    }
    input:disabled {
      cursor: default;
    }
    .end {
      white-space: nowrap;
    }
    .end.active,
    .note {
      color: var(--text);
      font-weight: 600;
    }
  `,
})
export class UprightSlider {
  /** The input's name, which the page's tests and forms find it by. */
  readonly name = input.required<string>();
  /** What it sets, for screen readers. */
  readonly label = input.required<string>();
  readonly min = input(0);
  readonly max = input(1);
  /** How far one step moves it; "any" slides freely. */
  readonly step = input<number | 'any'>('any');
  /** The value shown. */
  readonly value = input(0);
  /** The names of the top end (the most) and the bottom end (the least). */
  readonly top = input('');
  readonly bottom = input('');
  /** The value in words, for screen readers; left out, they read the number. */
  readonly valueText = input('');
  /** Shown under the slider, such as the name of a step between the ends. */
  readonly note = input('');
  /** The tooltip. */
  readonly hint = input('');
  readonly disabled = input(false);
  /** A value chosen with the slider, within its ends; never the one already shown. */
  readonly valueChange = output<number>();

  protected chosen(event: Event): void {
    const value = Number(valueOf(event));
    if (
      Number.isFinite(value) &&
      value >= this.min() &&
      value <= this.max() &&
      value !== this.value()
    ) {
      this.valueChange.emit(value);
    }
  }
}
