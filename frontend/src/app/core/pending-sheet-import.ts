import { Injectable } from '@angular/core';

/**
 * A sheet file to add as a PC/NPC on the board, from a page outside it (a filled-in form of a table project). The
 * board's side panel takes it when it starts and opens the token form with it, as its Import button does.
 */
@Injectable({ providedIn: 'root' })
export class PendingSheetImport {
  private file: File | null = null;

  set(file: File): void {
    this.file = file;
  }

  /** The file, once: taking it forgets it. */
  take(): File | null {
    const file = this.file;
    this.file = null;
    return file;
  }
}
