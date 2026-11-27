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
    <p class="tool-caption" role="status">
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

    /* Tool rows hold four equal buttons and wrap onto more lines when there are more. */
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }

    .tools button {
      flex: 0 0 calc((100% - 0.75rem) / 4);
      min-width: 0;
      padding-inline: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .tool-caption {
      margin: 0;
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
})
export class ToolRow {
  readonly buttons = input.required<readonly ToolButton[]>();
  readonly tool = model.required<Tool>();
  /** The button of the tool in hand, if it is one of these. */
  protected readonly picked = computed(() => this.buttons().find((b) => b.tool === this.tool()));
}
