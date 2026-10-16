import { Component, computed, effect, input, model, output, signal } from '@angular/core';

/**
 * A color picker with two rows of swatches: the preset colors (configured in the settings dialog) and the five most
 * recently used other colors.
 */
@Component({
  selector: 'app-color-palette',
  template: `
    <input
      class="color"
      type="color"
      [attr.aria-label]="label()"
      [value]="color()"
      (input)="chooseColor(valueOf($event))"
      (change)="recordColor(valueOf($event))"
    />
    <div class="palette">
      @for (c of presetColors(); track $index) {
        <button
          type="button"
          class="swatch"
          [class.active]="color() === c"
          [style.background]="c"
          [attr.aria-label]="'Use color ' + c"
          [title]="c"
          (click)="useColor(c)"
        ></button>
      }
      @for (slot of recentSlots(); track $index) {
        @if (slot) {
          <button
            type="button"
            class="swatch"
            [class.active]="color() === slot"
            [style.background]="slot"
            [attr.aria-label]="'Use color ' + slot"
            [title]="slot"
            (click)="useColor(slot)"
          ></button>
        } @else {
          <span class="swatch empty" aria-hidden="true"></span>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .color {
      width: 100%;
      height: 2rem;
      padding: 0;
    }

    .palette {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 0.3rem;
    }

    .swatch {
      width: 100%;
      aspect-ratio: 1;
      padding: 0;
      border: 1px solid var(--border, #888);
      border-radius: 4px;
      cursor: pointer;
    }

    .swatch.active {
      outline: 2px solid var(--accent, #4a90d9);
      outline-offset: 1px;
    }

    .swatch.empty {
      background: transparent;
      border-style: dashed;
      cursor: default;
    }
  `,
})
export class ColorPalette {
  readonly color = model.required<string>();
  /** First row of the palette. */
  readonly presetColors = input.required<readonly string[]>();
  /** Accessible name of the color selector. */
  readonly label = input('Color');
  /** The user picked a color, from a swatch or the selector. */
  readonly picked = output<string>();

  private readonly recentColors = signal<string[]>([]);
  /** The last five used colors, padded with empty slots to fill the second row. */
  protected readonly recentSlots = computed<(string | null)[]>(() => {
    const recent = this.recentColors();
    return Array.from({ length: 5 }, (_, i) => recent[i] ?? null);
  });

  constructor() {
    // The selector may start on a color that is not a preset (the drawing color is random per player): seed it as
    // the first "recently used" swatch so it can be reused at once. Seeded once, from the first color provided.
    let seeded = false;
    effect(() => {
      const color = this.color();
      if (!seeded) {
        seeded = true;
        this.recordColor(color);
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
    const normalized = color.toLowerCase();
    // The preset swatches already have permanent slots, so they never take a spot in the recent row.
    if (this.presetColors().some((preset) => preset.toLowerCase() === normalized)) {
      return;
    }
    this.recentColors.update((recent) =>
      [normalized, ...recent.filter((c) => c !== normalized)].slice(0, 5),
    );
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
