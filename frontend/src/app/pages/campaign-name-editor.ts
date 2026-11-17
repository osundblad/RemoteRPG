import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { SaveBar } from '../ui/save-bar';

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
      [dirty]="dirty()"
      [saving]="saving()"
      [saved]="saved()"
      [problem]="problem()"
      [error]="error()"
      (revert)="revert()"
      (save)="save()"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .name {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
    }
    .name input {
      flex: 1;
      min-width: 0;
      max-width: 30rem;
    }
  `,
})
export class CampaignNameEditor {
  private readonly board = inject(BoardStore);

  protected readonly maxName = MAX_CAMPAIGN_NAME;

  private readonly stored = computed(
    () => this.board.board()?.sessionName ?? this.board.me()?.sessionName ?? '',
  );
  /** The name being edited; starts again from the saved name whenever that changes. */
  protected readonly draft = linkedSignal(() => this.stored());
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly dirty = computed(() => this.draft().trim() !== this.stored());
  /** Why the name cannot be saved, or null. */
  protected readonly problem = computed(() =>
    this.draft().trim() ? null : 'The campaign needs a name.',
  );

  protected edit(event: Event): void {
    this.draft.set((event.target as HTMLInputElement).value);
    this.saved.set(false);
    this.error.set(null);
  }

  protected revert(): void {
    this.draft.set(this.stored());
    this.error.set(null);
  }

  protected async save(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.renameCampaign(this.draft().trim());
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not rename the campaign.',
      );
    } finally {
      this.saving.set(false);
    }
  }
}
