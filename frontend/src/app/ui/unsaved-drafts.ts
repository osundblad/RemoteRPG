import { computed, DestroyRef, effect, inject, Injectable, Signal, signal } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { ConfirmService } from './confirm';
import { UnsavedWork } from './unsaved-work';

/**
 * The drafts on a page that are edited and then saved as a whole, so the page can warn before leaving loses them.
 * A page provides it and tracks its drafts here (each {@link SaveBar} under it does so for its own); while any of them
 * is unsaved, the browser asks before the tab is closed or reloaded, and {@link unsavedChangesGuard} before the app
 * goes to another page. The app's {@link UnsavedWork} is told too, so a reload for a new version waits for them.
 */
@Injectable()
export class UnsavedDrafts {
  private readonly drafts = signal<readonly Signal<boolean>[]>([]);
  /** Whether any draft on the page differs from what is saved. */
  readonly any = computed(() => this.drafts().some((dirty) => dirty()));

  constructor() {
    const untrack = inject(UnsavedWork).trackDrafts(this.any);
    inject(DestroyRef).onDestroy(untrack);
    // Listening only while something is unsaved, since a beforeunload listener can keep the browser from keeping the
    // page for its Back and Forward buttons.
    effect((onCleanup) => {
      if (!this.any()) {
        return;
      }
      const ask = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener('beforeunload', ask);
      onCleanup(() => window.removeEventListener('beforeunload', ask));
    });
  }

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

/** Asks, in a dialog on the page, before leaving a page that has changes that are not saved. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page) =>
  !page.hasUnsavedChanges() ||
  inject(ConfirmService).ask({
    heading: 'Leave without saving the changes?',
    message: 'What is not saved on this page is lost.',
    confirmLabel: 'Leave',
  });
