import { Component, input, model, output } from '@angular/core';
import { FoldSection } from './panels/fold-section';
import { Tool } from './pixi-board';

/** Left column: tool choice, drawing (everybody), wall tools (GM) and view controls. */
@Component({
  selector: 'app-board-toolbar',
  imports: [FoldSection],
  template: `
    <button
      type="button"
      [class.active]="tool() === 'select'"
      (click)="tool.set('select')"
      title="Move tokens, pan the board"
    >
      Move
    </button>
    @if (isGm()) {
      <button
        type="button"
        [disabled]="!fogEnabled()"
        (click)="recalculateFog.emit()"
        title="Recalculate the field of vision and explored areas from where the PCs stand now (needs Fog of war under Rules)"
      >
        Update fog
      </button>
    }

    @if (canDraw()) {
      <app-fold-section heading="Drawing">
        <div class="group">
          <button
            type="button"
            [class.active]="tool() === 'pen'"
            (click)="tool.set('pen')"
            title="Draw on the board"
          >
            Draw
          </button>
          <button
            type="button"
            [class.active]="tool() === 'eraser'"
            (click)="tool.set('eraser')"
            [title]="
              isGm()
                ? 'Click a drawing, wall or door to erase it'
                : 'Click a drawing made by a player to erase it'
            "
          >
            Erase
          </button>
          <label class="field"
            >Color
            <input type="color" [value]="penColor()" (input)="penColor.set(valueOf($event))" />
          </label>
          <label class="field"
            >Width {{ penWidth() }}
            <input
              type="range"
              min="1"
              max="30"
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
      <app-fold-section heading="Walls and doors">
        <div class="group">
          <button
            type="button"
            [class.active]="tool() === 'wall'"
            (click)="tool.set('wall')"
            title="Drag to draw a wall that blocks vision (hold Alt for free placement)"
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
        </div>
      </app-fold-section>
    }
    <button type="button" (click)="fitView.emit()">Fit view</button>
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
  /** Whether there is anything for the buttons to clear; the buttons are greyed out otherwise. */
  readonly hasDrawings = input(false);
  readonly hasPlayerDrawings = input(false);
  readonly clearPlayerDrawings = output<void>();
  readonly clearAllDrawings = output<void>();
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
