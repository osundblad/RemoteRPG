import { computed, Injectable, Signal, signal } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

/**
 * The drafts on a page that are edited and then saved as a whole, so the page can warn before leaving loses them.
 * A page provides it; each {@link SaveBar} under it reports whether its draft is unsaved.
 */
@Injectable()
export class UnsavedDrafts {
  private readonly drafts = signal<readonly Signal<boolean>[]>([]);
  /** Whether any draft on the page differs from what is saved. */
  readonly any = computed(() => this.drafts().some((dirty) => dirty()));

  /** Follows a draft's unsaved state until the returned function is called. */
  track(dirty: Signal<boolean>): () => void {
    this.drafts.update((drafts) => [...drafts, dirty]);
    return () => this.drafts.update((drafts) => drafts.filter((d) => d !== dirty));
  }
}

/** A page that knows whether it has changes that are not saved. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/** Asks before leaving a page that has changes that are not saved. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page) =>
  !page.hasUnsavedChanges() || confirm('Leave without saving the changes?');
