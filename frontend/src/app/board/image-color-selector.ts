import { booleanAttribute, Component, computed, inject, input, output } from '@angular/core';
import { ImageInfo, ImageType, ImageUrlBuilder } from '../core/models';
import { ALPHA_PALETTES, PaletteId, SettingsService } from '../core/settings.service';
import { ColorPicker } from './color-picker';
import { ImageSelector } from './image-selector';

/**
 * The optional image and the color of something drawn on the board (a token, an object, the map background), laid
 * out the same everywhere: the image picker above the color picker. The color shows wherever the image does not.
 */
@Component({
  selector: 'app-image-color-selector',
  imports: [ColorPicker, ImageSelector],
  template: `
    @if (showImage()) {
      <app-image-selector
        [imageType]="imageType()"
        [title]="imageTitle()"
        [titleOnlyWithImage]="titleOnlyWithImage()"
        [loadImages]="loadImages()"
        [imageUrl]="imageUrl()"
        [currentImageId]="currentImageId()"
        [resetKey]="resetKey()"
        [clearable]="clearable()"
        (fileChosen)="fileChosen.emit($event)"
        (imageChosen)="imageChosen.emit($event)"
        (cleared)="cleared.emit()"
      />
    }
    <label class="field"
      >{{ colorLabel() }}
      <app-color-picker
        [name]="colorName()"
        [title]="colorTitle()"
        [color]="color()"
        [swatches]="swatches()"
        [alpha]="alpha()"
        [showValue]="showColorValue()"
        (colorChange)="colorChange.emit($event)"
      />
    </label>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
  `,
})
export class ImageColorSelector {
  /** Which kind of image the picker looks through. */
  readonly imageType = input.required<ImageType>();
  /** The heading above the image picker; the chosen image name is appended after a colon. */
  readonly imageTitle = input<string | null>('Image');
  /** Show the image heading only once an image is chosen. */
  readonly titleOnlyWithImage = input(false, { transform: booleanAttribute });
  /** Hides the image picker, leaving only the color (e.g. for a player, who cannot pick pictures). */
  readonly showImage = input(true);
  readonly loadImages = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  /** The id of the image in use, if any. */
  readonly currentImageId = input<string | null>(null);
  /** A picked image name is forgotten when this changes (a new selection, a reset form). */
  readonly resetKey = input<string | number | null>(null);
  /** Shows the trashcan for removing the image in use. */
  readonly clearable = input(false);

  /** The current color, as #rrggbb, or #rrggbbaa when see-through. */
  readonly color = input.required<string>();
  readonly colorLabel = input('Color');
  /** Writes the color's value on its swatch, for a color hard to see on the panel (the board's dark background). */
  readonly showColorValue = input(false, { transform: booleanAttribute });
  readonly colorTitle = input('');
  /** The color swatch's name attribute. */
  readonly colorName = input<string | null>(null);

  readonly fileChosen = output<File>();
  readonly imageChosen = output<ImageInfo>();
  readonly cleared = output<void>();
  /** The chosen color, as #rrggbb or #rrggbbaa, once it is picked. */
  readonly colorChange = output<string>();

  private readonly settings = inject(SettingsService);
  /** The palette set up on the settings page for this kind of thing. */
  protected readonly swatches = computed(() =>
    this.settings.palette(PALETTE_FOR[this.imageType()])(),
  );
  /** Tokens and objects may be see-through; the map background is always solid. */
  protected readonly alpha = computed(() => ALPHA_PALETTES.has(PALETTE_FOR[this.imageType()]));
}

const PALETTE_FOR: Record<ImageType, PaletteId> = {
  BACKGROUND: 'background',
  TOKEN: 'token',
  OBJECT: 'object',
  FLOOR: 'object', // a floor has no color of its own
};
