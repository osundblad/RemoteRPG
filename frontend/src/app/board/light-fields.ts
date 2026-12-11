import { Component, input, output } from '@angular/core';
import { DEFAULT_SQUARE, Light, MAX_VISION_RADIUS, SquareScale } from '../core/models';
import { lengthText } from './distances';
import { readNumberField } from '../core/number-field';
import { checkedOf } from '../ui/dom-events';
import { ColorPicker } from './color-picker';

/** How far the weakest light reaches, in squares. */
const MIN_RANGE = 0.5;

/** A torch: what a light starts as. */
export const NEW_LIGHT: Light = {
  range: 4,
  color: '#ffcc88',
  intensity: 1,
  shadows: true,
  lit: true,
};

/** Fire, lamplight, daylight, moonlight and magic. */
export const LIGHT_COLORS: readonly string[] = [
  '#ff994d',
  '#ffcc88',
  '#ffe8c4',
  '#ffffff',
  '#b9ccff',
  '#59f2d9',
  '#7bf25a',
  '#c77bff',
  '#ff4d4d',
];

/** Whether something gives light, and how far, in what color, how brightly, and whether walls stop it. */
@Component({
  selector: 'app-light-fields',
  imports: [ColorPicker],
  template: `
    <label class="field check" [title]="title()">
      <input
        type="checkbox"
        name="light"
        [checked]="!!light()"
        (change)="lightChange.emit(checkedOf($event) ? newLight : null)"
      />
      {{ label() }}
    </label>
    @if (light(); as l) {
      <label class="field check">
        <input
          type="checkbox"
          name="lit"
          [checked]="l.lit"
          (change)="change(l, { lit: checkedOf($event) })"
        />
        Lit
      </label>
      <label class="field">
        <span
          >Reaches (squares)
          @if (lengthText(l.range, square()); as length) {
            <span class="length">· {{ length }}</span>
          }
        </span>
        <input
          type="number"
          name="range"
          [min]="minRange"
          [max]="maxRange"
          step="0.5"
          [value]="l.range"
          (change)="onRange(l, $event)"
        />
      </label>
      <label class="field"
        >Brightness (%)
        <input
          type="number"
          name="intensity"
          min="10"
          max="100"
          step="10"
          [value]="percent(l)"
          (change)="onIntensity(l, $event)"
        />
      </label>
      <label class="field"
        >Light color
        <app-color-picker
          name="lightColor"
          [color]="l.color"
          [swatches]="colors"
          (colorChange)="change(l, { color: $event })"
        />
      </label>
      <label
        class="field check"
        title="Walls, closed doors and what else blocks the view throw shadows"
      >
        <input
          type="checkbox"
          name="shadows"
          [checked]="l.shadows"
          (change)="change(l, { shadows: checkedOf($event) })"
        />
        Stopped by walls
      </label>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class LightFields {
  readonly light = input.required<Light | null>();
  readonly label = input.required<string>();
  /** How long a square of the map is, for the length beside the reach. */
  readonly square = input<SquareScale>(DEFAULT_SQUARE);
  protected readonly lengthText = lengthText;
  readonly title = input('');
  /** The light as changed; null when it gives none. */
  readonly lightChange = output<Light | null>();

  protected readonly newLight = NEW_LIGHT;
  protected readonly colors = LIGHT_COLORS;
  protected readonly minRange = MIN_RANGE;
  protected readonly maxRange = MAX_VISION_RADIUS;
  protected readonly checkedOf = checkedOf;

  protected percent(light: Light): number {
    return Math.round(light.intensity * 100);
  }

  protected change(light: Light, change: Partial<Light>): void {
    this.lightChange.emit({ ...light, ...change });
  }

  protected onRange(light: Light, event: Event): void {
    const range = readNumberField(event.target as HTMLInputElement, {
      current: light.range,
      min: MIN_RANGE,
      max: MAX_VISION_RADIUS,
      decimals: 1,
    });
    if (range !== null) {
      this.change(light, { range });
    }
  }

  protected onIntensity(light: Light, event: Event): void {
    const percent = readNumberField(event.target as HTMLInputElement, {
      current: this.percent(light),
      min: 10,
      max: 100,
      decimals: 0,
    });
    if (percent !== null) {
      this.change(light, { intensity: percent / 100 });
    }
  }
}
