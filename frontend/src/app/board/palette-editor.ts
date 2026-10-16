import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../ui/icon';

/** A row of editable palette colors with a button to its right that restores the defaults. */
@Component({
  selector: 'app-palette-editor',
  imports: [Icon],
  template: `
    <div
      class="palette"
      role="group"
      [attr.aria-label]="name()"
      [attr.aria-describedby]="describedBy()"
    >
      @for (color of colors(); track $index) {
        <input
          type="color"
          class="color"
          [attr.aria-label]="name() + ' color ' + ($index + 1)"
          [value]="color"
          (input)="colorChange.emit({ index: $index, color: valueOf($event) })"
        />
      }
    </div>
    <button
      type="button"
      class="reset"
      [attr.aria-label]="'Reset ' + name().toLowerCase()"
      [title]="resetTitle()"
      [disabled]="isDefault()"
      (click)="reset.emit()"
    >
      <app-icon name="reset" />
    </button>
  `,
  styles: `
    :host {
      display: flex;
      gap: 0.4rem;
    }

    .palette {
      flex: 1;
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 0.4rem;
    }

    .color {
      width: 100%;
      height: 2.2rem;
      padding: 0;
    }

    .reset {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 2.2rem;
      padding: 0 0.6rem;
    }
  `,
})
export class PaletteEditor {
  /** Names the palette for screen readers, e.g. "Wall palette"; the color inputs and reset button are named after it. */
  readonly name = input.required<string>();
  readonly colors = input.required<readonly string[]>();
  /** What reset restores; the reset button is greyed out while the colors already match. */
  readonly defaults = input.required<readonly string[]>();
  readonly resetTitle = input('Back to the default colors');
  /** Id of an element describing the palette, such as an info tooltip. */
  readonly describedBy = input<string | null>(null);

  readonly colorChange = output<{ index: number; color: string }>();
  readonly reset = output<void>();

  protected readonly isDefault = computed(() => {
    const colors = this.colors();
    const defaults = this.defaults();
    return colors.length === defaults.length && colors.every((c, i) => c.toLowerCase() === defaults[i]);
  });

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
