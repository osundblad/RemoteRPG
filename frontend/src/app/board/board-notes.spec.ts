import { TestBed } from '@angular/core/testing';
import { provideBoardStore } from '../../testing/board-store';
import { By } from '@angular/platform-browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Note } from '../core/models';
import { BoardNotes } from './board-notes';
import { NoteWindow } from './note-window';

const note = (id: string, title: string, revealed = false): Note => ({
  id,
  title,
  playerText: 'for players',
  gmText: 'for the GM',
  x: 0,
  y: 0,
  revealed,
});

describe('BoardNotes', () => {
  let updateNote: ReturnType<typeof vi.fn>;
  let removeNote: ReturnType<typeof vi.fn>;
  let flushNoteUpdate: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    updateNote = vi.fn();
    removeNote = vi.fn();
    flushNoteUpdate = vi.fn();
  });

  function create(notes: Note[] = [note('a', 'Altar'), note('b', 'Bridge', true)]) {
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ updateNote, removeNote, flushNoteUpdate })],
    });
    const fixture = TestBed.createComponent(BoardNotes);
    fixture.componentRef.setInput('notes', notes);
    fixture.componentRef.setInput('mapId', 'm1');
    fixture.componentRef.setInput('isGm', true);
    fixture.detectChanges();
    const notesOf = fixture.componentInstance;
    const windows = () => {
      fixture.detectChanges();
      return fixture.debugElement
        .queryAll(By.directive(NoteWindow))
        .map((d) => d.componentInstance as NoteWindow);
    };
    const root = fixture.nativeElement as HTMLElement;
    return { fixture, notesOf, windows, root };
  }

  it('opens a window per note, once, the last used on top', () => {
    const { notesOf, windows } = create();
    notesOf.open('a');
    notesOf.open('b');
    notesOf.open('a');

    const open = windows();
    expect(open.map((w) => w.note().id)).toEqual(['a', 'b']);
    expect(open[0].zIndex()).toBeGreaterThan(open[1].zIndex());
    expect(open[1].startX()).toBeGreaterThan(open[0].startX());

    open[1].focused.emit();
    const [a, b] = windows();
    expect(b.zIndex()).toBeGreaterThan(a.zIndex());
  });

  it('opens a placed note with the cursor in its title', () => {
    const { notesOf, windows } = create();
    notesOf.placed('b');
    notesOf.open('a');

    expect(windows().map((w) => [w.note().id, w.focusTitle()])).toEqual([
      ['b', true],
      ['a', false],
    ]);
  });

  it('closes every window when the map changes, and drops those of notes that are gone', () => {
    const { fixture, notesOf, windows } = create();
    notesOf.open('a');
    notesOf.open('b');
    fixture.componentRef.setInput('notes', [note('a', 'Altar')]);
    expect(windows().map((w) => w.note().id)).toEqual(['a']);

    fixture.componentRef.setInput('mapId', 'm2');
    expect(windows()).toEqual([]);
  });

  it('saves what a window changes, and deletes from it at once', () => {
    const { fixture, notesOf, windows } = create();
    const deleted: { undoId: string; label: string; again: (undoId: string) => void }[] = [];
    fixture.componentInstance.deleted.subscribe((d) => deleted.push(d));
    notesOf.open('a');
    const [a] = windows();

    a.changed.emit({ title: 'Altar of bones', playerText: 'p', gmText: 'g', revealed: true });
    expect(updateNote).toHaveBeenCalledWith({
      noteId: 'a',
      title: 'Altar of bones',
      playerText: 'p',
      gmText: 'g',
      revealed: true,
    });

    a.deleteRequested.emit();
    expect(removeNote).toHaveBeenCalledWith('a', expect.any(String));
    expect(deleted).toEqual([
      { undoId: removeNote.mock.calls[0][1], label: 'Altar', again: expect.any(Function) },
    ]);
    expect(windows()).toEqual([]);
  });

  it('has a change still waiting to be sent go at once when the GM leaves a window, closes it or changes map', () => {
    const { fixture, notesOf, windows, root } = create();
    notesOf.open('a');
    notesOf.open('b');
    windows();
    root
      .querySelector('app-note-window textarea')!
      .dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(flushNoteUpdate.mock.calls).toEqual([['a']]);

    windows()[0].closed.emit();
    expect(flushNoteUpdate.mock.calls).toEqual([['a'], ['a']]);

    fixture.componentRef.setInput('mapId', 'm2');
    expect(windows()).toEqual([]);
    expect(flushNoteUpdate.mock.calls).toEqual([['a'], ['a'], ['b']]);
  });

  it('deletes a note from the list at once, under an undo id the page is told of, and closes its window', () => {
    const { fixture, notesOf, root, windows } = create([note('a', 'Altar'), note('b', '  ')]);
    const deleted: { undoId: string; label: string; again: (undoId: string) => void }[] = [];
    fixture.componentInstance.deleted.subscribe((d) => deleted.push(d));
    notesOf.open('a');
    windows();

    notesOf.delete('a');
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(removeNote).toHaveBeenCalledWith('a', expect.any(String));
    // What was still waiting to be sent goes first, so the note comes back on undo as it was last typed.
    expect(flushNoteUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      removeNote.mock.invocationCallOrder[0],
    );
    expect(deleted).toEqual([
      { undoId: removeNote.mock.calls[0][1], label: 'Altar', again: expect.any(Function) },
    ]);
    expect(windows()).toEqual([]);

    notesOf.delete('b');
    expect(deleted[1].label).toBe('Untitled note');
    expect(deleted[1].undoId).not.toBe(deleted[0].undoId);

    notesOf.delete('gone');
    expect(removeNote).toHaveBeenCalledTimes(2);

    deleted[0].again('again'); // redone
    expect(removeNote).toHaveBeenLastCalledWith('a', 'again');
  });

  it('reveals and hides a note keeping what it says', () => {
    const { notesOf } = create();
    notesOf.setRevealed('a', true);
    notesOf.setRevealed('missing', true);

    expect(updateNote).toHaveBeenCalledTimes(1);
    expect(updateNote).toHaveBeenCalledWith({
      noteId: 'a',
      title: 'Altar',
      playerText: 'for players',
      gmText: 'for the GM',
      revealed: true,
    });
  });
});
