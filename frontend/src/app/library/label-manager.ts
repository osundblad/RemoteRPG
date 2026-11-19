import { Component, computed, input, output, signal } from '@angular/core';
import { LibraryLabel } from '../core/models';
import { ConfirmDialog } from '../board/confirm-dialog';
import { Icon } from '../ui/icon';
import { matchLabels } from './label-match';

/**
 * Manages the library's labels, however many there are: a search (optionally for unused labels only) lists the labels
 * that match, at most a screenful (see matchLabels), and clicking one selects it for one set of tools: rename it, see
 * the pictures that carry it, or delete it. A label on no picture is deleted at once; one in use only after saying on
 * how many pictures. With the unused ones listed, they can all be deleted together.
 */
@Component({
  selector: 'app-label-manager',
  imports: [ConfirmDialog, Icon],
  template: `
    <div class="search-row">
      <input
        type="search"
        name="manageLabelSearch"
        aria-label="Find a label to manage"
        placeholder="Find a label"
        [value]="query()"
        (input)="typed($event)"
      />
      <label class="unused">
        <input
          type="checkbox"
          name="unusedOnly"
          [checked]="unusedOnly()"
          (change)="showUnused($event)"
        />
        Unused only
      </label>
    </div>
    <div class="matches" role="group" aria-label="Labels">
      @for (label of found().shown; track label.id) {
        <button
          type="button"
          class="match"
          [class.selected]="label.id === selectedId()"
          [attr.aria-pressed]="label.id === selectedId()"
          (click)="select(label)"
        >
          {{ label.name }} <span class="count">{{ label.count }}</span>
        </button>
      } @empty {
        <span class="hint">
          {{ unusedOnly() ? 'No unused labels match.' : 'No labels match.' }}
        </span>
      }
      @if (found().more) {
        <span class="hint">and {{ found().more }} more — type to narrow</span>
      }
    </div>
    @if (unusedOnly() && unusedCount()) {
      <button type="button" class="delete-unused" (click)="confirmingUnused.set(true)">
        <app-icon name="trash" [size]="14" />
        Delete all {{ unusedCount() }} unused {{ unusedCount() === 1 ? 'label' : 'labels' }}
      </button>
    }
    @if (selected(); as label) {
      <div class="tools">
        <input
          name="labelName"
          [attr.aria-label]="'Name of label ' + label.name"
          maxlength="50"
          [value]="label.name"
          (change)="renamed(label, $event)"
          (keydown.escape)="revert(label, $event)"
        />
        <span class="usage">
          @if (label.count) {
            On {{ label.count }} {{ label.count === 1 ? 'picture' : 'pictures' }} —
            <button type="button" class="link" (click)="show.emit(label.id)">show them</button>
          } @else {
            On no pictures
          }
        </span>
        <button
          type="button"
          [attr.aria-label]="'Delete label ' + label.name"
          (click)="deleteClicked(label)"
        >
          <app-icon name="trash" [size]="14" />
        </button>
      </div>
    }

    <app-confirm-dialog
      [open]="!!toDelete()"
      heading="Delete label"
      [message]="deleteMessage()"
      confirmLabel="Delete"
      (confirmed)="deleteConfirmed()"
      (cancelled)="toDelete.set(null)"
    />
    <app-confirm-dialog
      [open]="confirmingUnused()"
      heading="Delete unused labels"
      [message]="'Delete all ' + unusedCount() + ' labels that are on no picture?'"
      confirmLabel="Delete"
      (confirmed)="deleteUnusedConfirmed()"
      (cancelled)="confirmingUnused.set(false)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      margin-top: 0.35rem;
    }
    .search-row,
    .tools {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      align-items: center;
    }
    .search-row input[type='search'] {
      flex: 1;
      min-width: 8rem;
    }
    .unused {
      display: inline-flex;
      gap: 0.25rem;
      align-items: center;
      font-size: var(--text-sm);
    }
    .matches {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      align-items: center;
    }
    .match {
      border-radius: 999px;
      padding: 0 0.5rem;
      font-size: var(--text-sm);
    }
    .match.selected {
      border-color: var(--accent);
      outline: 2px solid var(--accent);
    }
    .count,
    .usage,
    .hint {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .link {
      background: none;
      border: none;
      padding: 0;
      color: inherit;
      text-decoration: underline;
      cursor: pointer;
    }
    .delete-unused {
      align-self: flex-start;
      display: inline-flex;
      gap: 0.35rem;
      align-items: center;
    }
  `,
})
export class LabelManager {
  /** Every label there is, with how many pictures carry it. */
  readonly labels = input.required<readonly LibraryLabel[]>();
  /** Renames a label, saying whether it worked. */
  readonly rename = input.required<(label: LibraryLabel, name: string) => Promise<boolean>>();
  /** Deletes a label, saying whether it worked. */
  readonly remove = input.required<(label: LibraryLabel) => Promise<boolean>>();
  /** Deletes every label on no picture, saying whether it worked. */
  readonly removeUnused = input.required<() => Promise<boolean>>();
  /** Show them clicked: the pictures that carry this label, by id. */
  readonly show = output<string>();

  protected readonly query = signal('');
  protected readonly unusedOnly = signal(false);
  protected readonly selectedId = signal<string | null>(null);
  /** The selected label as it is now (renamed, or gone once deleted), while it is listed. */
  protected readonly selected = computed(() => {
    const label = this.labels().find((l) => l.id === this.selectedId());
    return label && !(this.unusedOnly() && label.count) ? label : null;
  });
  protected readonly unusedCount = computed(() => this.labels().filter((l) => !l.count).length);
  protected readonly found = computed(() =>
    matchLabels(
      this.unusedOnly() ? this.labels().filter((l) => !l.count) : this.labels(),
      this.query(),
    ),
  );
  /** A label in use waiting for the go-ahead to delete it. */
  protected readonly toDelete = signal<LibraryLabel | null>(null);
  protected readonly confirmingUnused = signal(false);
  protected readonly deleteMessage = computed(() => {
    const label = this.toDelete();
    if (!label) {
      return '';
    }
    return label.count === 1
      ? `Delete ${label.name}? It is on one picture, which keeps its other labels.`
      : `Delete ${label.name}? It is on ${label.count} pictures, which keep their other labels.`;
  });

  protected typed(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected showUnused(event: Event): void {
    this.unusedOnly.set((event.target as HTMLInputElement).checked);
  }

  /** Selects a label for the tools, or lets go of it when it is the one selected. */
  protected select(label: LibraryLabel): void {
    this.selectedId.set(this.selectedId() === label.id ? null : label.id);
  }

  protected async renamed(label: LibraryLabel, event: Event): Promise<void> {
    const name = (event.target as HTMLInputElement).value.trim();
    if (name && name !== label.name) {
      await this.rename()(label, name);
    }
  }

  /** Escape puts the label's name back in the field. */
  protected revert(label: LibraryLabel, event: Event): void {
    (event.target as HTMLInputElement).value = label.name;
  }

  /** A label on no picture goes at once; one in use only after saying on how many. */
  protected async deleteClicked(label: LibraryLabel): Promise<void> {
    if (label.count) {
      this.toDelete.set(label);
    } else {
      await this.remove()(label);
    }
  }

  protected async deleteConfirmed(): Promise<void> {
    const label = this.toDelete();
    this.toDelete.set(null);
    if (label) {
      await this.remove()(label);
    }
  }

  protected async deleteUnusedConfirmed(): Promise<void> {
    this.confirmingUnused.set(false);
    await this.removeUnused()();
  }
}
