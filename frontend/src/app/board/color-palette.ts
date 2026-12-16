import {
  booleanAttribute,
  Component,
  computed,
  effect,
  input,
  model,
  output,
  untracked,
} from '@angular/core';
import { solidColor } from './color-box';
import { ColorPicker } from './color-picker';
import { gridStep } from './grid-step';

const PALETTE_COLUMNS = 5;

/**
 * A color picker with two rows of swatches: the preset colors (configured on the settings page) and the five most
 * recently used other colors, those used so far only (no empty places for the rest), in a row of their own.
 */
@Component({
  selector: 'app-color-palette',
  imports: [ColorPicker],
  template: `
    <app-color-picker
      class="color"
      [label]="label()"
      [color]="color()"
      [swatches]="presetColors()"
      [alpha]="alpha()"
      (colorInput)="chooseColor($event)"
      (colorChange)="recordColor($event)"
    />
    <div class="palette">
      @for (slot of swatches(); track $index; let i = $index) {
        <!-- A recent color not yet used is no swatch at all, rather than an empty box. -->
        @if (slot) {
          @let recent = i >= presetColors().length;
          <button
            type="button"
            class="swatch color-box"
            [class.active]="color() === slot"
            [class.recent]="recent"
            [class.first-recent]="i === presetColors().length"
            [style.--color]="slot"
            [style.--color-solid]="solidColor(slot)"
            [attr.aria-label]="'Use color ' + slot"
            [title]="recent ? 'Recently used: ' + slot : slot"
            (click)="useColor(slot)"
          ></button>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }

    .color {
      width: 100%;
      height: 2rem;
    }

    .palette {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: var(--space-xs);
    }

    .swatch {
      width: 100%;
      height: calc(18px + 2 * var(--space-sm) + 2px);
      padding: 0;
      border: 1px solid var(--muted);
      border-radius: var(--radius-sm);
      cursor: pointer;
    }

    .swatch.active {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }

    /* The recent colors start a row of their own, a little apart from the presets above them. */
    .swatch.first-recent {
      grid-column-start: 1;
    }
    .swatch.recent {
      margin-top: var(--space-xs);
    }
  `,
})
export class ColorPalette {
  readonly color = model.required<string>();
  /** First row of the palette. */
  readonly presetColors = input.required<readonly string[]>();
  /** Accessible name of the color selector. */
  readonly label = input('Color');
  /** Lets the user pick see-through colors, see {@link ColorPicker.alpha}. */
  readonly alpha = input(false, { transform: booleanAttribute });
  /** The user picked a color, from a swatch or the selector. */
  readonly picked = output<string>();

  protected readonly solidColor = solidColor;

  /**
   * The last used colors that are not presets, newest first. Kept by the parent when it binds it, so they outlive
   * the palette being hidden.
   */
  readonly recent = model<readonly string[]>([]);
  protected readonly swatches = computed(() => paletteSlots(this.presetColors(), this.recent()));

  constructor() {
    // The selector may start on a color that is not a preset (the drawing color is random per player): seed it as
    // a "recently used" swatch so it can be reused at once. Seeded once, from the first color provided.
    let seeded = false;
    effect(() => {
      const color = this.color();
      if (!seeded) {
        seeded = true;
        this.recent.set(seedRecent(untracked(this.recent), untracked(this.presetColors), color));
      }
    });
  }

  /** Pick a color from the palette: set the selector and remember it. */
  protected useColor(color: string): void {
    this.color.set(color);
    this.recordColor(color);
    this.picked.emit(color);
  }

  protected chooseColor(color: string): void {
    this.color.set(color);
    this.picked.emit(color);
  }

  /** Remember a color as recently used, most recent first, de-duplicated, max five. */
  protected recordColor(color: string): void {
    this.recent.set(recordRecent(this.recent(), this.presetColors(), color));
  }
}

const RECENT_COUNT = 5;

/** The presets, then the recent colors padded with empty slots (null) to fill the second row. */
export function paletteSlots(
  presets: readonly string[],
  recent: readonly string[],
): (string | null)[] {
  return [...presets, ...Array.from({ length: RECENT_COUNT }, (_, i) => recent[i] ?? null)];
}

/**
 * The recent colors with {@code color} put first. The presets already have permanent slots, so they never take a
 * spot in the recent row.
 */
export function recordRecent(
  recent: readonly string[],
  presets: readonly string[],
  color: string,
): readonly string[] {
  const normalized = color.toLowerCase();
  if (presets.some((preset) => preset.toLowerCase() === normalized)) {
    return recent;
  }
  return [normalized, ...recent.filter((c) => c !== normalized)].slice(0, RECENT_COUNT);
}

/** The recent colors with {@code color} added at the front unless it is already among them. */
export function seedRecent(
  recent: readonly string[],
  presets: readonly string[],
  color: string,
): readonly string[] {
  return recent.includes(color.toLowerCase()) ? recent : recordRecent(recent, presets, color);
}

/**
 * The swatch next to {@code color} the way an arrow key points in the five-column palette, skipping empty slots, or
 * null when there is none. A color not in the palette starts from the first swatch.
 */
export function paletteStep(
  presets: readonly string[],
  recent: readonly string[],
  color: string,
  dx: -1 | 0 | 1,
  dy: -1 | 0 | 1,
): string | null {
  const slots = paletteSlots(presets, recent);
  const current = color.toLowerCase();
  const from = slots.findIndex((slot) => slot?.toLowerCase() === current);
  if (from < 0) {
    return slots.find((slot) => slot !== null) ?? null;
  }
  const next = gridStep(
    slots.map((slot) => slot !== null),
    from,
    dx,
    dy,
    PALETTE_COLUMNS,
  );
  return next === null ? null : slots[next];
}
