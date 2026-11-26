import { Component, computed, inject, linkedSignal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from './save-run';
import { valueOf } from '../ui/dom-events';

/** The longest campaign name the server accepts. */
export const MAX_CAMPAIGN_NAME = 100;

/** GM: the campaign's name, renamed for everybody in it when saved. */
@Component({
  selector: 'app-campaign-name-editor',
  imports: [SaveBar],
  template: `
    <label class="name">
      <span class="label">Name</span>
      <input
        type="text"
        aria-label="Campaign name"
        [maxLength]="maxName"
        [value]="draft()"
        (input)="edit($event)"
        (keydown.enter)="dirty() && !problem() && save()"
      />
    </label>
    <app-save-bar
      inline
      [dirty]="dirty()"
      [saving]="saveRun.saving()"
      [saved]="saveRun.saved()"
      [problem]="problem()"
      [error]="saveRun.error()"
      (revert)="revert()"
      (save)="save()"
    />
  `,
  styles: `
    /* Revert and Save right after the field, on its line, rather than at the far edge of the page. */
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    /* The field gives way (down to 18rem) before the buttons and what they say go to a line of their own. */
    .name {
      display: flex;
      flex: 1 1 18rem;
      max-width: 30rem;
      align-items: center;
      gap: var(--space-sm);
      min-width: 0;
    }
    app-save-bar {
      flex: 0 0 auto;
    }
    .name input {
      flex: 1;
      min-width: 0;
    }
  `,
})
export class CampaignNameEditor {
  private readonly board = inject(BoardStore);
  private readonly campaignCommands = inject(CampaignCommands);

  protected readonly maxName = MAX_CAMPAIGN_NAME;

  private readonly stored = computed(
    () => this.board.board()?.sessionName ?? this.board.me()?.sessionName ?? '',
  );
  /** The name being edited; starts again from the saved name whenever that changes. */
  protected readonly draft = linkedSignal(() => this.stored());
  protected readonly saveRun = new SaveRun();

  protected readonly dirty = computed(() => this.draft().trim() !== this.stored());
  /** Why the name cannot be saved, or null. */
  protected readonly problem = computed(() =>
    this.draft().trim() ? null : 'The campaign needs a name.',
  );

  protected edit(event: Event): void {
    this.draft.set(valueOf(event));
    this.saveRun.error.set(null);
  }

  protected revert(): void {
    this.draft.set(this.stored());
    this.saveRun.error.set(null);
  }

  /** Renames the campaign; not again while a rename is under way (Enter is not disabled as the Save button is). */
  protected async save(): Promise<void> {
    if (this.saveRun.saving()) {
      return;
    }
    await this.saveRun.run(
      () => this.campaignCommands.renameCampaign(this.draft().trim()),
      'Could not rename the campaign.',
    );
  }
}
