import { Component, effect, input, model, output } from '@angular/core';
import { DEFAULT_WALL_PALETTE } from '../core/settings.service';
import { Icon } from '../ui/icon';
import { ColorPalette } from './color-palette';
import { FoldSection } from './panels/fold-section';
import { Tool } from './pixi-board';

const DRAW_TOOLS: readonly Tool[] = ['pen', 'line', 'grid-line'];
const WALL_TOOLS: readonly Tool[] = ['wall', 'door', 'secret'];

/** Left column: tool choice, drawing (everybody), wall tools (GM) and view controls. */
@Component({
  selector: 'app-board-toolbar',
  imports: [ColorPalette, FoldSection, Icon],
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
          <div class="tools compact">
            <button
              type="button"
              class="icon"
              aria-label="Draw"
              [class.active]="tool() === 'pen'"
              (click)="tool.set('pen')"
              title="Draw freehand on the board"
            >
              <app-icon name="draw" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Line"
              [class.active]="tool() === 'line'"
              (click)="tool.set('line')"
              title="Straight lines: click to drop connected segments; press Escape or your end-line key (Space by default) to finish (hold Alt to snap to the grid, Shift for horizontal, vertical and 45° lines)"
            >
              <app-icon name="line" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Grid line"
              [class.active]="tool() === 'grid-line'"
              (click)="tool.set('grid-line')"
              title="Grid lines: click to drop connected straight segments that snap to the grid like walls; press Escape or your end-line key (Space by default) to finish (hold Alt for free placement, Alt and Shift for free horizontal, vertical and 45° lines)"
            >
              <app-icon name="grid-line" />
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
          <app-color-palette
            [(color)]="penColor"
            [presetColors]="presetColors()"
            (picked)="pickDrawTool()"
          />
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
          <div class="tools compact">
            <button
              type="button"
              class="icon"
              aria-label="Wall"
              [class.active]="tool() === 'wall'"
              (click)="tool.set('wall')"
              title="Wall: click to drop connected wall segments that block vision; press Escape or your end-wall key (Space by default) to finish (hold Alt for free placement). Each segment can be erased on its own"
            >
              <app-icon name="wall" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Door"
              [class.active]="tool() === 'door'"
              (click)="tool.set('door')"
              title="Door: drag to draw a door. Players see it once it is explored; click it with Move to open or close it"
            >
              <app-icon name="door" />
            </button>
            <button
              type="button"
              class="icon"
              aria-label="Secret door"
              [class.active]="tool() === 'secret'"
              (click)="tool.set('secret')"
              title="Secret door: drag to draw a secret door (dashed). Hidden from players until you click it with Move to reveal it; it then works as a door but stays dashed"
            >
              <app-icon name="secret-door" />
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
          <app-color-palette
            label="Wall color"
            [(color)]="wallColor"
            [presetColors]="wallPresetColors()"
            (picked)="pickWallTool()"
          />
        </div>
      </app-fold-section>
    }

    @if (isGm()) {
      <app-fold-section heading="Notes">
        <div class="tools compact">
          <button
            type="button"
            class="icon single"
            aria-label="Add note"
            [class.active]="tool() === 'note'"
            (click)="tool.set('note')"
            title="Add note: click the board to drop a note. Notes stay hidden from players until you reveal them"
          >
            <app-icon name="note" />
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

    .compact {
      gap: 0.25rem;
    }

    .compact button {
      min-width: 0;
      padding-inline: 0;
    }

    .icon {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    /* A lone tool button, as wide as one of the four in the Draw and Walls rows. */
    .compact .single {
      flex: 0 0 calc((100% - 0.75rem) / 4);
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

  /** First row of the draw palette; customizable in the settings dialog. */
  readonly presetColors = input<readonly string[]>(['#000000', '#ffffff', '#ff0000', '#008000', '#0000ff']);
  /** GM only: the color new walls, doors and secret doors are drawn in. */
  readonly wallColor = model(DEFAULT_WALL_PALETTE[0]);
  /** First row of the wall palette; customizable in the settings dialog. */
  readonly wallPresetColors = input<readonly string[]>(DEFAULT_WALL_PALETTE);

  /** The draw and wall tools a color pick switches back to; the erasers do not count. */
  private lastDrawTool: Tool = 'pen';
  private lastWallTool: Tool = 'wall';

  constructor() {
    effect(() => {
      const tool = this.tool();
      if (DRAW_TOOLS.includes(tool)) {
        this.lastDrawTool = tool;
      } else if (WALL_TOOLS.includes(tool)) {
        this.lastWallTool = tool;
      }
    });
  }

  /** Picking a drawing color means drawing: unless a draw tool is already in hand, take the last one used. */
  protected pickDrawTool(): void {
    if (!DRAW_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastDrawTool);
    }
  }

  /** Picking a wall color means building: unless a wall tool is already in hand, take the last one used. */
  protected pickWallTool(): void {
    if (!WALL_TOOLS.includes(this.tool())) {
      this.tool.set(this.lastWallTool);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
