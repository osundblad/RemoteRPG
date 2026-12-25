import { computed, Injectable, Signal, signal } from '@angular/core';

/**
 * What is not saved yet anywhere in the app, for what would lose it besides leaving a page: loading the page again
 * for a new version of the app (see {@link AppVersionService}). Each page's {@link UnsavedDrafts} tells its drafts here;
 * what saves by itself a little later (the current HP typed on a sheet) tells how to save it now.
 */
@Injectable({ providedIn: 'root' })
export class UnsavedWork {
  private readonly drafts = signal<readonly Signal<boolean>[]>([]);
  private readonly open = signal<readonly Signal<boolean>[]>([]);
  private readonly saves = new Set<() => Promise<void>>();
  /** Whether a draft somewhere differs from what is saved: only its page's Save or Revert settles it. */
  readonly anyDraft = computed(() => this.drafts().some((dirty) => dirty()));

  /**
   * Whether something is open that loading the page again would lose, though there is nothing to save yet: pictures
   * added to the token maker. The app does not load itself again then; who asks for it, or leaves, is not held back.
   */
  readonly anyOpen = computed(() => this.open().some((has) => has()));

  /** Follows whether drafts are unsaved until the returned function is called. */
  trackDrafts(dirty: Signal<boolean>): () => void {
    this.drafts.update((drafts) => [...drafts, dirty]);
    return () => this.drafts.update((drafts) => drafts.filter((d) => d !== dirty));
  }

  /** Follows whether something is open that a reload would lose, until the returned function is called. */
  trackOpen(has: Signal<boolean>): () => void {
    this.open.update((open) => [...open, has]);
    return () => this.open.update((open) => open.filter((o) => o !== has));
  }

  /** Something that saves by itself later, and how to save it now, until the returned function is called. */
  trackPendingSave(saveNow: () => Promise<void>): () => void {
    this.saves.add(saveNow);
    return () => this.saves.delete(saveNow);
  }

  /** Saves at once what was waiting to save by itself; a save that fails says so where it was made. */
  async saveAll(): Promise<void> {
    await Promise.allSettled([...this.saves].map((saveNow) => saveNow()));
  }
}
