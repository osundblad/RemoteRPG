import { Component, computed, input, model } from '@angular/core';
import { Icon } from '../ui/icon';
import { Tool } from './pixi-board';
import { ToolButton } from './tool-buttons';

/**
 * A section's row of tool buttons, four to a line, the tool in hand pressed; under it, how to use that tool in a few
 * words, or a nudge to pick one. The toolbar's arrow keys find the buttons by their {@code data-tool}.
 */
@Component({
  selector: 'app-tool-row',
  imports: [Icon],
  template: `
    <div class="tools compact">
      @for (b of buttons(); track b.tool) {
        <button
          type="button"
          class="icon"
          [attr.aria-label]="b.label"
          [attr.data-tool]="b.tool"
          [class.active]="tool() === b.tool"
          (click)="tool.set(b.tool)"
          [title]="b.title"
        >
          <app-icon [name]="b.icon" />
        </button>
      }
    </div>
    <p class="hint tool-caption" role="status">
      @if (picked(); as b) {
        <strong>{{ b.label }}:</strong> {{ b.hint }}
      } @else {
        Pick a tool above; hover one to read what it does.
      }
    </p>
  `,
  styles: `
    /* The row and its caption lie in the section's column as if they were its own. */
    :host {
      display: contents;
    }

    /* Fit as many square-or-wider buttons as the column allows, and wrap the rest. */
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }

    .tools button {
      flex: 1 1 2.5rem;
      min-width: 2.5rem;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `,
})
export class ToolRow {
  readonly buttons = input.required<readonly ToolButton[]>();
  readonly tool = model.required<Tool>();
  /** The button of the tool in hand, if it is one of these. */
  protected readonly picked = computed(() => this.buttons().find((b) => b.tool === this.tool()));
}
