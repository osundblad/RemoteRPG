import { Component, inject } from '@angular/core';
import { ALL_TOOLS, BoardTool, TOOL_INFO } from '../core/board-tools';
import { ToolSwitch } from '../core/tool-switch';
import { Icon } from '../ui/icon';

/**
 * GM: the tools of the board the campaign has, as a flat checklist; each one's section is on the board while it is
 * ticked, for every GM of the campaign, and for the players once it has something for them. Saved as soon as it is
 * changed. Turning a tool on here leaves the GM's own defaults for new campaigns alone (those are on the Settings page).
 */
@Component({
  selector: 'app-campaign-tools-editor',
  imports: [Icon],
  template: `
    <p class="hint">
      Turn on a tool when the group needs it; what you made with one stays while it is off. Play,
      Map, PCs/NPCs and Dice are always there. Your new campaigns start with the tools chosen in
      Settings.
    </p>
    <ul>
      @for (tool of tools; track tool) {
        <li>
          <label class="field check">
            <input type="checkbox" [checked]="switcher.has(tool)" (change)="set(tool, $event)" />
            <app-icon [name]="info[tool].icon" [size]="16" />
            <span class="name">{{ info[tool].label }}</span>
            <span class="hint">{{ info[tool].purpose }}</span>
          </label>
        </li>
      }
    </ul>
  `,
  styles: `
    .hint {
      margin: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      margin: var(--space-sm) 0 0;
      padding: 0;
      list-style: none;
    }
    label.check {
      gap: var(--space-sm);
    }
    label.check app-icon {
      flex-shrink: 0;
      color: var(--muted);
    }
    .name {
      min-width: 5.5rem;
      font-weight: 600;
    }
  `,
})
export class CampaignToolsEditor {
  protected readonly switcher = inject(ToolSwitch);
  protected readonly tools: readonly BoardTool[] = ALL_TOOLS;
  protected readonly info = TOOL_INFO;

  protected set(tool: BoardTool, event: Event): void {
    if ((event.target as HTMLInputElement).checked) {
      this.switcher.turnOn(tool, false);
    } else {
      this.switcher.turnOff(tool);
    }
  }
}
