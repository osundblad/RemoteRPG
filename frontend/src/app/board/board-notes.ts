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
import { Note } from '../core/models';
import { ConfirmDialog } from './confirm-dialog';
import { NoteEdit, NoteWindow } from './note-window';

/**
 * The open note windows of the map shown (the GM gets the editor, players the reader), the last one used on top,
 * and the GM's question before a note is deleted from the note list. Opening a note, placing one and revealing or
 * hiding one come from the board and the note list through the public methods; a change of map closes every window.
 * The store sends a note being typed in every so often; what is still waiting goes at once when the GM leaves the
 * window, closes it or another map is shown.
 */
@Component({
  selector: 'app-board-notes',
  imports: [ConfirmDialog, NoteWindow],
  template: `
    @for (note of openNotes(); track note.id) {
      <app-note-window
        [note]="note"
        [isGm]="isGm()"
        [startX]="windowStart(note.id).x"
        [startY]="windowStart(note.id).y"
        [focusTitle]="note.id === placedNoteId()"
        [zIndex]="zIndex(note.id)"
        (focused)="bringToFront(note.id)"
        (changed)="save(note.id, $event)"
        (focusout)="flush(note.id)"
        (deleteRequested)="delete(note.id)"
        (closed)="close(note.id)"
      />
    }

    <app-confirm-dialog
      [open]="noteToDelete() !== null"
      heading="Delete note?"
      [message]="
        (noteToDelete()?.title?.trim() || 'The untitled note') +
        ' will be deleted, with its player and GM text. Undo (Ctrl+Z) brings it back.'
      "
      confirmLabel="Delete note"
      (confirmed)="confirmDelete()"
      (cancelled)="noteToDeleteId.set(null)"
    />
  `,
})
export class BoardNotes {
  private readonly store = inject(BoardStore);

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
  /** The note (by id) the GM asked to delete from the note list, waiting for the confirmation. */
  protected readonly noteToDeleteId = signal<string | null>(null);

  /** The notes to show windows for: the open ids resolved against the notes, dropping any that are gone. */
  protected readonly openNotes = computed<Note[]>(() => {
    const notes = this.notes();
    return this.openIds()
      .map((id) => notes.find((n) => n.id === id))
      .filter((n): n is Note => !!n);
  });

  /** The note waiting to be deleted, as long as it is still there. */
  protected readonly noteToDelete = computed(() => {
    const id = this.noteToDeleteId();
    return (id && this.notes().find((n) => n.id === id)) || null;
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

  /** A note just placed: its window opens with the cursor in the title. */
  placed(id: string): void {
    this.placedNoteId.set(id);
    this.open(id);
  }

  /** GM: asks before deleting the note. */
  requestDelete(id: string): void {
    this.noteToDeleteId.set(id);
  }

  /** GM: publishes a note to the players, or hides it again, keeping what it says. */
  setRevealed(id: string, revealed: boolean): void {
    const note = this.notes().find((n) => n.id === id);
    if (note) {
      this.store.updateNote({
        noteId: id,
        title: note.title,
        playerText: note.playerText,
        gmText: note.gmText ?? '',
        revealed,
      });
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
    this.store.updateNote({ noteId: id, ...edit });
  }

  /** Sends the note's last change at once, rather than when the pause between sends is over. */
  protected flush(id: string): void {
    this.store.flushNoteUpdate(id);
  }

  /** A note was deleted, kept by the server under {@code undoId} for the page to offer to put back. */
  readonly deleted = output<{ undoId: string; label: string }>();

  protected delete(id: string): void {
    const title = this.notes()
      .find((n) => n.id === id)
      ?.title?.trim();
    const undoId = crypto.randomUUID();
    this.store.removeNote(id, undoId);
    this.deleted.emit({ undoId, label: title || 'The untitled note' });
    this.close(id);
  }

  protected confirmDelete(): void {
    const note = this.noteToDelete();
    this.noteToDeleteId.set(null);
    if (note) {
      this.delete(note.id);
    }
  }
}
