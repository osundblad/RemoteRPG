import { computed, signal, WritableSignal } from '@angular/core';
import { SheetLayout } from '../../core/models';
import { sameJson } from '../../core/same-json';

/** How many steps back the designer remembers. */
export const MAX_UNDO = 100;

/**
 * Undo and redo for one of the sheet designer's drafts (a layout, or the panel's, which may be none): each change made through {@link apply} can be taken back, and a change
 * taken back made again until something else is changed. {@code complete} tidies each changed layout (the sections
 * taken off go back to the end of the sheet), so what is remembered is what is shown.
 */
export class DesignHistory<T = SheetLayout> {
  private readonly back = signal<readonly T[]>([]);
  private readonly ahead = signal<readonly T[]>([]);
  readonly canUndo = computed(() => this.back().length > 0);
  readonly canRedo = computed(() => this.ahead().length > 0);

  constructor(
    private readonly draft: WritableSignal<T>,
    private readonly complete: (layout: T) => T = (layout) => layout,
  ) {}

  /** Changes the draft, remembering how it was; a change that changes nothing is not remembered. */
  apply(change: (layout: T) => T): void {
    const before = this.draft();
    const after = this.complete(change(before));
    if (sameJson(before, after)) {
      return;
    }
    this.checkpoint();
    this.draft.set(after);
  }

  /** Remembers the draft as it is, for changes made to it bit by bit (a drag of a handle) to be undone at once. */
  checkpoint(): void {
    this.back.update((list) => [...list, this.draft()].slice(-MAX_UNDO));
    this.ahead.set([]);
  }

  undo(): void {
    const list = this.back();
    if (!list.length) {
      return;
    }
    this.ahead.update((ahead) => [this.draft(), ...ahead]);
    this.back.set(list.slice(0, -1));
    this.draft.set(list[list.length - 1]);
  }

  redo(): void {
    const [next, ...rest] = this.ahead();
    if (!next) {
      return;
    }
    this.back.update((list) => [...list, this.draft()]);
    this.ahead.set(rest);
    this.draft.set(next);
  }

  /** Forgets every step, when the draft starts again from what is saved. */
  clear(): void {
    this.back.set([]);
    this.ahead.set([]);
  }
}
