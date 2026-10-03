import { Component, computed, input, linkedSignal, output } from '@angular/core';
import { MapInfo } from '../../core/models';

/** Pixels per board square; the server and the board use the same number. */
export const SQUARE_PX = 70;
export const MIN_SQUARES = 5;
export const MAX_SQUARES = 200;

/** The background picture and the size (in squares) of the map being shown. */
@Component({
  selector: 'app-map-panel',
  template: `
    @if (map(); as m) {
      <p class="hint">Background of {{ m.name }}</p>
    }
    <input
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      (change)="onFile($event)"
    />
    <label class="field check">
      <input
        type="checkbox"
        [checked]="map()?.showGrid ?? true"
        (change)="gridChange.emit(checked($event))"
      />
      Overlay grid
    </label>
    <label class="field"
      >Grid color
      <input
        type="color"
        [value]="map()?.gridColor ?? '#ffffff'"
        [disabled]="!(map()?.showGrid ?? true)"
        (change)="gridColorChange.emit(value($event))"
      />
    </label>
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
    .size input {
      width: 100%;
      box-sizing: border-box;
    }
  `,
})
export class MapPanel {
  /** The map being shown. */
  readonly map = input<MapInfo | null>(null);
  readonly mapChosen = output<File>();
  /** Show (true) or hide the grid over the map. */
  readonly gridChange = output<boolean>();
  /** The chosen color of the grid lines, as #rrggbb. */
  readonly gridColorChange = output<string>();
  /** The wanted board size in pixels. */
  readonly resize = output<{ width: number; height: number }>();

  protected readonly min = MIN_SQUARES;
  protected readonly max = MAX_SQUARES;

  // The inputs show the map's size and can be edited; a new size from the server (or another map) replaces them.
  protected readonly columns = linkedSignal(() => squaresOf(this.map()?.worldWidth));
  protected readonly rows = linkedSignal(() => squaresOf(this.map()?.worldHeight));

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

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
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
