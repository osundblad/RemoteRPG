import { computed, inject, Injectable } from '@angular/core';
import { NoticeService } from '../ui/notices';
import { BoardStore } from './board.store';
import { BoardTool, campaignTools, TOOL_INFO, toolNames } from './board-tools';
import { CampaignCommands } from './commands/campaign-commands';
import { ToolDefaults } from './tool-defaults';

/**
 * Turns the tools of the board on and off for the campaign shown (its GMs'): from the "+" menus at the end of the
 * icon strips, from a notice when a shortcut asks for a tool that is off, and by themselves when content that needs a
 * tool arrives (walls from a map file, a pasted object), each with a notice.
 */
@Injectable({ providedIn: 'root' })
export class ToolSwitch {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(CampaignCommands);
  private readonly defaults = inject(ToolDefaults);
  private readonly notices = inject(NoticeService);

  /** The tools the campaign shown has. */
  readonly tools = computed(() => campaignTools(this.store.board()?.settings));

  /** Whether the campaign shown has the tool. */
  has(tool: BoardTool): boolean {
    return this.tools().includes(tool);
  }

  /**
   * GM: turns a tool on for the campaign; with {@code alsoNew}, it is added to the tools their new campaigns start with
   * too (turning a tool off never takes it from those).
   */
  turnOn(tool: BoardTool, alsoNew: boolean): void {
    if (!this.has(tool)) {
      this.commands.setTools({ [tool]: true });
    }
    if (alsoNew) {
      void this.defaults.add(tool);
    }
  }

  /** GM: turns a tool off for the campaign; what was made with it stays, and comes back when it is turned on again. */
  turnOff(tool: BoardTool): void {
    if (this.has(tool)) {
      this.commands.setTools({ [tool]: false });
    }
  }

  /**
   * GM: a shortcut asked for a tool the campaign has off; tells so, with a button that turns it on. Whether the tool
   * was off (and the GM told), so the shortcut is taken.
   */
  tellOff(tool: BoardTool): boolean {
    if (this.has(tool) || !this.store.isGm()) {
      return false;
    }
    const label = TOOL_INFO[tool].label;
    this.notices.info(`${label} is off in this campaign.`, {
      label: 'Turn on',
      run: () => this.turnOn(tool, false),
    });
    return true;
  }

  /**
   * GM: content that needs these tools arrived (walls from a map file, a pasted object, sheets of a Game System): those
   * the campaign has off are turned on, with a notice of which and why.
   */
  needed(tools: readonly BoardTool[], what: string): void {
    const off = tools.filter((tool) => !this.has(tool));
    if (!off.length || !this.store.isGm()) {
      return;
    }
    this.commands.setTools(Object.fromEntries(off.map((tool) => [tool, true])));
    this.notices.info(`${toolNames(off)} turned on for ${what}.`);
  }
}
