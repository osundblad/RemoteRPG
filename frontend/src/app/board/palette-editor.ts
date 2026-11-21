import { booleanAttribute, Component, computed, input, output } from '@angular/core';
import { Icon } from '../ui/icon';
import { ColorPicker } from './color-picker';

/**
 * A row of editable palette colors with a button to its right that restores the defaults. Each color's picker offers
 * the default colors, so a single slot can be put back.
 */
@Component({
  selector: 'app-palette-editor',
  imports: [ColorPicker, Icon],
  template: `
    <div
      class="palette"
      role="group"
      [attr.aria-label]="name()"
      [attr.aria-describedby]="describedBy()"
    >
      @for (color of colors(); track $index) {
        <app-color-picker
          class="color"
          [label]="name() + ' color ' + ($index + 1)"
          [color]="color"
          [swatches]="defaults()"
          [alpha]="alpha()"
          (colorChange)="colorChange.emit({ index: $index, color: $event })"
        />
      }
    </div>
    <button
      type="button"
      class="reset"
      [attr.aria-label]="resetLabel()"
      [title]="resetTitle()"
      [disabled]="isDefault()"
      (click)="paletteReset.emit()"
    >
      <app-icon name="reset" />
    </button>
  `,
  styles: `
    :host {
      display: flex;
      gap: var(--space-sm);
    }

    .palette {
      flex: 1;
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: var(--space-sm);
    }

    .color {
      width: 100%;
      height: 2.2rem;
    }

    .reset {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 2.2rem;
      padding: 0 var(--space-sm);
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
  /** Lets the palette hold see-through colors, see {@link ColorPicker.alpha}. */
  readonly alpha = input(false, { transform: booleanAttribute });

  readonly colorChange = output<{ index: number; color: string }>();
  readonly paletteReset = output<void>();

  /** "Reset wall palette"; a name starting with an acronym keeps its capitals ("Reset PC/NPC palette"). */
  protected readonly resetLabel = computed(() => {
    const name = this.name();
    const acronym = /^[A-Z]{2}/.test(name);
    return 'Reset ' + (acronym ? name : name.charAt(0).toLowerCase() + name.slice(1));
  });

  protected readonly isDefault = computed(() => {
    const colors = this.colors();
    const defaults = this.defaults();
    return (
      colors.length === defaults.length &&
      colors.every((c, i) => c.toLowerCase() === defaults[i].toLowerCase())
    );
  });
}
