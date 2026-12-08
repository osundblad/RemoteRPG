import { computed, signal, WritableSignal } from '@angular/core';
import { SheetLayout } from '../../core/models';
import { sameJson } from '../../core/same-json';

/** How many steps back the designer remembers. */
export const MAX_UNDO = 100;

/** A layout as it was before a step, and the joint step it was part of, if any. */
interface Step<T> {
  readonly layout: T;
  readonly joint?: number;
}

/**
 * Undo and redo for one of the sheet designer's drafts (a layout, or the panel's, which may be none): each change made
 * through {@link apply} can be taken back, and a change taken back made again until something else is changed.
 * {@code complete} tidies each changed layout (the sections taken off go back to the end of the sheet), so what is
 * remembered is what is shown.
 *
 * A change to both drafts at once (Revert, a template) is a joint step: each history remembers it with the same
 * number, and {@link undo} and {@link redo} say which, for the other draft's history to take the same step with
 * {@link undoJoint} and {@link redoJoint}.
 */
export class DesignHistory<T = SheetLayout> {
  private readonly back = signal<readonly Step<T>[]>([]);
  private readonly ahead = signal<readonly Step<T>[]>([]);
  readonly canUndo = computed(() => this.back().length > 0);
  readonly canRedo = computed(() => this.ahead().length > 0);

  constructor(
    private readonly draft: WritableSignal<T>,
    private readonly complete: (layout: T) => T = (layout) => layout,
  ) {}

  /**
   * Changes the draft, remembering how it was, as part of the joint step {@code joint} when given; a change that
   * changes nothing is not remembered.
   */
  apply(change: (layout: T) => T, joint?: number): void {
    const before = this.draft();
    const after = this.complete(change(before));
    if (sameJson(before, after)) {
      return;
    }
    this.checkpoint(joint);
    this.draft.set(after);
  }

  /** Remembers the draft as it is, for changes made to it bit by bit (a drag of a handle) to be undone at once. */
  checkpoint(joint?: number): void {
    const step: Step<T> =
      joint === undefined ? { layout: this.draft() } : { layout: this.draft(), joint };
    this.back.update((list) => [...list, step].slice(-MAX_UNDO));
    this.ahead.set([]);
  }

  /** Takes the last step back; returns the joint step it was part of, if any. */
  undo(): number | undefined {
    const list = this.back();
    const last = list[list.length - 1];
    if (!last) {
      return undefined;
    }
    this.ahead.update((ahead) => [{ ...last, layout: this.draft() }, ...ahead]);
    this.back.set(list.slice(0, -1));
    this.draft.set(last.layout);
    return last.joint;
  }

  /** Makes the step taken back again; returns the joint step it was part of, if any. */
  redo(): number | undefined {
    const [next, ...rest] = this.ahead();
    if (!next) {
      return undefined;
    }
    this.back.update((list) => [...list, { ...next, layout: this.draft() }]);
    this.ahead.set(rest);
    this.draft.set(next.layout);
    return next.joint;
  }

  /** Takes the last step back if it is the joint step {@code joint}, as the other draft's history just did. */
  undoJoint(joint: number): void {
    if (this.back().at(-1)?.joint === joint) {
      this.undo();
    }
  }

  /** Makes the next step again if it is the joint step {@code joint}, as the other draft's history just did. */
  redoJoint(joint: number): void {
    if (this.ahead()[0]?.joint === joint) {
      this.redo();
    }
  }

  /** Forgets every step, when the draft starts again from what is saved. */
  clear(): void {
    this.back.set([]);
    this.ahead.set([]);
  }
}
