import {
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { BoardGrowth, ImageInfo, ImageUrlBuilder, MapInfo } from '../../core/models';
import { SettingsService } from '../../core/settings.service';
import {
  Anchor,
  Bounds,
  growthForAnchor,
  changesSize,
  growthToFit,
  SQUARE_PX,
} from '../board-growth';
import { BackgroundDialog } from '../background-dialog';
import { ColorPicker } from '../color-picker';
import { ImageColorSelector } from '../image-color-selector';
import { Icon } from '../../ui/icon';

export { SQUARE_PX } from '../board-growth';
export const MAX_SQUARES = 200;
/** Image scale slider range in percent; the server accepts the same range. */
export const MIN_SCALE_PERCENT = 10;
export const MAX_SCALE_PERCENT = 400;
/** The picture can be moved this far (in pixels) in each direction; the server accepts the same. */
export const MAX_IMAGE_OFFSET = 20000;
/** Grid opacity slider range in percent; the server accepts the same range. */
export const MIN_OPACITY_PERCENT = 5;

/** The background picture and the size (in squares) of the map being shown. */
@Component({
  selector: 'app-map-panel',
  imports: [BackgroundDialog, ColorPicker, Icon, ImageColorSelector],
  template: `
    <fieldset>
      <legend>Background</legend>
      <app-image-color-selector
        imageType="BACKGROUND"
        titleOnlyWithImage
        colorLabel="Background color"
        showColorValue
        colorName="backgroundColor"
        colorTitle="The color of the board wherever the image does not cover it"
        [loadImages]="loadBackgrounds()"
        [imageUrl]="imageUrl()"
        [currentImageId]="map()?.mapImageId ?? null"
        [resetKey]="map()?.id ?? null"
        [clearable]="!!map()?.mapImageId"
        [color]="map()?.backgroundColor ?? '#2b2d36'"
        (fileChosen)="mapChosen.emit($event)"
        (imageChosen)="backgroundChosen.emit($event.id)"
        (cleared)="backgroundCleared.emit()"
        (colorChange)="backgroundColorChange.emit($event)"
      />
      <button
        type="button"
        title="Make a seamless background of grass, stone, water and more, the size of the board"
        [disabled]="!map()"
        (click)="generating.set(true)"
      >
        Generate background...
      </button>
      @if (generating()) {
        <app-background-dialog
          [initialWidth]="currentColumns()"
          [initialHeight]="currentRows()"
          [replaces]="!!map()?.mapImageId"
          (generated)="generating.set(false); mapChosen.emit($event)"
          (cancelled)="generating.set(false)"
        />
      }
      <!-- Lining the picture up with the grid: only there once the map has a picture. -->
      @if (map()?.mapImageId) {
        <div class="field">
          <div class="field-head">
            <label for="map-image-scale">Image scale: {{ scalePercent() }}%</label>
            <button
              type="button"
              class="icon-button"
              aria-label="Reset image scale"
              title="Back to the image's natural size (100%)"
              [disabled]="!map()?.mapImageId || scalePercent() === 100"
              (click)="resetScale()"
            >
              <app-icon name="reset" [size]="14" />
            </button>
          </div>
          <input
            id="map-image-scale"
            type="range"
            [min]="minScale"
            [max]="maxScale"
            step="1"
            [value]="scalePercent()"
            [disabled]="!map()?.mapImageId"
            (pointerdown)="dragging = true"
            (pointerup)="dragging = false"
            (input)="onScale($event)"
            (change)="dragging = false; onScale($event)"
          />
        </div>
        <div class="size">
          <label class="field"
            >Exact scale (%)
            <input
              type="number"
              [min]="minScale"
              [max]="maxScale"
              step="0.01"
              aria-label="Exact image scale"
              [value]="scalePercent()"
              [disabled]="!map()?.mapImageId"
              (focus)="typingScale = true"
              (blur)="typingScale = false; showScale($event)"
              (input)="onExactScale($event)"
            />
          </label>
          <label class="field"
            >Squares
            <input
              type="number"
              min="0.5"
              [max]="max"
              step="0.5"
              aria-label="Image width in squares"
              title="How many squares wide the image is; changing it scales the image to match the grid"
              [value]="squaresShown()"
              [disabled]="!map()?.mapImageId"
              (focus)="startSquares()"
              (blur)="endSquares($event)"
              (input)="onSquares($event)"
            />
          </label>
        </div>
        @if (calibrateMessage()) {
          <p class="hint error">{{ calibrateMessage() }}</p>
        }
        <div class="field offset-group" role="group" aria-labelledby="map-image-offset">
          <span id="map-image-offset">Offset (px)</span>
          <div class="offset">
            <label
              >X
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                step="1"
                aria-label="Image X offset"
                [value]="offsetX()"
                [disabled]="!map()?.mapImageId"
                (focus)="typing = true"
                (blur)="typing = false"
                (input)="onOffset('x', $event)"
              />
            </label>
            <label
              >Y
              <input
                type="number"
                [min]="-maxOffset"
                [max]="maxOffset"
                step="1"
                aria-label="Image Y offset"
                [value]="offsetY()"
                [disabled]="!map()?.mapImageId"
                (focus)="typing = true"
                (blur)="typing = false"
                (input)="onOffset('y', $event)"
              />
            </label>
            <button
              type="button"
              class="icon-button"
              aria-label="Reset image position"
              title="Back to the board's original top-left corner (0, 0)"
              [disabled]="!map()?.mapImageId || (offsetX() === 0 && offsetY() === 0)"
              (click)="resetOffset()"
            >
              <app-icon name="reset" [size]="14" />
            </button>
          </div>
        </div>
      }
    </fieldset>
    <fieldset>
      <legend>Size</legend>
      <div class="size">
        <label class="field"
          >Width
          <input
            type="number"
            aria-label="Board width in squares"
            [min]="currentColumns()"
            [max]="max"
            step="1"
            [value]="columns()"
            (input)="columns.set(numberOf($event))"
          />
        </label>
        <label class="field"
          >Height
          <input
            type="number"
            aria-label="Board height in squares"
            [min]="currentRows()"
            [max]="max"
            step="1"
            [value]="rows()"
            (input)="rows.set(numberOf($event))"
          />
        </label>
      </div>
      <div class="grow">
        <div class="anchor-box">
          <span class="anchor-label" aria-hidden="true">Keep in place</span>
          <div class="anchor" role="group" aria-label="Part of the board that stays in place">
            @for (cell of anchorCells; track cell.label) {
              <button
                type="button"
                class="cell"
                [class.selected]="isAnchor(cell)"
                [attr.aria-label]="'Keep ' + cell.label + ' in place'"
                [attr.aria-pressed]="isAnchor(cell)"
                [title]="'Grow away from the ' + cell.label"
                (click)="anchor.set(cell)"
              ></button>
            }
          </div>
        </div>
        <div class="grow-actions">
          <button type="button" [disabled]="!canApply()" (click)="apply()">Set board size</button>
          <button type="button" [disabled]="!map()" (click)="fit()">Fit to content</button>
        </div>
      </div>
      @if (shrinking() || fitMessage()) {
        <p class="hint" [class.error]="shrinking()">
          @if (shrinking()) {
            Set board size can only grow the board; Fit to content also shrinks it.
          } @else {
            {{ fitMessage() }}
          }
        </p>
      }
    </fieldset>
    <fieldset class="grid" [class.off]="!gridOn()">
      <legend>Grid</legend>
      <label class="field check">
        <input
          type="checkbox"
          [checked]="map()?.showGrid ?? true"
          (change)="gridChange.emit(checked($event))"
        />
        Overlay grid
      </label>
      <label class="field"
        >Grid opacity: {{ opacityPercent() }}%
        <input
          type="range"
          [min]="minOpacity"
          max="100"
          step="1"
          [value]="opacityPercent()"
          [disabled]="!gridOn()"
          (pointerdown)="draggingOpacity = true"
          (pointerup)="draggingOpacity = false"
          (input)="onOpacity($event)"
          (change)="draggingOpacity = false; onOpacity($event)"
        />
      </label>
      <label class="field"
        >Grid color
        <app-color-picker
          name="gridColor"
          [color]="map()?.gridColor ?? '#ffffff'"
          [swatches]="settings.gridPaletteColors()"
          [disabled]="!gridOn()"
          (colorChange)="gridColorChange.emit($event)"
        />
      </label>
    </fieldset>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .size {
      display: flex;
      gap: var(--space-sm);
    }
    .size .field {
      flex: 1;
    }
    .grow {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
    }
    /* The grid of squares is not self-explanatory: a caption over it says what picking one does. */
    .anchor-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      flex: none;
    }
    .anchor-label {
      font-size: var(--text-xs);
      color: var(--muted);
      white-space: nowrap;
    }
    .anchor {
      display: grid;
      grid-template-columns: repeat(3, 1.3rem);
      grid-template-rows: repeat(3, 1.3rem);
      gap: 2px;
      flex: none;
    }
    .anchor .cell {
      padding: 0;
      min-width: 0;
      border: 1px solid #666;
      border-radius: var(--radius-sm);
      background: transparent;
    }
    .anchor .cell.selected {
      background: #8ab4f8;
      border-color: #8ab4f8;
    }
    .offset-group {
      margin-top: 0.6rem;
    }
    .offset {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .offset label {
      flex: 1;
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
    }
    .offset input {
      flex: 1;
      min-width: 0;
      width: 100%;
    }
    .field-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    .icon-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      padding: var(--space-2xs) var(--space-xs);
    }
    .grow-actions {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      flex: 1;
    }
    fieldset {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      min-width: 0;
      margin: 0.2rem 0 0;
      padding: var(--space-sm) var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
    }
    fieldset.grid.off label:not(.check) {
      opacity: 0.45;
    }
    .size input {
      width: 100%;
      box-sizing: border-box;
    }
    .hint.error {
      color: var(--error);
    }
  `,
})
export class MapPanel {
  protected readonly settings = inject(SettingsService);
  /** The map being shown. */
  readonly map = input<MapInfo | null>(null);
  /** Loads the campaign's background images on demand, for the search. */
  readonly loadBackgrounds = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the search thumbnails. */
  readonly imageUrl = input<ImageUrlBuilder>(() => '');
  readonly mapChosen = output<File>();
  /** An existing background image chosen from the search, to reuse as this map's background. */
  readonly backgroundChosen = output<string>();
  /** Removes the map's background picture. */
  readonly backgroundCleared = output<void>();
  /** The chosen color of the board where the picture does not cover it, as #rrggbb. */
  readonly backgroundColorChange = output<string>();
  /** Show (true) or hide the grid over the map. */
  readonly gridChange = output<boolean>();
  /** The chosen color of the grid lines, as #rrggbb. */
  readonly gridColorChange = output<string>();
  /** The wanted picture scale as a fraction of its natural size (1 = natural). */
  /** The wanted grid opacity as a fraction (1 = fully opaque). */
  readonly gridOpacityChange = output<number>();
  readonly imageScaleChange = output<number>();
  /** The wanted position of the picture's top left corner on the board, in pixels. */
  readonly imageOffsetChange = output<{ x: number; y: number }>();
  /** The area covered by everything on the board, picture included, for Fit to content. */
  readonly contentBounds = input<() => Bounds | null>(() => null);
  /** The picture's natural size in pixels, or null when the map has no picture (or it has not loaded yet). */
  readonly pictureSize = input<() => { width: number; height: number } | null>(() => null);
  /** Whole squares to add on each side of the board; negative numbers (from Fit to content) remove squares. */
  readonly grow = output<BoardGrowth>();

  /** Whether the dialog that generates a background is open. */
  protected readonly generating = signal(false);

  protected readonly gridOn = computed(() => this.map()?.showGrid ?? true);
  protected readonly minOpacity = MIN_OPACITY_PERCENT;
  /** Set while the opacity slider is held, so values echoed back by the server do not move it under the pointer. */
  protected draggingOpacity = false;
  protected readonly opacityPercent = signal(50);
  private readonly serverOpacity = computed(() =>
    Math.round((this.map()?.gridOpacity ?? 0.5) * 100),
  );
  protected readonly maxOffset = MAX_IMAGE_OFFSET;
  /** Set while an offset field has focus, so offsets echoed back by the server do not overwrite what is typed. */
  protected typing = false;
  protected readonly offsetX = signal(0);
  protected readonly offsetY = signal(0);
  protected readonly minScale = MIN_SCALE_PERCENT;
  protected readonly maxScale = MAX_SCALE_PERCENT;
  /** Set while the slider is held, so scale values echoed back by the server do not move it under the pointer. */
  protected dragging = false;
  /** Set while the exact scale field has focus, so values echoed back by the server do not overwrite what is typed. */
  protected typingScale = false;
  protected readonly scalePercent = signal(100);
  private readonly serverScale = computed(() => roundScale((this.map()?.imageScale ?? 1) * 100));
  /**
   * Set while the squares field has focus. It then keeps showing the value it had on focus, so the width worked out
   * from each new scale does not overwrite what is typed.
   */
  private typingSquares = false;
  private squaresOnFocus: number | null = null;
  /** A scale the typed squares asked for that is outside the allowed range; explained when the field is left. */
  private squaresOutOfRange: number | null = null;
  /** Why the typed squares could not be used; cleared by the next change to the map. */
  protected readonly calibrateMessage = linkedSignal<MapInfo | null, string | null>({
    source: () => this.map(),
    computation: () => null,
  });

  protected readonly max = MAX_SQUARES;
  protected readonly anchorCells: readonly AnchorCell[] = ANCHOR_CELLS;
  /** The part of the board that stays in place when it grows; the center by default, so it grows on all sides. */
  protected readonly anchor = signal<AnchorCell>(ANCHOR_CELLS[4]);
  /** Shown after Fit to content when there was nothing to do; cleared by the next change to the map. */
  protected readonly fitMessage = linkedSignal<MapInfo | null, string | null>({
    source: () => this.map(),
    computation: () => null,
  });

  // The inputs show the map's size and can be edited; a new size from the server (or another map) replaces them.
  protected readonly currentColumns = computed(() => squaresOf(this.map()?.worldWidth));
  protected readonly currentRows = computed(() => squaresOf(this.map()?.worldHeight));
  protected readonly columns = linkedSignal(() => this.currentColumns());
  protected readonly rows = linkedSignal(() => this.currentRows());
  protected readonly shrinking = computed(
    () => this.columns() < this.currentColumns() || this.rows() < this.currentRows(),
  );

  constructor() {
    effect(() => {
      const fromServer = this.serverScale();
      if (!this.dragging && !this.typingScale) {
        this.scalePercent.set(fromServer);
      }
    });
    effect(() => {
      const fromServer = this.serverOpacity();
      if (!this.draggingOpacity) {
        this.opacityPercent.set(fromServer);
      }
    });
    effect(() => {
      const m = this.map();
      const x = m?.imageOffsetX ?? 0;
      const y = m?.imageOffsetY ?? 0;
      if (!this.typing) {
        this.offsetX.set(x);
        this.offsetY.set(y);
      }
    });
  }

  protected readonly canApply = computed(() => {
    const columns = this.columns();
    const rows = this.rows();
    return (
      this.map() !== null &&
      valid(columns) &&
      valid(rows) &&
      !this.shrinking() &&
      (columns !== this.currentColumns() || rows !== this.currentRows())
    );
  });

  protected isAnchor(cell: AnchorCell): boolean {
    const anchor = this.anchor();
    return anchor.column === cell.column && anchor.row === cell.row;
  }

  protected onScale(event: Event): void {
    const percent = (event.target as HTMLInputElement).valueAsNumber;
    if (Number.isFinite(percent)) {
      this.setScale(percent);
    }
  }

  protected onExactScale(event: Event): void {
    const percent = roundScale((event.target as HTMLInputElement).valueAsNumber);
    if (Number.isFinite(percent) && percent >= MIN_SCALE_PERCENT && percent <= MAX_SCALE_PERCENT) {
      this.setScale(percent);
    } // otherwise an empty, half-typed or out of range value: wait for more, or for blur to show the scale again
  }

  /** Puts the current scale back in the field, replacing whatever unusable value was left there. */
  protected showScale(event: Event): void {
    (event.target as HTMLInputElement).value = String(this.scalePercent());
  }

  /** How many squares wide the picture is at the current scale; empty until the picture has loaded. */
  protected squaresShown(): number | null {
    if (this.typingSquares) {
      return this.squaresOnFocus;
    }
    const width = this.pictureWidth();
    return width === null ? null : roundScale(((this.scalePercent() / 100) * width) / SQUARE_PX);
  }

  protected startSquares(): void {
    this.squaresOnFocus = this.squaresShown();
    this.squaresOutOfRange = null;
    this.typingSquares = true;
  }

  /** Scales the picture so it is as many squares wide as typed. */
  protected onSquares(event: Event): void {
    const squares = (event.target as HTMLInputElement).valueAsNumber;
    const width = this.pictureWidth();
    if (!(squares > 0) || width === null) {
      return; // an empty or half-typed field, or no picture yet
    }
    const percent = roundScale(((squares * SQUARE_PX) / width) * 100);
    if (percent < MIN_SCALE_PERCENT || percent > MAX_SCALE_PERCENT) {
      this.squaresOutOfRange = percent; // maybe half-typed: only explained if the field is left like this
      return;
    }
    this.squaresOutOfRange = null;
    this.calibrateMessage.set(null);
    this.setScale(percent);
  }

  /** Explains a width that could not be used, and puts the picture's actual width back in the field. */
  protected endSquares(event: Event): void {
    this.typingSquares = false;
    if (this.squaresOutOfRange !== null) {
      this.calibrateMessage.set(
        `That needs a scale of ${this.squaresOutOfRange}%; the scale can be ${MIN_SCALE_PERCENT}% to ${MAX_SCALE_PERCENT}%.`,
      );
      this.squaresOutOfRange = null;
    }
    (event.target as HTMLInputElement).value = String(this.squaresShown() ?? '');
  }

  private pictureWidth(): number | null {
    const size = this.pictureSize()();
    return size && size.width > 0 ? size.width : null;
  }

  private setScale(percent: number): void {
    if (percent !== this.scalePercent()) {
      this.scalePercent.set(percent);
      this.imageScaleChange.emit(percent / 100);
    }
  }

  protected onOpacity(event: Event): void {
    const percent = (event.target as HTMLInputElement).valueAsNumber;
    if (Number.isFinite(percent) && percent !== this.opacityPercent()) {
      this.opacityPercent.set(percent);
      this.gridOpacityChange.emit(percent / 100);
    }
  }

  protected onOffset(axis: 'x' | 'y', event: Event): void {
    const raw = (event.target as HTMLInputElement).valueAsNumber;
    if (!Number.isFinite(raw)) {
      return; // an empty or half-typed field: wait for a number
    }
    const value = Math.max(-MAX_IMAGE_OFFSET, Math.min(MAX_IMAGE_OFFSET, Math.round(raw)));
    (axis === 'x' ? this.offsetX : this.offsetY).set(value);
    this.imageOffsetChange.emit({ x: this.offsetX(), y: this.offsetY() });
  }

  protected resetOffset(): void {
    this.offsetX.set(0);
    this.offsetY.set(0);
    this.imageOffsetChange.emit({ x: 0, y: 0 });
  }

  protected resetScale(): void {
    this.scalePercent.set(100);
    this.imageScaleChange.emit(1);
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected numberOf(event: Event): number {
    return (event.target as HTMLInputElement).valueAsNumber;
  }

  protected apply(): void {
    if (this.canApply()) {
      this.fitMessage.set(null);
      this.grow.emit(
        growthForAnchor(
          this.columns() - this.currentColumns(),
          this.rows() - this.currentRows(),
          this.anchor(),
        ),
      );
    }
  }

  /**
   * Fits the board to everything on the map: grows it on whichever sides something sticks out and removes empty edge
   * rows and columns.
   */
  protected fit(): void {
    const m = this.map();
    if (!m) {
      return;
    }
    const growth = growthToFit(m, this.contentBounds()());
    if (!changesSize(growth)) {
      this.fitMessage.set('The board already fits the content.');
      return;
    }
    const columns = squaresOf(m.worldWidth) + growth.left + growth.right;
    const rows = squaresOf(m.worldHeight) + growth.top + growth.bottom;
    if (columns > MAX_SQUARES || rows > MAX_SQUARES) {
      this.fitMessage.set(`The content does not fit on ${MAX_SQUARES} by ${MAX_SQUARES} squares.`);
      return;
    }
    this.fitMessage.set(null);
    this.grow.emit(growth);
  }
}

interface AnchorCell extends Anchor {
  label: string;
}

const ANCHOR_CELLS: readonly AnchorCell[] = [
  { column: 0, row: 0, label: 'top left' },
  { column: 1, row: 0, label: 'top' },
  { column: 2, row: 0, label: 'top right' },
  { column: 0, row: 1, label: 'left' },
  { column: 1, row: 1, label: 'centre' },
  { column: 2, row: 1, label: 'right' },
  { column: 0, row: 2, label: 'bottom left' },
  { column: 1, row: 2, label: 'bottom' },
  { column: 2, row: 2, label: 'bottom right' },
];

function squaresOf(pixels: number | undefined): number {
  return pixels === undefined ? 0 : Math.round(pixels / SQUARE_PX);
}

/** Scale percentages (and the picture width in squares) are kept to two decimals; 0.01% is what the server stores. */
function roundScale(percent: number): number {
  return Math.round(percent * 100) / 100;
}

function valid(squares: number): boolean {
  return Number.isInteger(squares) && squares <= MAX_SQUARES;
}
