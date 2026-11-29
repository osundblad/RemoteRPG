import { computed, signal } from '@angular/core';
import { BackgroundDesign } from './design';

/** How many steps back the history goes. */
export const MOST_STEPS = 100;

/**
 * A background design and the steps it went through, to undo and redo: shared by the editor, the list of features and
 * the ground's settings, so a change made in any of them is undone the same way. A drag is one step: its first change
 * is recorded and the rest only follow it.
 */
export class DesignHistory {
  private readonly current;
  private readonly past = signal<BackgroundDesign[]>([]);
  private readonly future = signal<BackgroundDesign[]>([]);
  /** The design as it is now. */
  readonly design;
  readonly canUndo = computed(() => this.past().length > 0);
  readonly canRedo = computed(() => this.future().length > 0);

  constructor(first: BackgroundDesign) {
    this.current = signal(first);
    this.design = this.current.asReadonly();
  }

  /**
   * The design changed: a new step unless {@code record} is false (a drag going on, after its first change); nothing
   * when it is the same as it was. Redoing what was undone is no longer possible.
   */
  change(next: BackgroundDesign, record = true): void {
    const now = this.current();
    if (next === now || JSON.stringify(next) === JSON.stringify(now)) {
      return;
    }
    if (record) {
      this.past.update((steps) => [...steps, now].slice(-MOST_STEPS));
      this.future.set([]);
    }
    this.current.set(next);
  }

  /** Starts again from a design, with no steps to undo (one opened from a map). */
  reset(design: BackgroundDesign): void {
    this.past.set([]);
    this.future.set([]);
    this.current.set(design);
  }

  undo(): void {
    const steps = this.past();
    if (steps.length > 0) {
      this.future.update((later) => [this.current(), ...later]);
      this.current.set(steps[steps.length - 1]);
      this.past.set(steps.slice(0, -1));
    }
  }

  redo(): void {
    const later = this.future();
    if (later.length > 0) {
      this.past.update((steps) => [...steps, this.current()]);
      this.current.set(later[0]);
      this.future.set(later.slice(1));
    }
  }
}
