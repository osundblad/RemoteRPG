import { Component, input, model, output } from '@angular/core';
import { Tool } from './pixi-board';

/** Left column: tool choice, pen settings (GM) and view controls. */
@Component({
  selector: 'app-board-toolbar',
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
        title="Click a drawing, wall or door to erase it"
      >
        Erase
      </button>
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
        title="Drag to draw a door; click it with Move to open or close it"
      >
        Door
      </button>
      <label class="field"
        >Colour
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
      <button type="button" (click)="clearDrawing.emit()">Clear drawing</button>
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
  `,
})
export class BoardToolbar {
  readonly isGm = input.required<boolean>();
  readonly fogEnabled = input(false);
  readonly tool = model<Tool>('select');
  readonly penColor = model('#ff3b30');
  readonly penWidth = model(4);
  readonly clearDrawing = output<void>();
  readonly fitView = output<void>();
  readonly recalculateFog = output<void>();

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
