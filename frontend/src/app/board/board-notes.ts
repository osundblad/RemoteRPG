import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { BoardStore } from '../core/board.store';
import { NoteCommands } from '../core/commands/note-commands';
import { Note } from '../core/models';
import { NoteEdit, NoteWindow } from './note-window';

/**
 * The open note windows of the map shown (the GM gets the editor, players the reader), the last one used on top.
 * Opening a note, placing one, revealing or hiding one and deleting one come from the board and the note list through
 * the public methods; a change of map closes every window. A note is deleted at once, as tokens and objects are: the
 * page is told, to offer Undo (and Ctrl+Z), which has the server put the whole note back.
 * NoteCommands saves a note being typed in after a pause; it is saved when the GM leaves the field, and what
 * is still waiting goes at once when they close it or another map is shown.
 */
@Component({
  selector: 'app-board-notes',
  imports: [NoteWindow],
  template: `
    @for (note of openNotes(); track note.id) {
      <app-note-window
        [note]="note"
        [isGm]="isGm()"
        [startX]="windowStart(note.id).x"
        [startY]="windowStart(note.id).y"
        [focusTitle]="note.id === placedNoteId()"
        [zIndex]="zIndex(note.id)"
        [unsaved]="noteCommands.unsavedOf(note.id)"
        [held]="noteCommands.heldOf(note.id)"
        [why]="noteCommands.unsavedWhy(note.id)"
        [maySave]="store.maySaveTexts()"
        (settled)="noteCommands.settleUnsaved(note.id, $event)"
        (focused)="bringToFront(note.id)"
        (typed)="noteCommands.typeNote(note.id, $event)"
        (changed)="save(note.id, $event)"
        (focusout)="noteCommands.leaveNote(note.id)"
        (deleteRequested)="delete(note.id)"
        (closed)="close(note.id)"
      />
    }
  `,
})
export class BoardNotes {
  protected readonly noteCommands = inject(NoteCommands);
  protected readonly store = inject(BoardStore);

  /** The notes of the map shown. */
  readonly notes = input.required<readonly Note[]>();
  /** The map shown: its windows close when it changes. */
  readonly mapId = input<string | null>(null);
  /** Whether the viewer sees as the GM: edits notes rather than reads them. */
  readonly isGm = input(false);

  /** Ids of the notes whose windows are open, oldest first (used for staggering their start position). */
  private readonly openIds = signal<readonly string[]>([]);
  /** The open notes from back to front: the last one used is drawn on top. */
  private readonly stack = signal<readonly string[]>([]);
  /** The note placed last, whose window opens with the cursor in the title. */
  protected readonly placedNoteId = signal<string | null>(null);

  /** The notes to show windows for: the open ids resolved against the notes, dropping any that are gone. */
  protected readonly openNotes = computed<Note[]>(() => {
    if (this.isGm() && !this.store.boardOfGm()) {
      return [];
    }
    const notes = this.notes();
    return this.openIds()
      .map((id) => notes.find((n) => n.id === id))
      .filter((n): n is Note => !!n);
  });

  constructor() {
    // An open note window on one map means nothing on another.
    effect(() => {
      this.mapId();
      untracked(() => {
        this.openIds().forEach((id) => this.flush(id));
        this.openIds.set([]);
        this.stack.set([]);
      });
    });
  }

  /** Opens (or brings to the front) a note's window. */
  open(id: string): void {
    this.openIds.update((ids) => (ids.includes(id) ? ids : [...ids, id]));
    this.bringToFront(id);
  }

  isOpen(id: string): boolean {
    return this.openIds().includes(id);
  }

  /** A note just placed: its window opens with the cursor in the title. */
  placed(id: string): void {
    this.placedNoteId.set(id);
    this.open(id);
  }

  /** GM: publishes a note to the players, or hides it again, keeping what it says. */
  setRevealed(id: string, revealed: boolean): void {
    if (!revealed || this.noteCommands.allSaved(id)) {
      this.noteCommands.updateNote({ noteId: id, revealed });
    }
  }

  protected close(id: string): void {
    this.flush(id);
    this.openIds.update((ids) => ids.filter((x) => x !== id));
    this.stack.update((ids) => ids.filter((x) => x !== id));
  }

  protected bringToFront(id: string): void {
    if (this.stack().at(-1) !== id) {
      this.stack.update((ids) => [...ids.filter((x) => x !== id), id]);
    }
  }

  /** Note windows sit above the board and below dialogs (z-index 100). */
  protected zIndex(id: string): number {
    return 50 + Math.max(0, this.stack().indexOf(id));
  }

  /** Where a note window first appears, staggered so several do not stack exactly on top of each other. */
  protected windowStart(id: string): { x: number; y: number } {
    const index = Math.max(0, this.openIds().indexOf(id));
    return { x: 140 + index * 28, y: 120 + index * 28 };
  }

  protected save(id: string, edit: NoteEdit): void {
    this.noteCommands.updateNote({ noteId: id, ...edit });
  }

  /** Saves what was typed last in the note at once, rather than after a pause. */
  protected flush(id: string): void {
    this.noteCommands.flushNoteUpdate(id);
  }

  /**
   * A note was deleted, kept by the server under {@code undoId} for the page to offer to put back; {@code again}
   * deletes it again under another undo id, to redo it.
   */
  readonly deleted = output<{ undoId: string; label: string; again: (undoId: string) => void }>();

  /**
   * GM: deletes the note at once, with what is still waiting to be sent of its text, and closes its window. The server
   * keeps it under a new undo id, which the page is told of to offer to put it back.
   */
  delete(id: string): void {
    const note = this.notes().find((n) => n.id === id);
    if (!note) {
      return;
    }
    const undoId = crypto.randomUUID();
    this.close(id); // sends what is still waiting first, so it comes back with the note
    this.noteCommands.removeNote(id, undoId);
    this.deleted.emit({
      undoId,
      label: note.title.trim() || 'Untitled note',
      again: (again) => this.noteCommands.removeNote(id, again),
    });
  }
}
