import { booleanAttribute, Component, computed, input, output } from '@angular/core';
import { Icon } from '../ui/icon';
import { Tool } from './pixi-board';
import { ToolButton } from './tool-buttons';

/**
 * A section's row of tool buttons, four to a line, the tool in hand pressed; under it, how to use that tool in a few
 * words, or a nudge to pick one. The buttons are the board's tools, or those of a section with its own. The toolbar's arrow keys find the buttons by their {@code data-tool}.
 */
@Component({
  selector: 'app-tool-row',
  imports: [Icon],
  template: `
    <div class="tools compact" [class.one-line]="oneLine()">
      @for (b of buttons(); track b.tool) {
        <button
          type="button"
          class="icon"
          [attr.aria-label]="b.label"
          [attr.data-tool]="b.tool"
          [class.active]="tool() === b.tool"
          [attr.aria-pressed]="tool() === b.tool"
          (click)="toolChange.emit(b.tool)"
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

    /* Few enough to share one line, however narrow. */
    .one-line {
      flex-wrap: nowrap;
    }
    .one-line button {
      flex: 1 1 0;
      min-width: 0;
    }
  `,
})
export class ToolRow<T extends string = Tool> {
  readonly buttons = input.required<readonly ToolButton<T>[]>();
  /** The tool in hand; null, or another, when it is none of these. */
  readonly tool = input.required<T | null>();
  readonly toolChange = output<T>();
  /** Whether the buttons keep to one line, narrower than the others'. */
  readonly oneLine = input(false, { transform: booleanAttribute });
  /** The button of the tool in hand, if it is one of these. */
  protected readonly picked = computed(() => this.buttons().find((b) => b.tool === this.tool()));
}
