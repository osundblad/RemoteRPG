import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot, GM, SentCommand } from '../../../testing/board-session';
import { NoticeService } from '../../ui/notices';
import { withNotePosition } from '../board-state';
import { BoardSnapshot, Note, UpdateNoteCommand } from '../models';
import { NoteCommands, NoteTexts } from './note-commands';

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
    const updates = (sent: SentCommand[]) =>
      sent.filter((c) => c.destination === 'map/m1/note/update').map((c) => c.body);
    /** Whether the page asks before it is closed. */
    const asks = () => {
      TestBed.tick();
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };

    /** The board as the server has it, with note n1 as another GM left it. */
    const withNote = (fields: Partial<Note>): BoardSnapshot => {
      const board = campaignSnapshot();
      const [m1, ...others] = board.maps;
      return { ...board, maps: [{ ...m1, notes: [{ ...m1.notes[0], ...fields }] }, ...others] };
    };

    /** A GM's session whose board is the one given, until another is served. */
    async function away(first = campaignSnapshot()) {
      let load: Observable<BoardSnapshot> = of(first);
      const session = await boardSession({
        api: { board: () => load, me: () => throwError(() => new Error('401')) },
      });
      const told = vi.spyOn(TestBed.inject(NoticeService), 'error');
      return {
        ...session,
        told,
        notes: TestBed.inject(NoteCommands),
        serve: (next: Observable<BoardSnapshot>) => (load = next),
      };
    }

    it.each([
      ['as it is typed', (t: Awaited<ReturnType<typeof away>>) => t.lose(), () => undefined],
      ['typed just before', () => undefined, (t: Awaited<ReturnType<typeof away>>) => t.lose()],
    ])('never saves a text by itself that could not be saved, %s', async (_, before, after) => {
      const table = await away(withNote({ revealed: false }));
      const { notes, sent, told, reconnect, serve, shownMap } = table;
      before(table);
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      after(table);
      sent.length = 0;
      serve(of(withNote({ revealed: true }))); // another GM showed it meanwhile
      await reconnect();
      notes.typeNote('n1', { gmText: 'A ghoul.' });
      notes.leaveNote('n1');
      notes.flushNoteUpdate('n1');
      vi.advanceTimersByTime(20_000);

      expect(updates(sent)).toEqual([]);
      const texts = { playerText: 'The butler did it.', gmText: 'A ghoul.' };
      expect(notes.unsavedOf('n1')).toEqual(texts);
      expect(asks()).toBe(true);
      expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('is not saved'));

      notes.settleUnsaved('n1', 'save');
      expect(updates(sent)).toEqual([expect.objectContaining({ ...texts, revealed: true })]);
      expect(shownMap().notes[0]).toMatchObject(texts);
      expect(notes.unsavedOf('n1')).toBeNull();
      expect(asks()).toBe(false);
    });

    it('lets the GM hide the note without the text, then save that in it hidden', async () => {
      const { notes, sent, lose, reconnect } = await away(withNote({ playerText: 'Dark.' }));
      lose();
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      await reconnect();
      sent.length = 0;
      notes.updateNote({ noteId: 'n1', revealed: false });
      notes.settleUnsaved('n1', 'save');
      vi.advanceTimersByTime(400);
      expect(updates(sent)).toEqual([
        expect.objectContaining({ playerText: 'Dark.', revealed: false }),
        expect.objectContaining({ playerText: 'The butler did it.', revealed: false }),
      ]);
    });

    it('forgets it when the GM discards it, and saves what is typed next as ever', async () => {
      const { notes, sent, lose, reconnect } = await away();
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      await reconnect();
      notes.settleUnsaved('n1', 'discard');
      sent.length = 0;
      notes.typeNote('n1', { gmText: 'A ghoul.' });
      notes.leaveNote('n1');
      expect(updates(sent)).toEqual([
        expect.objectContaining({ title: 'Crypt', gmText: 'A ghoul.' }),
      ]);
    });

    it('saves it only once the board is loaded, also when a load fails', async () => {
      const { store, notes, sent, lose, reconnect, serve } = await away();
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      sent.length = 0;
      notes.settleUnsaved('n1', 'save');
      serve(throwError(() => new Error('away')));
      await reconnect();
      await vi.advanceTimersByTimeAsync(0);
      expect(store.maySaveTexts()).toBe(false);
      notes.settleUnsaved('n1', 'save');
      expect(updates(sent)).toEqual([]);

      serve(of(campaignSnapshot()));
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.maySaveTexts()).toBe(true);
      notes.settleUnsaved('n1', 'save');
      expect(updates(sent)).toEqual([expect.objectContaining({ title: 'Tomb' })]);
    });

    /** Types in note n1 and leaves it, as the connection is dead without the page knowing. */
    async function typedInSilence(texts: NoteTexts = { playerText: 'The butler did it.' }) {
      const table = await away(withNote({ playerText: 'A body.' }));
      table.notes.typeNote('n1', texts);
      table.notes.leaveNote('n1');
      const lost = vi.fn();
      table.store.lostTexts.subscribe(lost);
      table.lose();
      table.sent.length = 0;
      return { ...table, lost };
    }

    it('has the GM save a text that the connection lost, and sends nothing of it before', async () => {
      const { store, notes, sent, lost, reconnect } = await typedInSilence();
      await reconnect();
      vi.advanceTimersByTime(20_000);
      expect(updates(sent)).toEqual([]);
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'The butler did it.' });
      expect(notes.unsavedWhy('n1')).toBe('lost');
      expect([...store.unsavedIds()]).toEqual(['n1']);
      expect(lost).toHaveBeenCalledExactlyOnceWith([
        { kind: 'note', id: 'n1', mapId: 'm1', name: 'Crypt' },
      ]);
      expect(asks()).toBe(true);

      notes.settleUnsaved('n1', 'save');
      expect(updates(sent)).toEqual([
        expect.objectContaining({ playerText: 'The butler did it.' }),
      ]);
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('says nothing of a text that arrived before the connection was lost', async () => {
      const { notes, lost, serve, reconnect } = await typedInSilence({ title: ' Tomb ' });
      serve(of(withNote({ title: 'Tomb' }))); // as the server tidies it
      await reconnect();
      expect(notes.unsavedOf('n1')).toBeNull();
      expect(lost).not.toHaveBeenCalled();
    });

    it('says nothing of a text heard back, whatever another GM makes of it after that', async () => {
      const { notes, event, lose, serve, reconnect } = await away();
      notes.typeNote('n1', { title: 'Tomb' });
      notes.leaveNote('n1');
      const heard = withNote({ title: 'Tomb' }).maps[0].notes[0];
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: heard });
      lose();
      serve(of(withNote({ title: 'Vault' })));
      await reconnect();
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('tells when another text took the place of the one before', async () => {
      const { notes, serve, reconnect } = await typedInSilence();
      serve(of(withNote({ playerText: 'Two bodies.' })));
      await reconnect();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'The butler did it.' });
      expect(notes.unsavedWhy('n1')).toBe('changed');
    });

    it('keeps what was typed last, over what was lost before it', async () => {
      const { notes, reconnect } = await typedInSilence({ playerText: 'The', gmText: 'Lies' });
      notes.typeNote('n1', { playerText: 'The butler' });
      await reconnect();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'The butler', gmText: 'Lies' });
    });

    it('takes back that a text was lost when it was only late', async () => {
      const { notes, event, reconnect } = await typedInSilence();
      await reconnect();
      const late = withNote({ playerText: 'The butler did it.' }).maps[0].notes[0];
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: late });
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('keeps a late text as not saved until the board has it, as the window is filled from that', async () => {
      const { store, notes, event, serve, refuse, reconnect } = await typedInSilence();
      await reconnect();
      const loading = new Subject<BoardSnapshot>();
      serve(loading);
      refuse('No'); // loads the board again
      const late = withNote({ playerText: 'The butler did it.' });
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: late.maps[0].notes[0] });
      TestBed.tick();
      expect(notes.unsavedOf('n1')).not.toBeNull();
      loading.next(late);
      loading.complete();
      await vi.advanceTimersByTimeAsync(0);
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toBeNull();
      expect(store.activeMap()!.notes[0].playerText).toBe('The butler did it.');
    });

    it.each([
      ['lost', typedInSilence],
      [
        'typed while away',
        async () => {
          const table = await away(withNote({ playerText: 'A body.' }));
          table.lose();
          table.notes.typeNote('n1', { playerText: 'The butler did it.' });
          return table;
        },
      ],
    ])('tells when another GM changes the text after it was %s', async (_, begin) => {
      const { notes, event, reconnect, serve } = await begin();
      serve(of(withNote({ playerText: 'A body.' })));
      await reconnect();
      expect(notes.unsavedWhy('n1')).not.toBe('changed');
      const theirs = withNote({ playerText: 'Two bodies.' }).maps[0].notes[0];
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: theirs });
      expect(notes.unsavedWhy('n1')).toBe('changed');
    });

    it('tells when another GM changed the text while it was typed', async () => {
      const { notes, event, lose, reconnect, serve } = await away(withNote({ gmText: 'A' }));
      notes.typeNote('n1', { gmText: 'AB' });
      const theirs = withNote({ gmText: 'Theirs' });
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: theirs.maps[0].notes[0] });
      notes.leaveNote('n1');
      lose();
      serve(of(theirs));
      await reconnect();
      expect(notes.unsavedWhy('n1')).toBe('changed');
    });

    it('still has the GM save what is typed through the text that is saved', async () => {
      const { store, notes, sent, serve, reconnect } = await typedInSilence();
      serve(of(withNote({ playerText: '', revealed: true })));
      await reconnect();
      TestBed.tick();
      for (const playerText of ['', 'Secret']) {
        notes.typeNote('n1', { playerText });
        store.updateBoard((board) => withNotePosition(board, 'm1', 'other', 1, 1)); // play goes on
        TestBed.tick();
      }
      notes.leaveNote('n1');
      vi.advanceTimersByTime(20_000);
      expect(updates(sent)).toEqual([]);
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'Secret' });
    });

    it('still has the GM save it when the note is moved as the text is like the saved one', async () => {
      const { store, notes, serve, reconnect } = await typedInSilence();
      serve(of(withNote({ playerText: '' })));
      await reconnect();
      TestBed.tick();
      notes.typeNote('n1', { playerText: '' });
      store.updateBoard((board) => withNotePosition(board, 'm1', 'n1', 1, 1));
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: '' });
    });

    it('says when a text the GM discarded was saved after all', async () => {
      const { store, notes, event, reconnect } = await typedInSilence();
      const said = vi.fn();
      store.lateTexts.subscribe(said);
      await reconnect();
      notes.settleUnsaved('n1', 'discard');
      const late = withNote({ playerText: 'The butler did it.' }).maps[0].notes[0];
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: late });
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: late });
      const note = { kind: 'note', id: 'n1', mapId: 'm1', name: 'Crypt' };
      expect(said).toHaveBeenCalledExactlyOnceWith(note);
    });

    it.each([{ gmText: 'Y' }, { playerText: 'XY' }])(
      'says so too when the GM typed on before discarding: %j',
      async (since) => {
        const { store, notes, event, refuse } = await away(withNote({ playerText: 'A body.' }));
        const said = vi.fn();
        store.lateTexts.subscribe(said);
        notes.typeNote('n1', { playerText: 'X' });
        notes.leaveNote('n1');
        notes.typeNote('n1', since);
        refuse('A token cannot go there');
        await vi.advanceTimersByTimeAsync(0);
        notes.settleUnsaved('n1', 'discard');
        const late = withNote({ playerText: 'X' }).maps[0].notes[0];
        event({ type: 'NOTE_UPDATED', mapId: 'm1', note: late });
        expect(said).toHaveBeenCalledOnce();
      },
    );

    it('lets go of a name that was only late, as the server tidied it', async () => {
      const { notes, event, refuse } = await away();
      notes.typeNote('n1', { title: '' });
      notes.leaveNote('n1');
      refuse('A token cannot go there');
      await vi.advanceTimersByTimeAsync(0);
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toEqual({ title: '' });
      const [note] = withNote({ title: 'Note' }).maps[0].notes;
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note });
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('says when what a refused text was in is gone', async () => {
      const { notes, refuse, serve, told } = await away();
      notes.typeNote('n1', { playerText: 'X' });
      notes.leaveNote('n1');
      const board = withNote({});
      serve(of({ ...board, maps: [{ ...board.maps[0], notes: [] }, board.maps[1]] }));
      refuse('Note not found');
      await vi.advanceTimersByTimeAsync(0);
      expect(told).toHaveBeenCalledWith(expect.stringContaining('no longer there'));
    });

    it('gives way to the name another GM gave it while this one had it empty', async () => {
      const { notes, sent, event } = await away(withNote({ title: 'Crypt' }));
      notes.typeNote('n1', { title: '', gmText: 'A ghoul.' });
      const [note] = withNote({ title: 'Theirs' }).maps[0].notes;
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note });
      sent.length = 0;
      notes.leaveNote('n1');
      expect(updates(sent)).toEqual([
        expect.objectContaining({ title: 'Theirs', gmText: 'A ghoul.' }),
      ]);
      vi.advanceTimersByTime(1000);
      sent.length = 0;
      notes.typeNote('n1', { title: '' }); // nobody named it since: it is to have none
      notes.leaveNote('n1');
      expect(updates(sent)).toEqual([expect.objectContaining({ title: '' })]);
    });

    it('stays empty when only an older name of this GM came back', async () => {
      const { notes, sent, event } = await away(withNote({ title: 'Crypt' }));
      for (const title of ['A', 'B', '']) {
        notes.typeNote('n1', { title });
        if (title) {
          notes.leaveNote('n1');
          vi.advanceTimersByTime(1000);
        }
      }
      const [note] = withNote({ title: 'A' }).maps[0].notes;
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note });
      sent.length = 0;
      notes.leaveNote('n1');
      expect(updates(sent)).toEqual([expect.objectContaining({ title: '' })]);
    });

    it('tells of the text of a note whose deletion was lost too, and of none that is deleted', async () => {
      const { notes, reconnect, lose, serve, told } = await away(withNote({ playerText: 'A' }));
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      notes.removeNote('n1'); // neither arrives
      lose();
      await reconnect();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'The butler did it.' });
      notes.removeNote('n1');
      told.mockClear();
      const without = withNote({});
      serve(of({ ...without, maps: [{ ...without.maps[0], notes: [] }, without.maps[1]] }));
      lose();
      await reconnect();
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toBeNull();
      expect(told).not.toHaveBeenCalled();
    });

    it('takes no click on a board from before the connection dropped', async () => {
      const { notes, sent, lose, reconnect, serve } = await away(withNote({ playerText: 'Old' }));
      lose();
      const loading = new Subject<BoardSnapshot>();
      serve(loading);
      await reconnect();
      sent.length = 0;
      notes.updateNote({ noteId: 'n1', revealed: true });
      expect(updates(sent)).toEqual([]);
      loading.next(withNote({ playerText: 'Theirs' }));
      loading.complete();
      await vi.advanceTimersByTimeAsync(0);
      notes.updateNote({ noteId: 'n1', revealed: true });
      expect(updates(sent)).toEqual([
        expect.objectContaining({ playerText: 'Theirs', revealed: true }),
      ]);
    });

    it('says that a text may be lost as the GM leaves before the board of the GM was here', async () => {
      const { store, told, reconnect } = await typedInSilence();
      store.setViewAsPlayers(true);
      await reconnect();
      told.mockClear();
      store.goHome();
      expect(told).toHaveBeenCalledWith(expect.stringContaining('was not saved'));
    });

    it('holds what is typed until the server has it', async () => {
      const { notes, event } = await away();
      const gmText = 'A ghoul.';
      notes.typeNote('n1', { gmText });
      expect(notes.heldOf('n1')).toEqual({ gmText });
      notes.leaveNote('n1');
      expect(notes.heldOf('n1')).toEqual({ gmText });
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: withNote({ gmText }).maps[0].notes[0] });
      expect(notes.heldOf('n1')).toBeNull();
    });

    it('tells when another GM changes what was being typed as another text was refused', async () => {
      const { notes, event, refuse } = await away(withNote({ gmText: 'A' }));
      notes.typeNote('n1', { playerText: 'Too long' });
      notes.leaveNote('n1');
      notes.typeNote('n1', { gmText: 'AB' });
      refuse('Note text is too long');
      await vi.advanceTimersByTimeAsync(0);
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'Too long', gmText: 'AB' });
      expect(notes.unsavedWhy('n1')).toBe('refused');
      const [theirs] = withNote({ gmText: 'Theirs' }).maps[0].notes;
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: theirs });
      expect(notes.unsavedWhy('n1')).toBe('changed');
    });

    it('takes back that a text was refused when something else was, and the text only late', async () => {
      const { notes, event, refuse } = await away(withNote({ playerText: 'A body.' }));
      const playerText = 'The butler did it.';
      notes.typeNote('n1', { playerText });
      notes.leaveNote('n1');
      refuse('A token cannot go there');
      await vi.advanceTimersByTimeAsync(0);
      TestBed.tick();
      expect(notes.unsavedWhy('n1')).toBe('refused');
      event({ type: 'NOTE_UPDATED', mapId: 'm1', note: withNote({ playerText }).maps[0].notes[0] });
      TestBed.tick();
      expect(notes.unsavedOf('n1')).toBeNull();
      expect(notes.heldOf('n1')).toBeNull();
    });

    it('finds a lost text though something was refused just before the connection dropped', async () => {
      const { notes, refuse, lose, reconnect, serve } = await away();
      notes.typeNote('n1', { playerText: 'The butler did it.' });
      notes.leaveNote('n1');
      serve(new Subject<BoardSnapshot>());
      refuse('No');
      lose();
      serve(of(withNote({})));
      await reconnect();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'The butler did it.' });
    });

    it('finds a lost text though a command was refused before the board of the GM was here', async () => {
      const { store, notes, refuse, reconnect } = await typedInSilence();
      store.setViewAsPlayers(true);
      await reconnect();
      refuse('No');
      await vi.advanceTimersByTimeAsync(0);
      store.setViewAsPlayers(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(notes.unsavedWhy('n1')).toBe('lost');
    });

    it('has the GM save or discard a text the server refused, and does not tell it is lost when the connection drops later', async () => {
      const { notes, refuse, lose, reconnect } = await away();
      notes.typeNote('n1', { playerText: 'Too long' });
      notes.leaveNote('n1');
      refuse('Note text is too long');
      await vi.advanceTimersByTimeAsync(0);
      lose();
      await reconnect();
      expect(notes.unsavedOf('n1')).toEqual({ playerText: 'Too long' });
      expect(notes.unsavedWhy('n1')).toBe('refused');
    });

    it('finds a lost text once the GM is back from the Player view', async () => {
      const { store, notes, reconnect } = await typedInSilence();
      store.setViewAsPlayers(true);
      await reconnect();
      expect(notes.unsavedOf('n1')).toBeNull();
      store.setViewAsPlayers(false);
      await vi.advanceTimersByTimeAsync(0);
      expect(notes.unsavedWhy('n1')).toBe('lost');
    });

    it('tells when the note of a text that may be lost is gone', async () => {
      const { notes, told, serve, lost, reconnect } = await typedInSilence();
      const board = campaignSnapshot();
      serve(of({ ...board, maps: board.maps.map((m) => ({ ...m, notes: [] })) }));
      await reconnect();
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('no longer there'));
      expect(lost).not.toHaveBeenCalled();
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('keeps what is typed as the Player view is left until the board of the GM is here', async () => {
      const { store, notes, sent, serve } = await away();
      store.setViewAsPlayers(true);
      await vi.advanceTimersByTimeAsync(0);
      serve(new Subject());
      store.setViewAsPlayers(false);
      sent.length = 0;
      notes.typeNote('n1', { title: 'Tomb' });
      window.dispatchEvent(new Event('pagehide'));
      expect(updates(sent)).toEqual([]);
      expect(notes.unsavedOf('n1')).toEqual({ title: 'Tomb' });
    });

    it('takes no click until the board of the GM is here, as the players have no text of the GM', async () => {
      const { store, notes, sent, told, serve } = await away();
      serve(of(withNote({ gmText: undefined })));
      store.setViewAsPlayers(true);
      await vi.advanceTimersByTimeAsync(0);
      const loading = new Subject<BoardSnapshot>();
      serve(loading);
      store.setViewAsPlayers(false);
      sent.length = 0;
      notes.updateNote({ noteId: 'n1', revealed: false });
      vi.advanceTimersByTime(400);
      expect(updates(sent)).toEqual([]);
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('The board is loading'));

      loading.next(withNote({ gmText: 'A ghoul.' }));
      loading.complete();
      await vi.advanceTimersByTimeAsync(0);
      notes.updateNote({ noteId: 'n1', revealed: false });
      expect(updates(sent)).toEqual([expect.objectContaining({ gmText: 'A ghoul.' })]);
    });

    it('tells of a text not saved yet whose note another GM deleted, or whose GM was let go', async () => {
      const { store, notes, told, event, turnAway } = await away();
      notes.typeNote('n1', { title: 'Tomb' });
      event({ type: 'NOTE_REMOVED', mapId: 'm1', noteId: 'n1' });
      notes.leaveNote('n1');
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('deleted meanwhile'));

      store.updateBoard(() => campaignSnapshot());
      notes.typeNote('n1', { title: 'Tomb' });
      turnAway('You are no longer in this campaign');
      await vi.advanceTimersByTimeAsync(0);
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('was not saved'));
    });

    it('lets go of it as the note is deleted, and says so when another GM did', async () => {
      const { store, notes, told, lose, reconnect, event } = await away();
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      await reconnect();
      TestBed.tick();
      expect(notes.unsavedOf('n1')).not.toBeNull();
      told.mockClear();
      event({ type: 'NOTE_REMOVED', mapId: 'm1', noteId: 'n1' });
      TestBed.tick();
      expect(told).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('deleted meanwhile'));
      expect(notes.unsavedOf('n1')).toBeNull();

      store.updateBoard(() => campaignSnapshot());
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      await reconnect();
      told.mockClear();
      notes.removeNote('n1', 'u1');
      TestBed.tick();
      expect(told).not.toHaveBeenCalled();
      expect(asks()).toBe(false);
    });

    it('does not keep the text of one GM for another who enters in the same tab', async () => {
      const { store, notes, lose } = await away();
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      store.enter({ ...GM, participantId: 'p-other' });
      expect(notes.unsavedOf('n1')).toBeNull();
    });

    it('lets go of it when the campaign is left, and says so', async () => {
      const { store, notes, told, lose } = await away();
      lose();
      notes.typeNote('n1', { title: 'Tomb' });
      store.goHome();
      expect(told).toHaveBeenLastCalledWith(expect.stringContaining('was not saved'));
      expect(asks()).toBe(false);
    });
  });
});
