import { inject, Injectable } from '@angular/core';
import { withNotePosition } from '../board-state';
import { AddNoteCommand, Note, UpdateNoteCommand } from '../models';
import { BoardStore } from '../board.store';

/** A note being typed in is sent at most this often, but always with the last text. */
const NOTE_THROTTLE_MS = 400;

/**
 * GM: the notes (booklets) on the shown map, shown here at once and sent as the GM types.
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
      this.store.board.update((board) =>
        board ? withNotePosition(board, mapId, noteId, x, y) : board,
      );
    }
    this.store.markLocalDrag(noteId, done);
    this.store.sendToMap('note/move', { noteId, x, y, done }, mapId);
  }

  /**
   * Changes a note's title, texts or reveal. Shown here at once; sent at most every {@link NOTE_THROTTLE_MS} while the
   * GM types, always ending with the last text, to the map the note is on even when another map is shown meanwhile.
   */
  updateNote(command: UpdateNoteCommand): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.updateNotes(mapId, (notes) =>
      notes.map((n) =>
        n.id === command.noteId
          ? {
              ...n,
              title: command.title,
              playerText: command.playerText,
              gmText: command.gmText,
              revealed: command.revealed,
            }
          : n,
      ),
    );
    this.store.sendThrottled('note/update', command, mapId, {
      item: command.noteId,
      ms: NOTE_THROTTLE_MS,
    });
  }

  /**
   * Sends the last change of a note at once if it is still waiting for the pause between sends to end, e.g. when the
   * GM leaves or closes its window. The next change goes out at once again.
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
    this.updateNotes(mapId, (notes) => notes.filter((n) => n.id !== noteId));
    this.store.sendToMap('note/remove', { noteId, undoId });
  }

  private updateNotes(mapId: string, change: (notes: Note[]) => Note[]): void {
    this.store.board.update((board) =>
      board
        ? {
            ...board,
            maps: board.maps.map((m) => (m.id === mapId ? { ...m, notes: change(m.notes) } : m)),
          }
        : board,
    );
  }
}
