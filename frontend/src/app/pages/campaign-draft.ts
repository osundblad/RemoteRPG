import { computed, ElementRef, linkedSignal, Signal, WritableSignal } from '@angular/core';
import { moveItem } from '../ui/row-reorder';
import { sameJson } from '../core/same-json';

/**
 * A part of the campaign's settings that the GM edits as a draft and saves as a whole (its stats, skills, states,
 * hit points, ...): what is saved, the draft being edited and whether the two differ. What is saved is compared by
 * content, so the same content again (a resync after a reconnect) keeps the draft being edited, while anything else
 * saved, here or in another tab, starts the draft again from it, unless the editor's {@code rebase} can keep the
 * draft's changes over it. An editor makes one for each part it edits and keeps its own template, checks and saving.
 */
export class CampaignDraft<T> {
  /** What is saved. */
  readonly stored: Signal<T>;
  /** What is being edited; starts again from what is saved whenever that changes. */
  readonly draft: WritableSignal<T>;
  /** Whether the draft differs from what is saved. */
  readonly dirty: Signal<boolean>;

  /**
   * @param stored what is saved, e.g. a part of the board
   * @param copy a copy of what is saved, for the draft to start from (also what the draft is compared with); the
   *     value itself by default, which suits a value that is replaced rather than changed, such as a boolean
   * @param rebase when what is saved changes under a draft with changes of its own: the draft with those changes kept
   *     over what is saved now ({@code before} is what was saved), or null to start the draft again from it. None by
   *     default: the draft always starts again.
   */
  constructor(
    stored: () => T,
    private readonly copy: (stored: T) => T = (value) => value,
    rebase?: (draft: T, before: T, stored: T) => T | null,
  ) {
    this.stored = computed(stored, { equal: sameJson });
    this.draft = linkedSignal<T, T>({
      source: this.stored,
      computation: (now, previous) => {
        if (rebase && previous && !sameJson(previous.value, copy(previous.source))) {
          const kept = rebase(previous.value, previous.source, now);
          if (kept !== null) {
            return kept;
          }
        }
        return copy(now);
      },
    });
    this.dirty = computed(() => !sameJson(this.draft(), copy(this.stored())));
  }

  /** Puts the draft back to what is saved. */
  revert(): void {
    this.draft.set(this.copy(this.stored()));
  }
}

/**
 * A {@link CampaignDraft} of a list whose rows are edited one by one: changed, removed, moved, and added at the end
 * with the cursor in the new row.
 */
export class CampaignListDraft<T extends object> extends CampaignDraft<T[]> {
  /**
   * @param stored the list that is saved
   * @param copyRow a copy of a saved row, for the draft; a copy of its fields by default
   */
  constructor(stored: () => T[], copyRow: (row: T) => T = (row) => ({ ...row })) {
    super(stored, (list) => list.map(copyRow));
  }

  /** Changes the fields of the row at {@code index}. */
  update(index: number, change: Partial<T>): void {
    this.draft.update((list) => list.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  /** Takes the row at {@code index} off the list. */
  remove(index: number): void {
    this.draft.update((list) => list.filter((_, i) => i !== index));
  }

  /** Moves the row at {@code from} to {@code to}, as dragging it in the list does. */
  move(from: number, to: number): void {
    this.draft.update((list) => moveItem(list, from, to));
  }

  /**
   * Adds a row at the end and, once it is shown, puts the cursor in the last of {@code fields} (the rows' first
   * fields, e.g. their names, as the editor's view query finds them).
   */
  addAndFocus(row: T, fields: () => readonly ElementRef<HTMLElement>[]): void {
    this.draft.update((list) => [...list, row]);
    setTimeout(() => fields().at(-1)?.nativeElement.focus());
  }
}
