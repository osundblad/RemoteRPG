import { signal } from '@angular/core';
import { apiError, errorText } from '../core/api-error';

/**
 * The saving of a draft that is saved as a whole (the campaign's stats, skills, name, ...): whether a save is under
 * way, whether one has gone through, and why the last one failed. Its signals go to the draft's {@link SaveBar}, which
 * itself hides "Saved" once the draft changes again.
 */
export class SaveRun {
  /** Whether a save is under way. */
  readonly saving = signal(false);
  /** Whether a save has gone through; it stays true, and the save bar shows "Saved" only until the next change. */
  readonly saved = signal(false);
  /** Why the last save failed, or null; the editor clears it when the draft is changed or reverted. */
  readonly error = signal<string | null>(null);

  /**
   * Saves with {@code save}. When that fails, the error is the server's reason for refusing it or else
   * {@code failed}, e.g. "Could not save the stats.". When the server cannot save now but may in a while, it also says
   * that the draft is kept. Resolves to whether it saved.
   */
  async run(save: () => Promise<unknown>, failed: string): Promise<boolean> {
    this.saving.set(true);
    this.error.set(null);
    try {
      await save();
      this.saved.set(true);
      return true;
    } catch (e) {
      const later = apiError(e)?.status === 503 ? ' What you typed is kept on this page.' : '';
      this.error.set(errorText(e, failed) + later);
      return false;
    } finally {
      this.saving.set(false);
    }
  }
}
