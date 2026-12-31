import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { UpdateNoteCommand } from '../models';
import { NoteCommands } from './note-commands';

/** A change of note {@code noteId} to {@code title}. */
const update = (noteId: string, title: string): UpdateNoteCommand => ({
  noteId,
  title,
  playerText: 'Dark.',
  gmText: 'A ghoul.',
  revealed: true,
});

describe('NoteCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('adds a note at once, hidden from the players until revealed', async () => {
    const { last, shownMap } = await boardSession();

    TestBed.inject(NoteCommands).addNote({ id: 'n2', title: '', x: 140, y: 210 });

    expect(shownMap().notes.find((n) => n.id === 'n2')).toEqual({
      id: 'n2',
      title: '',
      playerText: '',
      gmText: '',
      x: 140,
      y: 210,
      revealed: false,
    });
    expect(last()).toEqual({
      destination: 'map/m1/note/add',
      body: { id: 'n2', title: '', x: 140, y: 210 },
    });
  });

  it('shows each change of a note at once, sending the first at once and then the last every 400 ms', async () => {
    const { sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);

    notes.updateNote(update('n1', 'C'));
    notes.updateNote(update('n1', 'Cr'));
    notes.updateNote(update('n1', 'Cry'));
    expect(shownMap().notes[0]).toMatchObject({ title: 'Cry', gmText: 'A ghoul.', revealed: true });
    expect(sent.map((c) => (c.body as UpdateNoteCommand).title)).toEqual(['C']);

    vi.advanceTimersByTime(400);
    expect(sent.map((c) => (c.body as UpdateNoteCommand).title)).toEqual(['C', 'Cry']);
  });

  it('holds back no note for a change of another one', async () => {
    const { sent } = await boardSession();
    const notes = TestBed.inject(NoteCommands);

    notes.addNote({ id: 'n2', title: '', x: 0, y: 0 });
    sent.length = 0;

    notes.updateNote(update('n1', 'A'));
    notes.updateNote(update('n2', 'B'));

    expect(sent.map((c) => (c.body as UpdateNoteCommand).noteId)).toEqual(['n1', 'n2']);
  });

  it('sends a change waiting at once when asked, and before the note is removed', async () => {
    const { sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    notes.updateNote(update('n1', 'A'));
    notes.updateNote(update('n1', 'AB'));

    notes.flushNoteUpdate('n1');
    notes.updateNote(update('n1', 'ABC'));
    notes.updateNote(update('n1', 'ABCD'));
    notes.removeNote('n1', 'u1');
    vi.advanceTimersByTime(1000);

    expect(sent.map((c) => [c.destination, (c.body as UpdateNoteCommand).title ?? null])).toEqual([
      ['map/m1/note/update', 'A'],
      ['map/m1/note/update', 'AB'],
      ['map/m1/note/update', 'ABC'],
      ['map/m1/note/update', 'ABCD'],
      ['map/m1/note/remove', null],
    ]);
    expect(sent.at(-1)?.body).toEqual({ noteId: 'n1', undoId: 'u1' });
    expect(shownMap().notes).toEqual([]);
  });

  it('puts only where a note ends up into the board', async () => {
    const { sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    const start = shownMap().notes[0];

    notes.moveNote('n1', 500, 500, false);
    expect(shownMap().notes[0]).toMatchObject({ x: start.x, y: start.y });
    notes.moveNote('n1', 560, 630, true);

    expect(shownMap().notes[0]).toMatchObject({ x: 560, y: 630 });
    expect(sent.at(-1)).toEqual({
      destination: 'map/m1/note/move',
      body: { noteId: 'n1', x: 560, y: 630, done: true },
    });
  });

  it('settles a drag on the map it was made on, after another map is shown', async () => {
    const { sent, store } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    store.selectMap('m2');

    notes.moveNote('n1', 560, 630, true, 'm1');

    const n1 = store.board()!.maps.find((m) => m.id === 'm1')!.notes[0];
    expect(n1).toMatchObject({ x: 560, y: 630 });
    expect(sent.at(-1)?.destination).toBe('map/m1/note/move');
  });

  it('saves what is typed after a pause of 30 s, the board left alone until then', async () => {
    const { store, sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    sent.length = 0;
    const before = store.board();

    notes.typeNote('n1', { title: 'Cry' });
    vi.advanceTimersByTime(29_000);
    notes.typeNote('n1', { title: 'Crypt' }); // starts the pause anew
    notes.typeNote('n1', { gmText: 'A ghoul.' });
    vi.advanceTimersByTime(29_000);
    expect(store.board()).toBe(before);
    expect(sent.filter((c) => c.destination.includes('note'))).toEqual([]);

    vi.advanceTimersByTime(1000);
    expect(shownMap().notes[0]).toMatchObject({ title: 'Crypt', gmText: 'A ghoul.' });
    const updates = sent.filter((c) => c.destination === 'map/m1/note/update');
    expect(updates.map((c) => c.body)).toEqual([
      expect.objectContaining({ noteId: 'n1', title: 'Crypt', gmText: 'A ghoul.' }),
    ]);
  });

  it('saves what was typed with another change of the note, and only once', async () => {
    const { sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);

    notes.typeNote('n1', { playerText: 'Dark.' });
    notes.updateNote({ noteId: 'n1', revealed: true });
    expect(shownMap().notes[0]).toMatchObject({ playerText: 'Dark.', revealed: true });

    vi.advanceTimersByTime(400);
    const count = sent.length;
    expect(sent.at(-1)!.body).toMatchObject({ playerText: 'Dark.', revealed: true });
    notes.flushNoteUpdate('n1');
    expect(sent).toHaveLength(count);
  });

  it.each([
    ['closed or loaded anew', () => window.dispatchEvent(new Event('pagehide'))],
    [
      'hidden',
      () => {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        hidden.mockRestore();
      },
    ],
  ])('saves what was typed as the page is %s', async (_, leave) => {
    const { shownMap } = await boardSession();
    TestBed.inject(NoteCommands).typeNote('n1', { title: 'Crypt' });

    leave();

    expect(shownMap().notes[0].title).toBe('Crypt');
  });

  it('saves what was typed before the GM sees the board as the players', async () => {
    const { store, sent } = await boardSession();
    TestBed.inject(NoteCommands).typeNote('n1', { gmText: 'A ghoul.' });
    sent.length = 0;

    store.setViewAsPlayers(true);

    expect(sent[0]).toMatchObject({
      destination: 'map/m1/note/update',
      body: { noteId: 'n1', gmText: 'A ghoul.' },
    });
  });

  it('lets go of what was typed in a note that is gone', async () => {
    const { sent } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    notes.typeNote('gone', { title: 'Crypt' });
    sent.length = 0;

    notes.flushNoteUpdate('gone');

    expect(sent).toEqual([]);
  });
});
