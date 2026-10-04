import { Component, computed, effect, input, linkedSignal, output, signal } from '@angular/core';
import { ImageInfo, MapInfo } from '../../core/models';

/** Pixels per board square; the server and the board use the same number. */
export const SQUARE_PX = 70;
export const MIN_SQUARES = 5;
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
  template: `
    @if (backgroundHeading(); as heading) {
      <p class="hint">{{ heading }}</p>
    }
    <label class="file">
      <span class="file-button">Select File…</span>
      <input
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        aria-label="Choose background image"
        (change)="onFile($event)"
      />
    </label>
    <input
      type="search"
      aria-label="Search backgrounds (regexp)"
      placeholder="Search backgrounds (regexp), e.g. ^dungeon|cave"
      [value]="search()"
      (focus)="ensureLoaded()"
      (input)="search.set(value($event))"
    />
    @if (search()) {
      @if (invalidRegex()) {
        <p class="hint error">Invalid search pattern.</p>
      } @else if (matches().length === 0) {
        <p class="hint">No matching backgrounds.</p>
      } @else {
        <ul class="backgrounds">
          @for (image of matches(); track image.id) {
            <li>
              <button type="button" (click)="chooseBackground(image)">
                <img [src]="urlFor(image.id)" [alt]="image.name" />
                <span>{{ image.name }}</span>
              </button>
            </li>
          }
        </ul>
      }
    }
    <div class="size">
      <label class="field"
        >Width (squares)
        <input
          type="number"
          [min]="min"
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
          [min]="min"
          [max]="max"
          step="1"
          [value]="rows()"
          (input)="rows.set(numberOf($event))"
        />
      </label>
    </div>
    <button type="button" [disabled]="!canApply()" (click)="apply()">Set board size</button>
    <p class="hint">
      {{ min }} to {{ max }} squares. Setting a size starts the fog exploration of this map over.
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
    .file input[type='file'] {
      display: none;
    }
    .file-button {
      display: inline-block;
      padding: 0.25rem 0.5rem;
      border: 1px solid #555;
      border-radius: 4px;
      cursor: pointer;
    }
    ul.backgrounds {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      max-height: 14rem;
      overflow-y: auto;
    }
    ul.backgrounds button {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.25rem;
      text-align: left;
      cursor: pointer;
    }
    ul.backgrounds img {
      width: 2.5rem;
      height: 2.5rem;
      object-fit: cover;
      border-radius: 3px;
      flex: none;
    }
    ul.backgrounds span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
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
  /** The wanted board size in pixels. */
  readonly resize = output<{ width: number; height: number }>();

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

  protected readonly min = MIN_SQUARES;
  protected readonly max = MAX_SQUARES;

  /** The campaign's background images, loaded lazily when the search is first used. */
  private readonly backgrounds = signal<readonly ImageInfo[]>([]);
  private loaded = false;
  protected readonly search = signal('');
  /** The compiled search pattern, or null when the field is empty or the pattern is invalid. */
  private readonly pattern = computed(() => {
    const text = this.search().trim();
    if (!text) {
      return null;
    }
    try {
      return new RegExp(text, 'i');
    } catch {
      return null;
    }
  });
  protected readonly invalidRegex = computed(() => this.search().trim().length > 0 && !this.pattern());
  protected readonly matches = computed(() => {
    const pattern = this.pattern();
    if (!pattern) {
      return [];
    }
    return this.backgrounds().filter((image) => pattern.test(image.name));
  });

  /**
   * The background name picked here (a chosen background or an uploaded file). Shown in the heading; an uploaded
   * file keeps its own name because it is not yet in the searchable list. Cleared only when the GM switches to a
   * different map (see the effect below) — not on the brief resync an upload causes, which would wipe the name.
   */
  private readonly chosenName = signal<string | null>(null);
  /** The map a {@link chosenName} belongs to, so a transient null map during a resync does not clear it. */
  private lastMapId: string | null = null;
  /** The current background's name: picked here, or resolved from the loaded background list. */
  private readonly backgroundName = computed(() => {
    const chosen = this.chosenName();
    if (chosen) {
      return chosen;
    }
    const id = this.map()?.mapImageId;
    return id ? (this.backgrounds().find((image) => image.id === id)?.name ?? null) : null;
  });
  /** The heading, e.g. "Background of Cave" or "Background of Cave: Big Cave" once the name is known. */
  protected readonly backgroundHeading = computed(() => {
    const m = this.map();
    if (!m) {
      return null;
    }
    const name = this.backgroundName();
    return name ? `Background of ${m.name}: ${name}` : `Background of ${m.name}`;
  });

  // The inputs show the map's size and can be edited; a new size from the server (or another map) replaces them.
  protected readonly columns = linkedSignal(() => squaresOf(this.map()?.worldWidth));
  protected readonly rows = linkedSignal(() => squaresOf(this.map()?.worldHeight));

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
    // Load the background list once a map has a background, so its name can show in the heading right away.
    effect(() => {
      if (this.map()?.mapImageId) {
        void this.ensureLoaded();
      }
    });
    // Forget a name picked here only when the GM actually switches to another map. A momentary null map (the resync
    // after an upload) keeps the same id, so the just-picked file name survives.
    effect(() => {
      const id = this.map()?.id ?? null;
      if (id !== null && id !== this.lastMapId) {
        if (this.lastMapId !== null) {
          this.chosenName.set(null);
        }
        this.lastMapId = id;
      }
    });
  }

  protected readonly canApply = computed(() => {
    const m = this.map();
    const columns = this.columns();
    const rows = this.rows();
    return (
      m !== null &&
      valid(columns) &&
      valid(rows) &&
      (columns !== squaresOf(m.worldWidth) || rows !== squaresOf(m.worldHeight))
    );
  });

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
      this.resize.emit({ width: this.columns() * SQUARE_PX, height: this.rows() * SQUARE_PX });
    }
  }

  /** Loads the background list once, the first time the search field is used. */
  protected async ensureLoaded(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    try {
      this.backgrounds.set(await this.loadBackgrounds()());
    } catch {
      this.loaded = false; // let a later focus try again
    }
  }

  protected urlFor(imageId: string): string {
    return this.imageUrl()(imageId);
  }

  /** Reuse an existing background, remembering its name for the heading. */
  protected chooseBackground(image: ImageInfo): void {
    this.chosenName.set(image.name);
    this.backgroundChosen.emit(image.id);
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.chosenName.set(file.name);
      this.mapChosen.emit(file);
    }
    input.value = '';
  }
}

function squaresOf(pixels: number | undefined): number {
  return pixels === undefined ? 0 : Math.round(pixels / SQUARE_PX);
}

function valid(squares: number): boolean {
  return Number.isInteger(squares) && squares >= MIN_SQUARES && squares <= MAX_SQUARES;
}
