import { Component, computed, effect, input, model, output, signal } from '@angular/core';
import { Icon } from '../ui/icon';
import { FoldSection } from './panels/fold-section';
import { Tool } from './pixi-board';

/** Left column: tool choice, drawing (everybody), wall tools (GM) and view controls. */
@Component({
  selector: 'app-board-toolbar',
  imports: [FoldSection, Icon],
  template: `
    <div class="tools view-tools">
      <button
        type="button"
        class="grow"
        [class.active]="tool() === 'select'"
        (click)="tool.set('select')"
        title="Move tokens, pan the board"
      >
        Move
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Fit view"
        (click)="fitView.emit()"
        title="Fit the whole board in the window"
      >
        <app-icon name="fit-view" />
      </button>
    </div>
    @if (isGm()) {
      <div class="tools fow-tools">
        <button
          type="button"
          class="icon"
          aria-label="Update FoW"
          [disabled]="!fogEnabled()"
          (click)="recalculateFog.emit()"
          title="Recalculate the field of vision and explored areas from where the PCs stand now (needs Fog of war under Rules)"
        >
          <app-icon name="update-fog" />
        </button>
        <button
          type="button"
          class="icon"
          aria-label="Reset FoW"
          [disabled]="!fogEnabled()"
          (click)="resetExploration.emit()"
          title="Forget everything the players have explored; they keep only what the PCs can see right now (needs Fog of war under Rules)"
        >
          <app-icon name="reset-fog" />
        </button>
      </div>
    }

    @if (canDraw()) {
      <app-fold-section heading="Draw">
        <div class="group">
          <div class="tools">
            <button
              type="button"
              class="icon"
              aria-label="Draw"
              [class.active]="tool() === 'pen'"
              (click)="tool.set('pen')"
              title="Draw on the board"
            >
              <app-icon name="draw" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Erase drawings"
              [class.active]="tool() === 'eraser'"
              (click)="tool.set('eraser')"
              [title]="
                isGm()
                  ? 'Click a drawing to erase it'
                  : 'Click a drawing made by a player to erase it'
              "
            >
              <app-icon name="eraser" />
            </button>
          </div>
          <input
            class="color"
            type="color"
            aria-label="Color"
            [value]="penColor()"
            (input)="penColor.set(valueOf($event))"
            (change)="recordColor(valueOf($event))"
          />
          <div class="palette">
            @for (c of presetColors(); track c) {
              <button
                type="button"
                class="swatch"
                [class.active]="penColor() === c"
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
                  [class.active]="penColor() === slot"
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
          <label class="field"
            >Width {{ penWidth() }}
            <input
              type="range"
              min="1"
              [max]="maxPenWidth()"
              [value]="penWidth()"
              (input)="penWidth.set(+valueOf($event))"
            />
          </label>
          <button
            type="button"
            [disabled]="!hasPlayerDrawings()"
            (click)="clearPlayerDrawings.emit()"
            title="Remove everything the players have drawn"
          >
            Clear player drawings
          </button>
          @if (isGm()) {
            <button
              type="button"
              [disabled]="!hasDrawings()"
              (click)="clearAllDrawings.emit()"
              title="Remove every drawing, yours and the players'"
            >
              Clear all drawings
            </button>
          }
        </div>
      </app-fold-section>
    }

    @if (isGm()) {
      <app-fold-section heading="Walls">
        <div class="group">
          <button
            type="button"
            [class.active]="tool() === 'wall'"
            (click)="tool.set('wall')"
            title="Click to drop connected wall segments that block vision; press Escape or your end-wall key (Space by default) to finish (hold Alt for free placement). Each segment can be erased on its own"
          >
            Wall
          </button>
          <button
            type="button"
            [class.active]="tool() === 'door'"
            (click)="tool.set('door')"
            title="Drag to draw a door. Players see it once it is explored; click it with Move to open or close it"
          >
            Door
          </button>
          <button
            type="button"
            [class.active]="tool() === 'secret'"
            (click)="tool.set('secret')"
            title="Drag to draw a secret door (dashed). Hidden from players until you click it with Move to reveal it; it then works as a door but stays dashed"
          >
            Secret door
          </button>
          <button
            type="button"
            class="icon"
            aria-label="Erase walls"
            [class.active]="tool() === 'wall-eraser'"
            (click)="tool.set('wall-eraser')"
            title="Click a wall or door to erase it"
          >
            <app-icon name="eraser" />
          </button>
        </div>
      </app-fold-section>
    }

    @if (isGm()) {
      <app-fold-section heading="Notes">
        <div class="group">
          <button
            type="button"
            [class.active]="tool() === 'note'"
            (click)="tool.set('note')"
            title="Click the board to drop a note. Notes stay hidden from players until you reveal them"
          >
            Add note
          </button>
        </div>
      </app-fold-section>
    }
    <p class="hint">Scroll to zoom. Drag the background (or use the right mouse button) to pan.</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      width: 150px;
      padding: 0.75rem;
      background: var(--panel);
      overflow-y: auto;
    }

    .group {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }

    .tools {
      display: flex;
      gap: 0.4rem;
    }

    .view-tools .grow {
      flex: 1;
    }

    .fow-tools button {
      flex: 1;
      min-width: 0;
    }

    .view-tools .icon {
      flex: 0 0 auto;
      width: 2.4rem;
    }

    .icon {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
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
export class BoardToolbar {
  readonly isGm = input.required<boolean>();
  readonly fogEnabled = input(false);
  /** The GM can always draw; players only when the rule allows it. */
  readonly canDraw = input(false);
  readonly tool = model<Tool>('select');
  readonly penColor = model('#ff3b30');
  readonly penWidth = model(4);
  readonly maxPenWidth = input(100);
  /** Whether there is anything for the buttons to clear; the buttons are greyed out otherwise. */
  readonly hasDrawings = input(false);
  readonly hasPlayerDrawings = input(false);
  readonly clearPlayerDrawings = output<void>();
  readonly clearAllDrawings = output<void>();
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();
  readonly resetExploration = output<void>();

  /** First row of the palette; customizable in the settings dialog. */
  readonly presetColors = input<string[]>(['#000000', '#ffffff', '#ff0000', '#008000', '#0000ff']);
  private readonly recentColors = signal<string[]>([]);
  /** The last five used colors, padded with empty slots to fill the second row. */
  protected readonly recentSlots = computed<(string | null)[]>(() => {
    const recent = this.recentColors();
    return Array.from({ length: 5 }, (_, i) => recent[i] ?? null);
  });

  constructor() {
    // The selector starts on a per-player random color; seed it as the first "recently used" swatch so it can be
    // reused at once. Seeded once, from the first color the parent provides.
    let seeded = false;
    effect(() => {
      const color = this.penColor();
      if (!seeded) {
        seeded = true;
        this.recordColor(color);
      }
    });
  }

  /** Pick a color from the palette: set the selector and remember it. */
  protected useColor(color: string): void {
    this.penColor.set(color);
    this.recordColor(color);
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
