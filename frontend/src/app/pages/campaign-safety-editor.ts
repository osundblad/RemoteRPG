import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';

/**
 * GM: whether everybody in the campaign has the safety card in the board's top bar, to ask the table to skip, pause or
 * rewind without anyone seeing who asked. On unless a GM turns it off; saved as soon as it is changed, for everybody.
 */
@Component({
  selector: 'app-campaign-safety-editor',
  template: `
    <label title="Players and GMs can ask to skip, pause or rewind; nobody sees who asked">
      <input type="checkbox" [checked]="on()" (change)="set($event)" />
      Safety card for everybody
    </label>
    <p class="hint">
      A card in the top bar asks the table to skip something, pause or rewind. Everyone sees it at
      once; nobody sees who played it. Point it out to the players in the first session.
    </p>
  `,
  styles: `
    label {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .hint {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class CampaignSafetyEditor {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(CampaignCommands);

  /** Whether the card is on: it is unless a GM turned it off. */
  protected readonly on = computed(() => this.store.board()?.settings.safetyCard !== false);

  protected set(event: Event): void {
    this.commands.updateSettings({ safetyCard: (event.target as HTMLInputElement).checked });
  }
}
