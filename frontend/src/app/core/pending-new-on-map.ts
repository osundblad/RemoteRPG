import { Injectable } from '@angular/core';
import { ObjectDraft } from './object-yaml';

/**
 * A PC/NPC's sheet file, or an object, to open in the board's form for a new one, from a page outside it (a filled-in
 * form of a table project). The board's side panel shows the form's section when it starts, and the form takes it.
 */
@Injectable({ providedIn: 'root' })
export class PendingNewOnMap {
  private file: File | null = null;
  private draft: ObjectDraft | null = null;

  setSheet(file: File): void {
    this.file = file;
    this.draft = null;
  }

  setObject(draft: ObjectDraft): void {
    this.draft = draft;
    this.file = null;
  }

  /** Whether an object waits to be taken. */
  hasObject(): boolean {
    return this.draft !== null;
  }

  /** The sheet file, once: taking it forgets it. */
  takeSheet(): File | null {
    const file = this.file;
    this.file = null;
    return file;
  }

  /** The object, once: taking it forgets it. */
  takeObject(): ObjectDraft | null {
    const draft = this.draft;
    this.draft = null;
    return draft;
  }
}
