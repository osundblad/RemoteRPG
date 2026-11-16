import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChildren,
} from '@angular/core';
import { ConfirmDialog } from '../board/confirm-dialog';
import { BoardStore } from '../core/board.store';
import { CampaignStat, StatModifierStyle } from '../core/models';
import { Icon } from '../ui/icon';
import { moveItem, RowReorder } from '../ui/row-reorder';

/** The server takes at most this many stats, with names and abbreviations of at most this many characters. */
export const MAX_STATS = 24;
export const MAX_STAT_NAME = 40;
export const MAX_STAT_ABBREVIATION = 8;
/**
 * GM: the campaign's list of character stats (Strength STR, ...). Sheet files name stats by their abbreviation.
 * Edited as a draft and saved for the whole campaign; stats removed from the list leave every sheet. With it goes how
 * sheets show a stat temporarily lowered or raised. Saving sends the campaign's derived values along as they are
 * saved, so the server refuses to remove a stat a formula reads.
 */
@Component({
  selector: 'app-campaign-stats-editor',
  imports: [ConfirmDialog, Icon],
  template: `
    <fieldset class="style" role="radiogroup" aria-label="Modified stats shown as">
      <legend>Modified stats shown as</legend>
      @for (option of styleOptions; track option.style) {
        <label [title]="option.title">
          <input
            type="radio"
            name="stat-modifier-style"
            [value]="option.style"
            [checked]="styleDraft() === option.style"
            (change)="styleDraft.set(option.style)"
          />
          @switch (option.style) {
            @case ('DELTA') {
              <span class="sample">12 <span class="down">(-4)</span></span>
            }
            @case ('STRUCK') {
              <span class="sample"><s class="base">16</s> 12</span>
            }
            @case ('CHEVRON') {
              <span class="sample">16 <span class="down">▼</span> 12</span>
            }
          }
        </label>
      }
    </fieldset>
    <ul class="stats">
      @for (stat of draft(); track $index; let i = $index) {
        <li
          #row
          [class.drop-before]="reorder.dropAt()?.index === i && !reorder.dropAt()?.after"
          [class.drop-after]="reorder.dropAt()?.index === i && reorder.dropAt()?.after"
          (dragover)="reorder.over($event, i)"
          (dragleave)="reorder.leave($event)"
          (drop)="reorder.drop($event, i)"
        >
          <button
            type="button"
            class="icon handle"
            draggable="true"
            data-reorder-handle
            [attr.aria-label]="'Move ' + (stat.name || 'stat')"
            title="Drag, or Alt+Up/Down, to move"
            (dragstart)="reorder.start($event, i, row)"
            (dragend)="reorder.end()"
            (keydown)="reorder.key($event, i, draft().length)"
          >
            <app-icon name="grip" [size]="16" />
          </button>
          <input
            #name
            type="text"
            class="name"
            aria-label="Stat name"
            placeholder="Name"
            [maxLength]="maxName"
            [value]="stat.name"
            (input)="update(i, { name: valueOf($event) })"
          />
          <input
            type="text"
            class="abbreviation"
            aria-label="Stat abbreviation"
            placeholder="ABBR"
            title="The key of the stat in sheet files"
            [maxLength]="maxAbbreviation"
            [value]="stat.abbreviation"
            (input)="update(i, { abbreviation: valueOf($event) })"
          />
          <button
            type="button"
            class="icon"
            [attr.aria-label]="'Remove ' + (stat.name || 'stat')"
            title="Remove from the list"
            (click)="remove(i)"
          >
            <app-icon name="trash" [size]="16" />
          </button>
        </li>
      } @empty {
        <li class="empty">No stats. Add one to give PCs and NPCs a value for it.</li>
      }
    </ul>

    <div class="actions">
      <button type="button" [disabled]="draft().length >= maxStats" (click)="add()">
        Add stat
      </button>
      <span class="spacer"></span>
      @if (problem(); as text) {
        <span class="problem" role="status">{{ text }}</span>
      } @else if (error(); as text) {
        <span class="problem" role="alert">{{ text }}</span>
      } @else if (saved() && !dirty()) {
        <span class="saved" role="status">Saved</span>
      }
      <button type="button" [disabled]="!dirty() || saving()" (click)="revert()">Revert</button>
      <button
        type="button"
        class="primary"
        [disabled]="!dirty() || !!problem() || saving()"
        (click)="save()"
      >
        {{ saving() ? 'Saving...' : 'Save' }}
      </button>
    </div>

    <app-confirm-dialog
      [open]="confirmRemoval() !== null"
      heading="Remove stats in use?"
      [message]="confirmRemoval() ?? ''"
      confirmLabel="Save and remove"
      (confirmed)="confirmRemoval.set(null); store()"
      (cancelled)="confirmRemoval.set(null)"
    />
  `,
  styles: `
    .style {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem 1rem;
      margin: 0 0 0.75rem;
      padding: 0;
      border: none;
    }
    .style legend {
      float: left;
      margin-right: 0.25rem;
      padding: 0;
    }
    .style label {
      display: flex;
      align-items: center;
      gap: 0.3rem;
    }
    .sample {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .sample .down {
      color: #ff6b5b;
    }
    .sample .base {
      color: var(--muted);
      font-weight: 400;
    }
    .stats {
      list-style: none;
      margin: 0 0 0.75rem;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }
    li {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    li.drop-before {
      box-shadow: 0 -2px 0 var(--accent);
    }
    li.drop-after {
      box-shadow: 0 2px 0 var(--accent);
    }
    .handle {
      cursor: grab;
      color: var(--muted);
    }
    li.empty {
      color: var(--muted);
    }
    .name {
      flex: 1;
      min-width: 0;
    }
    .abbreviation {
      width: 5.5rem;
      text-transform: uppercase;
    }
    .icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.3rem;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .spacer {
      flex: 1;
    }
    .problem {
      color: #ff8a80;
      font-size: 0.9rem;
    }
    .saved {
      color: #46c46a;
      font-size: 0.9rem;
    }
  `,
})
export class CampaignStatsEditor {
  private readonly board = inject(BoardStore);

  protected readonly maxStats = MAX_STATS;
  protected readonly maxName = MAX_STAT_NAME;
  protected readonly maxAbbreviation = MAX_STAT_ABBREVIATION;

  private readonly stored = computed<readonly CampaignStat[]>(
    () => this.board.board()?.stats ?? [],
  );
  /** The list being edited; starts again from the saved list whenever that changes. */
  protected readonly draft = linkedSignal<CampaignStat[]>(() =>
    this.stored().map((s) => ({ ...s })),
  );
  protected readonly styleOptions: readonly { style: StatModifierStyle; title: string }[] = [
    { style: 'DELTA', title: 'The modified value, then the change' },
    { style: 'STRUCK', title: 'The value struck through, then the modified one' },
    { style: 'CHEVRON', title: 'The value, a chevron down or up, then the modified one' },
  ];
  protected readonly storedStyle = computed<StatModifierStyle>(
    () => this.board.board()?.statModifierStyle ?? 'CHEVRON',
  );
  protected readonly styleDraft = linkedSignal(() => this.storedStyle());
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The question asked before saving takes stats off sheets, or null. */
  protected readonly confirmRemoval = signal<string | null>(null);

  private readonly nameInputs = viewChildren<ElementRef<HTMLInputElement>>('name');

  protected readonly dirty = computed(
    () =>
      JSON.stringify(this.draft()) !== JSON.stringify(this.stored()) ||
      this.styleDraft() !== this.storedStyle(),
  );

  /** Why the draft cannot be saved, or null. */
  protected readonly problem = computed(() => {
    const names = new Set<string>();
    const abbreviations = new Set<string>();
    for (const stat of this.draft()) {
      const name = stat.name.trim().toLowerCase();
      const abbreviation = stat.abbreviation.trim().toLowerCase();
      if (!name) {
        return 'Every stat needs a name.';
      }
      if (!abbreviation) {
        return `${stat.name.trim()} needs an abbreviation.`;
      }
      if (/\s/.test(abbreviation)) {
        return `The abbreviation of ${stat.name.trim()} cannot have spaces.`;
      }
      if (names.has(name)) {
        return `There are two stats called ${stat.name.trim()}.`;
      }
      if (abbreviations.has(abbreviation)) {
        return `There are two stats abbreviated ${stat.abbreviation.trim().toUpperCase()}.`;
      }
      names.add(name);
      abbreviations.add(abbreviation);
    }
    return null;
  });

  protected update(index: number, change: Partial<CampaignStat>): void {
    this.draft.update((list) => list.map((s, i) => (i === index ? { ...s, ...change } : s)));
    this.error.set(null);
  }

  protected readonly reorder = new RowReorder('application/x-rrpg-campaign-stat', (from, to) => {
    this.draft.update((list) => moveItem(list, from, to));
  });

  protected remove(index: number): void {
    this.draft.update((list) => list.filter((_, i) => i !== index));
  }

  protected add(): void {
    this.draft.update((list) => [...list, { id: null, name: '', abbreviation: '' }]);
    setTimeout(() => this.nameInputs().at(-1)?.nativeElement.focus());
  }

  protected revert(): void {
    this.draft.set(this.stored().map((s) => ({ ...s })));
    this.styleDraft.set(this.storedStyle());
    this.error.set(null);
  }

  /** Asks first when saving would take stats off character sheets. */
  protected async save(): Promise<void> {
    const kept = new Set(this.draft().map((s) => s.id));
    const removed = this.stored().filter((s) => s.id && !kept.has(s.id));
    if (removed.length > 0) {
      let counts: Record<string, number>;
      try {
        counts = (await this.board.loadCampaignStats()).sheetCounts;
      } catch {
        counts = {};
      }
      const inUse = removed
        .map((s) => ({ name: s.name, count: counts[s.id!] ?? 0 }))
        .filter((s) => s.count > 0);
      if (inUse.length > 0) {
        const lines = inUse
          .map((s) => `${s.name} (${s.count} ${s.count === 1 ? 'sheet' : 'sheets'})`)
          .join(', ');
        this.confirmRemoval.set(
          `${lines} ${inUse.length === 1 ? 'is' : 'are'} on character sheets. Saving takes ${inUse.length === 1 ? 'it' : 'them'} off every one of them.`,
        );
        return;
      }
    }
    void this.store();
  }

  protected async store(): Promise<void> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.board.saveCampaignStats(
        this.draft().map((s) => ({
          ...s,
          name: s.name.trim(),
          abbreviation: s.abbreviation.trim().toUpperCase(),
        })),
        this.styleDraft(),
        [...(this.board.board()?.derivedValues ?? [])],
        [...(this.board.board()?.tablesProjectIds ?? [])],
      );
      this.saved.set(true);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not save the stats.',
      );
    } finally {
      this.saving.set(false);
    }
  }

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
