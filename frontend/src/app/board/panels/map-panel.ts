import { Component, computed, effect, input, linkedSignal, output, signal } from '@angular/core';
import { BoardGrowth, ImageInfo, MapInfo } from '../../core/models';
import {
  Anchor,
  Bounds,
  growthForAnchor,
  growthToFit,
  isGrowing,
  SQUARE_PX,
} from '../board-growth';
import { ImageSelector } from '../image-selector';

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
  imports: [ImageSelector],
  template: `
    <app-image-selector
      imageType="BACKGROUND"
      [title]="title()"
      [loadImages]="loadBackgrounds()"
      [imageUrl]="imageUrl()"
      [currentImageId]="map()?.mapImageId ?? null"
      [resetKey]="map()?.id ?? null"
      [clearable]="!!map()?.mapImageId"
      (fileChosen)="mapChosen.emit($event)"
      (imageChosen)="backgroundChosen.emit($event.id)"
      (cleared)="backgroundCleared.emit()"
    />
    <div class="size">
      <label class="field"
        >Width (squares)
        <input
          type="number"
          [min]="currentColumns()"
          [max]="max"
          step="1"
          [value]="columns()"
          (input)="columns.set(numberOf($event))"
        />
      </label>
      <label class="field"
        >Height (squares)
        <input
          type="number"
          [min]="currentRows()"
          [max]="max"
          step="1"
          [value]="rows()"
          (input)="rows.set(numberOf($event))"
        />
      </label>
    </div>
    <div class="grow">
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
      <div class="grow-actions">
        <button type="button" [disabled]="!canApply()" (click)="apply()">Set board size</button>
        <button type="button" [disabled]="!map()" (click)="fit()">Fit to content</button>
      </div>
    </div>
    <p class="hint" [class.error]="shrinking()">
      @if (shrinking()) {
        The board can only grow, not shrink.
      } @else if (fitMessage()) {
        {{ fitMessage() }}
      } @else {
        Up to {{ max }} squares. The marked part stays in place; whole squares are added on the other sides.
      }
    </p>
    <label class="field"
      >Image scale: {{ scalePercent() }}%
      <input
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
    </label>
    <button
      type="button"
      [disabled]="!map()?.mapImageId || scalePercent() === 100"
      (click)="resetScale()"
    >
      Reset image scale
    </button>
    <div class="size">
      <label class="field"
        >Image X (px)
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
      <label class="field"
        >Image Y (px)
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
    </div>
    <button
      type="button"
      [disabled]="!map()?.mapImageId || (offsetX() === 0 && offsetY() === 0)"
      (click)="resetOffset()"
    >
      Reset image position
    </button>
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
        <input
          type="color"
          [value]="map()?.gridColor ?? '#ffffff'"
          [disabled]="!gridOn()"
          (change)="gridColorChange.emit(value($event))"
        />
      </label>
    </fieldset>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    .size {
      display: flex;
      gap: 0.5rem;
    }
    .size .field {
      flex: 1;
    }
    .grow {
      display: flex;
      gap: 0.6rem;
      align-items: center;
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
      border-radius: 2px;
      background: transparent;
    }
    .anchor .cell.selected {
      background: #8ab4f8;
      border-color: #8ab4f8;
    }
    .grow-actions {
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      flex: 1;
    }
    fieldset.grid {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      margin: 0.2rem 0 0;
      padding: 0.4rem 0.5rem;
      border: 1px solid #555;
      border-radius: 4px;
    }
    fieldset.grid.off label:not(.check) {
      opacity: 0.45;
    }
    .size input {
      width: 100%;
      box-sizing: border-box;
    }
    .hint.error {
      color: #ff8a8a;
    }
  `,
})
export class MapPanel {
  /** The map being shown. */
  readonly map = input<MapInfo | null>(null);
  /** Loads the campaign's background images on demand, for the search. */
  readonly loadBackgrounds = input<() => Promise<readonly ImageInfo[]>>(() => Promise.resolve([]));
  /** Builds the URL for an image's bytes, for the search thumbnails. */
  readonly imageUrl = input<(imageId: string) => string>(() => '');
  readonly mapChosen = output<File>();
  /** An existing background image chosen from the search, to reuse as this map's background. */
  readonly backgroundChosen = output<string>();
  /** Removes the map's background picture. */
  readonly backgroundCleared = output<void>();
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
  /** Whole squares to add on each side of the board. */
  readonly grow = output<BoardGrowth>();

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
  protected readonly scalePercent = signal(100);
  private readonly serverScale = computed(() => Math.round((this.map()?.imageScale ?? 1) * 100));

  protected readonly max = MAX_SQUARES;
  protected readonly anchorCells: readonly AnchorCell[] = ANCHOR_CELLS;
  /** The part of the board that stays in place when it grows; the centre by default, so it grows on all sides. */
  protected readonly anchor = signal<AnchorCell>(ANCHOR_CELLS[4]);
  /** Shown after Fit to content when there was nothing to do; cleared by the next change to the map. */
  protected readonly fitMessage = linkedSignal<MapInfo | null, string | null>({
    source: () => this.map(),
    computation: () => null,
  });

  /** The heading for the background picker, e.g. "Background of Cave"; the image selector appends the image name. */
  protected readonly title = computed(() => {
    const m = this.map();
    return m ? `Background of ${m.name}` : null;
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
      if (!this.dragging) {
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

  protected value(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected onScale(event: Event): void {
    const percent = (event.target as HTMLInputElement).valueAsNumber;
    if (Number.isFinite(percent) && percent !== this.scalePercent()) {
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
      return; // an empty or half typed field: wait for a number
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

  /** Grows the board on whichever sides something sticks out, so that everything on the map is on the board. */
  protected fit(): void {
    const m = this.map();
    if (!m) {
      return;
    }
    const growth = growthToFit(m, this.contentBounds()());
    if (!isGrowing(growth)) {
      this.fitMessage.set('Everything already fits on the board.');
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

function valid(squares: number): boolean {
  return Number.isInteger(squares) && squares <= MAX_SQUARES;
}
