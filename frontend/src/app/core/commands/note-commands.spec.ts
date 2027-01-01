import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot, GM, SentCommand } from '../../../testing/board-session';
import { NoticeService } from '../../ui/notices';
import { BoardSnapshot, Note, UpdateNoteCommand } from '../models';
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

  it('saves what is typed after a pause of 10 s, the board left alone until then', async () => {
    const { store, sent, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    sent.length = 0;
    const before = store.board();

    notes.typeNote('n1', { title: 'Cry' });
    vi.advanceTimersByTime(9_000);
    notes.typeNote('n1', { title: 'Crypt' }); // starts the pause anew
    notes.typeNote('n1', { gmText: 'A ghoul.' });
    vi.advanceTimersByTime(9_000);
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

  it('keeps it hidden by the click that left the field, as the text comes back from before it', async () => {
    const { sent, event, shownMap } = await boardSession();
    const notes = TestBed.inject(NoteCommands);
    const before = shownMap().notes[0];
    sent.length = 0;

    notes.typeNote('n1', { gmText: 'A ghoul.' });
    notes.leaveNote('n1');
    notes.updateNote({ noteId: 'n1', revealed: false });
    event({
      type: 'NOTE_UPDATED',
      mapId: 'm1',
      note: { ...before, gmText: 'A ghoul.', revealed: true },
    });

    expect(shownMap().notes[0]).toMatchObject({ gmText: 'A ghoul.', revealed: false });
    vi.advanceTimersByTime(400);
    const updates = sent.filter((c) => c.destination === 'map/m1/note/update');
    expect(updates.map((c) => c.body)).toEqual([
      expect.objectContaining({ gmText: 'A ghoul.', revealed: true }),
      expect.objectContaining({ gmText: 'A ghoul.', revealed: false }),
    ]);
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

  describe('while the board is away', () => {
    const GONE = 'What you typed is not saved yet.';
    const updates = (sent: SentCommand[]) =>
      sent.filter((c) => c.destination === 'map/m1/note/update').map((c) => c.body);
    /** Whether the page asks before it is closed. */
    const asks = () => {
      TestBed.tick();
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    it('keeps what is typed, told once, and saves it when the board is loaded again', async () => {
      const { store, sent, shownMap, lose, reconnect } = await boardSession();
      const told = vi.spyOn(store, 'showError');
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.typeNote('n1', { gmText: 'A ghoul.' });
      expect(asks()).toBe(true);
      notes.flushNoteUpdate('n1');
      expect(shownMap().notes[0].gmText).toBe('A ghoul.'); // for the window opened again
      notes.typeNote('n1', { title: 'Tomb' });
      vi.advanceTimersByTime(10_000);
      expect(updates(sent)).toEqual([]);
      expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(GONE));
      expect(asks()).toBe(true);

      await reconnect();

      expect(updates(sent)).toEqual([
        expect.objectContaining({ noteId: 'n1', title: 'Tomb', gmText: 'A ghoul.' }),
      ]);
      expect(shownMap().notes[0]).toMatchObject({ title: 'Tomb', gmText: 'A ghoul.' });
      expect(asks()).toBe(false);
    });

    it('sends again what a connection that broke unnoticed may have lost, but nothing older', async () => {
      const { sent, reconnect, lose } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      notes.typeNote('n1', { title: 'Tomb' });
      notes.flushNoteUpdate('n1');
      vi.advanceTimersByTime(15_000);
      lose();
      vi.advanceTimersByTime(60_000);
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([expect.objectContaining({ title: 'Tomb' })]);

      vi.advanceTimersByTime(30_000);
      lose();
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([]);
    });

    /** The board as the server has it, with note n1 as another GM or a lost command left it. */
    const withNote = (fields: Partial<Note>) => {
      const board = campaignSnapshot();
      const [m1, ...others] = board.maps;
      return { ...board, maps: [{ ...m1, notes: [{ ...m1.notes[0], ...fields }] }, ...others] };
    };

    it('sends a note hidden on a broken connection as hidden, with the text typed after', async () => {
      const { sent, lose, reconnect } = await boardSession(); // the server has it revealed
      const notes = TestBed.inject(NoteCommands);
      notes.updateNote({ noteId: 'n1', revealed: false });
      vi.advanceTimersByTime(1000);
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      notes.flushNoteUpdate('n1');
      lose();
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([
        expect.objectContaining({ playerText: 'The butler did it.', revealed: false }),
      ]);
    });

    it('keeps a note hidden while the connection is down, as the text typed in it then', async () => {
      const { sent, lose, reconnect } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.updateNote({ noteId: 'n1', revealed: false });
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      await reconnect();
      vi.advanceTimersByTime(10_000);
      expect(updates(sent).every((c) => !(c as Note).revealed)).toBe(true);
      expect(updates(sent).at(-1)).toMatchObject({ playerText: 'The butler did it.' });
    });

    it('sends again neither what came back from the server nor what another GM wrote over', async () => {
      let board = withNote({});
      const { sent, lose, reconnect, event } = await boardSession({
        api: { board: () => of(board) },
      });
      const notes = TestBed.inject(NoteCommands);
      const n1 = board.maps[0].notes[0];
      notes.typeNote('n1', { title: 'Tomb', playerText: 'The butler did it.' });
      notes.flushNoteUpdate('n1');
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: { ...n1, title: 'Tomb' } });
      board = withNote({ playerText: 'Dark.' });
      lose();
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([]);
    });

    it('sends again once at most, as a text the server refuses would close each connection', async () => {
      const { sent, lose, reconnect } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      notes.typeNote('n1', { playerText: 'Long.' });
      notes.flushNoteUpdate('n1');
      sent.length = 0;
      for (let i = 0; i < 3; i++) {
        lose();
        await reconnect();
        vi.advanceTimersByTime(1000); // past the pause between sends
      }
      expect(updates(sent)).toHaveLength(1);
    });

    it('does not send a note as it was before the outage when the page is hidden during the load', async () => {
      let load: Observable<BoardSnapshot> = of(campaignSnapshot());
      const { sent, lose, reconnect } = await boardSession({ api: { board: () => load } });
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.typeNote('n1', { gmText: 'A ghoul.' });
      notes.flushNoteUpdate('n1');
      const loading = new Subject<BoardSnapshot>();
      load = loading;
      await reconnect();
      window.dispatchEvent(new Event('pagehide'));
      expect(updates(sent)).toEqual([]);

      loading.next(withNote({ revealed: false })); // another GM hid it meanwhile
      loading.complete();
      await vi.advanceTimersByTimeAsync(0);
      expect(updates(sent)).toEqual([
        expect.objectContaining({ gmText: 'A ghoul.', revealed: false }),
      ]);
    });

    it('keeps the text of the GM as the Player view is left and the page hidden before the load', async () => {
      let load: Observable<BoardSnapshot> = of(campaignSnapshot());
      const { store, sent } = await boardSession({ api: { board: () => load } });
      const notes = TestBed.inject(NoteCommands);
      store.setViewAsPlayers(true);
      await vi.advanceTimersByTimeAsync(0);
      load = new Subject();
      store.setViewAsPlayers(false);
      sent.length = 0;
      notes.typeNote('n1', { title: 'Tomb' });
      window.dispatchEvent(new Event('pagehide'));
      expect(updates(sent)).toEqual([]);
    });

    it('tells the GM to make a click again that could not be sent, and never makes it later', async () => {
      const { store, sent, lose, reconnect, shownMap } = await boardSession({
        api: { board: () => of(withNote({ revealed: false })) },
      });
      const notes = TestBed.inject(NoteCommands);
      const told = vi.spyOn(store, 'showError');
      notes.updateNote({ noteId: 'n1', revealed: true }); // sent, and perhaps hidden again by another GM
      vi.advanceTimersByTime(400);
      lose();
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([]);

      lose();
      notes.updateNote({ noteId: 'n1', revealed: true });
      expect(shownMap().notes[0].revealed).toBe(true);
      expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Make it again'));
      await reconnect();
      expect(updates(sent)).toEqual([]);
      expect(shownMap().notes[0].revealed).toBe(false);
    });

    it('hides a note at once while the board loads, but takes no other click until it is here', async () => {
      let load: Observable<BoardSnapshot> = of(campaignSnapshot());
      const { store, sent, lose, reconnect } = await boardSession({ api: { board: () => load } });
      const notes = TestBed.inject(NoteCommands);
      const told = vi.spyOn(store, 'showError');
      load = throwError(() => new Error('away'));
      lose();
      sent.length = 0;
      await reconnect();
      notes.updateNote({ noteId: 'n1', revealed: false });
      expect(updates(sent)).toEqual([expect.objectContaining({ revealed: false })]);

      notes.updateNote({ noteId: 'n1', revealed: true });
      vi.advanceTimersByTime(400);
      expect(updates(sent)).toHaveLength(1);
      expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('The board is loading'));
    });

    it.each([
      ['revealed meanwhile', false, { revealed: true }, false],
      ['hidden meanwhile', true, { revealed: false }, false],
      ['revealed all along', true, { revealed: true }, true],
    ])(
      'saves a text for the players in a note %s so that no more see it than the GM knew',
      async (_, before, after, revealed) => {
        let board = withNote({ revealed: before });
        const { store, sent, lose, reconnect } = await boardSession({
          api: { board: () => of(board) },
        });
        const told = vi.spyOn(store, 'showError');
        const notes = TestBed.inject(NoteCommands);
        lose();
        notes.typeNote('n1', { playerText: 'The butler did it.' });
        notes.leaveNote('n1');
        sent.length = 0;
        board = withNote(after);
        await reconnect();
        expect(updates(sent)).toEqual([
          expect.objectContaining({ playerText: 'The butler did it.', revealed }),
        ]);
        const hid = before !== after.revealed && after.revealed;
        expect(told.mock.calls.flat().some((m) => m.includes('hidden from the players'))).toBe(hid);
      },
    );

    it('saves a text only for the GM in a note another GM revealed, which stays so', async () => {
      let board = withNote({ revealed: false });
      const { sent, lose, reconnect } = await boardSession({ api: { board: () => of(board) } });
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.typeNote('n1', { gmText: 'A ghoul.' });
      notes.leaveNote('n1');
      board = withNote({ revealed: true });
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([
        expect.objectContaining({ gmText: 'A ghoul.', revealed: true }),
      ]);
    });

    it('does not save the text of one GM as another who enters in the same tab', async () => {
      const { store, sent, lose, reconnect } = await boardSession();
      lose();
      TestBed.inject(NoteCommands).typeNote('n1', { title: 'Tomb' });
      store.enter({ ...GM, participantId: 'p-other' });
      sent.length = 0;
      await reconnect();
      vi.advanceTimersByTime(10_000);
      expect(updates(sent)).toEqual([]);
    });

    it('does not send again what the server refused', async () => {
      const { sent, lose, reconnect, refuse } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      notes.updateNote({ noteId: 'n1', title: 'Tomb' });
      refuse('Too long');
      lose();
      sent.length = 0;
      await reconnect();
      expect(updates(sent)).toEqual([]);
    });

    it('lets go of what was typed in a note as it is deleted, and says when another GM deleted it', async () => {
      let load: Observable<BoardSnapshot> = of(campaignSnapshot());
      const { sent, lose, reconnect } = await boardSession({ api: { board: () => load } });
      const notes = TestBed.inject(NoteCommands);
      const told = vi.spyOn(TestBed.inject(NoticeService), 'error');
      const loading = new Subject<BoardSnapshot>();
      load = loading;
      lose();
      await reconnect();
      notes.typeNote('n1', { title: 'Tomb' });
      notes.removeNote('n1', 'u1');
      loading.next(campaignSnapshot());
      loading.complete();
      await vi.advanceTimersByTimeAsync(0);
      expect(sent.filter((c) => c.destination.includes('note')).map((c) => c.destination)).toEqual([
        'map/m1/note/remove',
      ]);
      expect(told).not.toHaveBeenCalled();

      load = of(campaignSnapshot());
      lose();
      notes.typeNote('gone', { title: 'Tomb' });
      notes.flushNoteUpdate('gone');
      await reconnect();
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('deleted meanwhile'));
    });

    it('saves a text still being typed as the board is loaded, and the rest after its pause', async () => {
      const { sent, reconnect, lose } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.typeNote('n1', { title: 'Tom' });
      await reconnect();
      expect(updates(sent)).toEqual([expect.objectContaining({ title: 'Tom' })]);
      notes.typeNote('n1', { title: 'Tomb' });
      vi.advanceTimersByTime(9000);
      expect(updates(sent)).toHaveLength(1);
      vi.advanceTimersByTime(1000);
      expect(updates(sent).at(-1)).toMatchObject({ title: 'Tomb' });
    });

    it('waits while the GM sees the board as the players, who have no text of the GM', async () => {
      const { store, sent, reconnect, lose } = await boardSession();
      const notes = TestBed.inject(NoteCommands);
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      store.setViewAsPlayers(true);
      await reconnect();
      expect(updates(sent)).toEqual([]);

      store.setViewAsPlayers(false);
      await Promise.resolve();
      expect(updates(sent)).toEqual([expect.objectContaining({ title: 'Tomb' })]);
    });

    it('lets go of it when the campaign is left, and says so', async () => {
      const { store, sent, lose, reconnect } = await boardSession();
      lose();
      const told = vi.spyOn(TestBed.inject(NoticeService), 'error');
      TestBed.inject(NoteCommands).typeNote('n1', { title: 'Tomb' });
      store.goHome();
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('was not saved'));
      expect(asks()).toBe(false);
      store.enter(GM);
      await reconnect();
      expect(updates(sent)).toEqual([]);
    });
  });
});
