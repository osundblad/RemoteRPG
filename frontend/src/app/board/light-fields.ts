import { Component, input, output, signal } from '@angular/core';
import { DAY, durationText, HOUR, MINUTE, parseDuration } from '../core/game-time';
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

/** The shortest and the longest a light may burn, in seconds, as the server takes it. */
const MIN_BURN = MINUTE;
const MAX_BURN = 30 * DAY;

/** How long a token's light burns from new: the choices, in seconds ("" for ever, "other" for one typed). */
export const BURN_CHOICES: readonly { value: string; label: string }[] = [
  { value: '', label: 'Forever' },
  { value: String(HOUR), label: '1 hour' },
  { value: String(6 * HOUR), label: '6 hours' },
  { value: 'other', label: 'Other…' },
];

/** The choice of {@link BURN_CHOICES} a light's length is. */
export function burnChoice(light: Light): string {
  const burnsFor = light.burnsFor ?? null;
  if (burnsFor === null) {
    return '';
  }
  return BURN_CHOICES.some((c) => c.value === String(burnsFor)) ? String(burnsFor) : 'other';
}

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

/**
 * Whether something gives light, and how far, in what color, how brightly, and whether walls stop it; with
 * {@code burns} (the GM's token, while the in-game time is kept), also how long it burns before it goes out.
 */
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
      @if (burns()) {
        <label
          class="field"
          title="How long it burns from new, in in-game time; it goes out by itself when that is over"
          >Burns for
          <select name="burnsFor" (change)="onBurnChoice(l, $event)">
            @for (c of burnChoices; track c.value) {
              <option [value]="c.value" [selected]="shownChoice(l) === c.value">
                {{ c.label }}
              </option>
            }
          </select>
        </label>
        @if (shownChoice(l) === 'other') {
          <label class="field"
            >How long
            <input
              name="burnsForOther"
              placeholder="90m, 2h 30m"
              [value]="l.burnsFor ? durationText(l.burnsFor) : ''"
              (change)="onBurnsFor(l, $event)"
            />
          </label>
        }
      }
      <label class="field">
        <span
          >Reaches ({{ hexes() ? 'hexes' : 'squares' }})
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
  /** Whether the map has hexes, which the reach is counted in. */
  readonly hexes = input(false);
  protected readonly lengthText = lengthText;
  readonly title = input('');
  /** Offer how long it burns: the GM's token, while the in-game time is kept. */
  readonly burns = input(false);
  /** The light as changed; null when it gives none. */
  readonly lightChange = output<Light | null>();

  protected readonly newLight = NEW_LIGHT;
  protected readonly colors = LIGHT_COLORS;
  protected readonly minRange = MIN_RANGE;
  protected readonly maxRange = MAX_VISION_RADIUS;
  protected readonly checkedOf = checkedOf;
  protected readonly burnChoices = BURN_CHOICES;
  protected readonly durationText = durationText;
  /** Other… picked, while no length of its own is typed yet. */
  private readonly otherPicked = signal(false);

  protected shownChoice(light: Light): string {
    return this.otherPicked() ? 'other' : burnChoice(light);
  }

  protected onBurnChoice(light: Light, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.otherPicked.set(value === 'other');
    if (value !== 'other') {
      this.change(light, { burnsFor: value === '' ? null : Number(value) });
    }
  }

  /** A length typed (90m, 2h 30m), between a minute and 30 days; anything else puts the field back. */
  protected onBurnsFor(light: Light, event: Event): void {
    const field = event.target as HTMLInputElement;
    const seconds = parseDuration(field.value);
    if (seconds === null || seconds < MIN_BURN || seconds > MAX_BURN) {
      field.value = light.burnsFor ? durationText(light.burnsFor) : '';
      return;
    }
    this.otherPicked.set(false);
    this.change(light, { burnsFor: seconds });
  }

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
