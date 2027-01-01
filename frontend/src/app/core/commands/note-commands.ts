import { inject, Injectable } from '@angular/core';
import { BoardState, withMap, withNotePosition } from '../board-state';
import { AddNoteCommand, Note, UpdateNoteCommand } from '../models';
import { UNNAMED_NOTE } from '../sent-texts';
import { BoardStore, EditOf, noteKey, UnsavedWhy } from '../board.store';

/** A note is sent at most this often, but always with the last change. */
const NOTE_THROTTLE_MS = 400;

/** What of a note is typed. */
export type NoteTexts = Partial<Pick<UpdateNoteCommand, 'title' | 'playerText' | 'gmText'>>;

/** What of a note a change may have. */
type NoteChange = Partial<Omit<UpdateNoteCommand, 'noteId'>>;

/**
 * GM: the notes (booklets) on the shown map. What is typed in them is saved once the GM pauses or leaves the field.
 */
@Injectable({ providedIn: 'root' })
export class NoteCommands {
  private readonly store = inject(BoardStore);

  /** Places a new booklet (optimistically, so it and its editor can appear at once) and tells the server. */
  addNote(command: AddNoteCommand): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const note: Note = {
      id: command.id,
      title: command.title,
      playerText: '',
      gmText: '',
      x: command.x,
      y: command.y,
      revealed: false,
    };
    this.updateNotes(mapId, (notes) => [...notes.filter((n) => n.id !== note.id), note]);
    this.store.sendToMap('note/add', command);
  }

  /**
   * Moves a note and relays it; {@code done} persists the position on the server. Like a token's (see
   * {@link TokenCommands.moveToken}), only where it is dropped goes into the {@link BoardStore.board}. It goes to
   * {@code mapId}, the shown map unless given.
   */
  moveNote(
    noteId: string,
    x: number,
    y: number,
    done: boolean,
    mapId = this.store.activeMap()?.id,
  ): void {
    if (!mapId) {
      return;
    }
    if (done) {
      this.store.updateBoard((board) => withNotePosition(board, mapId, noteId, x, y));
    }
    this.store.markLocalDrag(noteId, done);
    this.store.sendToMap('note/move', { noteId, x, y, done }, mapId);
  }

  /**
   * The GM types in a note: saved after a pause, or by {@link leaveNote} and {@link flushNoteUpdate}, on the map the
   * note is on even when another is shown by then. See {@link BoardStore.holdTyped}.
   */
  typeNote(noteId: string, texts: NoteTexts): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId) {
      this.store.holdTyped(this.keyOf(mapId, noteId), texts, this.editOf(mapId, noteId));
    }
  }

  /**
   * Changes a note's title, texts or reveal, the rest of it as it is, with what was typed in it. Shown here at once;
   * sent at most every {@link NOTE_THROTTLE_MS}, always ending with the last change.
   */
  updateNote(change: Pick<UpdateNoteCommand, 'noteId'> & NoteChange): void {
    const mapId = this.store.activeMap()?.id;
    const { noteId, ...edit } = change;
    if (mapId) {
      this.store.saveEdit(this.keyOf(mapId, noteId), edit, this.editOf(mapId, noteId));
    }
  }

  /** What the GM typed in a note of the shown map and could not be saved, as the board was away; they save or discard it themselves. */
  unsavedOf(noteId: string): NoteTexts | null {
    return this.store.unsavedOf(this.keyOf(this.store.activeMap()?.id, noteId));
  }

  /** What was typed in it that is not saved yet (see {@link BoardStore.heldOf}). */
  heldOf(noteId: string): NoteTexts | null {
    return this.store.heldOf(this.keyOf(this.store.activeMap()?.id, noteId));
  }

  unsavedWhy(noteId: string): UnsavedWhy {
    return this.store.unsavedWhy(this.keyOf(this.store.activeMap()?.id, noteId));
  }

  /** Whether it may be shown to the players from a list: not while they would get another text than was typed. */
  allSaved(noteId: string): boolean {
    return this.store.allSaved(this.keyOf(this.store.activeMap()?.id, noteId));
  }

  settleUnsaved(noteId: string, settled: 'save' | 'discard'): void {
    if (settled === 'save') {
      this.store.saveUnsaved(this.keyOf(this.store.activeMap()?.id, noteId));
    } else {
      this.store.discardUnsaved(this.keyOf(this.store.activeMap()?.id, noteId));
    }
  }

  private keyOf(mapId: string | undefined, noteId: string): string {
    return noteKey(mapId, noteId);
  }

  private editOf(mapId: string, noteId: string): EditOf<NoteChange> {
    const on = (board: BoardState) =>
      board.maps.find((m) => m.id === mapId)?.notes.find((n) => n.id === noteId);
    return {
      what: { kind: 'note', id: noteId, mapId },
      name: (note) => (note as Note).title.trim() || 'Untitled note',
      unnamed: () => UNNAMED_NOTE,
      on,
      save: (edit) => {
        const board = this.store.board();
        this.saveNote(mapId, board ? on(board) : undefined, edit);
      },
    };
  }

  private saveNote(mapId: string, note: Note | undefined, edit: NoteChange): void {
    if (!note) {
      return;
    }
    const changed = {
      title: note.title,
      playerText: note.playerText,
      gmText: note.gmText ?? '',
      revealed: note.revealed,
      ...edit,
    };
    this.updateNotes(mapId, (notes) =>
      notes.map((n) => (n.id === note.id ? { ...n, ...changed } : n)),
    );
    const command: UpdateNoteCommand = { noteId: note.id, ...changed };
    this.store.sendThrottled('note/update', command, mapId, {
      item: note.id,
      ms: NOTE_THROTTLE_MS,
    });
  }

  /**
   * Saves what was typed in a note on the shown map as its field is left. The pause between sends goes on, so that the
   * click that left the field (on the reveal, say) is not undone for a moment by the text coming back without it.
   */
  leaveNote(noteId: string): void {
    this.store.saveTyped(this.keyOf(this.store.activeMap()?.id, noteId));
  }

  /**
   * Saves what was typed in a note, and sends its last change, at once if they still wait, e.g. when the GM closes
   * the window. The next change goes out at once again.
   */
  flushNoteUpdate(noteId: string): void {
    this.store.flushThrottled((key) => key.endsWith(`/note/update/${noteId}`));
  }

  removeNote(noteId: string, undoId: string | null = null): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.flushNoteUpdate(noteId); // so it is not sent after the note is gone, and comes back with it on undo
    this.store.dropTyped(this.keyOf(mapId, noteId));
    this.updateNotes(mapId, (notes) => notes.filter((n) => n.id !== noteId));
    this.store.sendToMap('note/remove', { noteId, undoId });
  }

  private updateNotes(mapId: string, change: (notes: Note[]) => Note[]): void {
    this.store.updateBoard((board) =>
      withMap(board, mapId, (m) => ({ ...m, notes: change(m.notes) })),
    );
  }
}
