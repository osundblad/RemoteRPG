import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot, SentCommand } from '../../../testing/board-session';
import { travelMap, travelSite } from '../../../testing/travel-map';
import { BoardSnapshot, Note, TravelSite, UpdateNoteCommand } from '../models';
import { NoteCommands } from './note-commands';
import { TravelCommands } from './travel-commands';

const SECRET = 'Draft: the butler did it.';

/** The campaign with these fields on note n1 of map m1, and these on the map. */
const withNote = (fields: Partial<Note>, map: object = {}): BoardSnapshot => {
  const board = campaignSnapshot();
  const [m1, ...others] = board.maps;
  return {
    ...board,
    maps: [{ ...m1, ...map, notes: [{ ...m1.notes[0], ...fields }] }, ...others],
  } as BoardSnapshot;
};

const n1 = (fields: Partial<Note>): Note => ({ ...campaignSnapshot().maps[0].notes[0], ...fields });

/** A GM's session whose board is what {@code load} says at the time. */
async function table(first: BoardSnapshot) {
  let load: Observable<BoardSnapshot> = of(first);
  const session = await boardSession({ api: { board: () => load } });
  return {
    ...session,
    serve: (board: BoardSnapshot) => {
      load = of(board);
    },
    fail: () => {
      load = throwError(() => new Error('away'));
    },
    hold: () => {
      const held = new Subject<BoardSnapshot>();
      load = held;
      return held;
    },
  };
}

/** The changes of note n1 sent that give the players the text. */
const published = (sent: SentCommand[]) =>
  sent
    .filter((c) => c.destination === 'map/m1/note/update')
    .map((c) => c.body as UpdateNoteCommand)
    .filter((c) => c.revealed && c.playerText === SECRET);

const settle = () => vi.advanceTimersByTimeAsync(1000);

describe('Texts typed while the board is away', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('hides a note revealed meanwhile along with its text', async () => {
    const { sent, lose, reconnect, serve } = await table(withNote({ revealed: false }));
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { playerText: SECRET });
    notes.leaveNote('n1');
    serve(withNote({ revealed: true }));
    await reconnect();
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('hides it also when the connection is lost once more before the board is here', async () => {
    const { sent, lose, reconnect, serve, hold } = await table(withNote({ revealed: false }));
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { playerText: SECRET });
    notes.leaveNote('n1');
    const loading = hold();
    await reconnect();
    lose();
    loading.next(withNote({ revealed: true })); // the answer comes, the socket is gone again
    loading.complete();
    await vi.advanceTimersByTimeAsync(0);
    serve(withNote({ revealed: true }));
    await reconnect();
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('hides it also when the first load fails, and the reveal comes as an event before the next', async () => {
    const { sent, lose, reconnect, serve, fail, event } = await table(
      withNote({ revealed: false }),
    );
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { playerText: SECRET });
    notes.leaveNote('n1');
    fail();
    await reconnect();
    await vi.advanceTimersByTimeAsync(0);
    event({ type: 'NOTE_UPDATED', mapId: 'm1', note: n1({ revealed: true }) });
    serve(withNote({ revealed: true }));
    await vi.advanceTimersByTimeAsync(3000); // the load is tried again after 1 s
    expect(published(sent)).toEqual([]);
  });

  it('hides it also when the text was lost as the GM went to the Player view', async () => {
    const { store, sent, lose, reconnect, serve } = await table(withNote({ revealed: false }));
    const notes = TestBed.inject(NoteCommands);
    notes.typeNote('n1', { playerText: SECRET });
    store.setViewAsPlayers(true); // sends it, on a connection that is broken already
    await vi.advanceTimersByTimeAsync(0);
    lose();
    serve(withNote({ revealed: true })); // another GM showed the note as it was, without the text
    await reconnect();
    await settle();
    sent.length = 0;
    store.setViewAsPlayers(false);
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('hides it also when the text was lost on a connection that broke unnoticed', async () => {
    const { sent, lose, reconnect, serve } = await table(withNote({ revealed: false }));
    const notes = TestBed.inject(NoteCommands);
    notes.typeNote('n1', { playerText: SECRET });
    notes.flushNoteUpdate('n1');
    lose();
    serve(withNote({ revealed: true }));
    sent.length = 0;
    await reconnect();
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('does not send a text again that came back while in the Player view', async () => {
    const { store, sent, lose, reconnect, event } = await table(withNote({ revealed: true }));
    const notes = TestBed.inject(NoteCommands);
    notes.typeNote('n1', { playerText: SECRET });
    store.setViewAsPlayers(true);
    await vi.advanceTimersByTimeAsync(0);
    event({ type: 'NOTE_UPDATED', mapId: 'm1', note: n1({ revealed: true, playerText: SECRET }) });
    event({ type: 'NOTE_UPDATED', mapId: 'm1', note: n1({ revealed: true }) }); // another GM took it out
    lose();
    await reconnect();
    await settle();
    sent.length = 0;
    store.setViewAsPlayers(false);
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('hides a revealed note whose hidden map was shown meanwhile', async () => {
    const { sent, lose, reconnect, serve } = await table(
      withNote({ revealed: true }, { revealed: false }),
    );
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { playerText: SECRET });
    notes.leaveNote('n1');
    serve(withNote({ revealed: true }, { revealed: true }));
    await reconnect();
    await settle();
    expect(published(sent)).toEqual([]);
  });

  it('hides a site whose hex was explored meanwhile', async () => {
    const land = (explored: number) =>
      withNote(
        {},
        {
          gridShape: 'HEX_FLAT',
          travel: {
            ...travelMap(),
            sites: [travelSite({ hidden: false })],
            explored: btoa(String.fromCharCode(explored, 0, 0, 0, 0, 0)),
          },
        },
      );
    const { sent, lose, reconnect, serve } = await table(land(0));
    const travel = TestBed.inject(TravelCommands);
    lose();
    travel.typeSite('m1', 'weis', { playerText: SECRET });
    travel.flushSite('weis');
    serve(land(1)); // hex 0, where the site is
    await reconnect();
    await settle();
    const text = sent.findIndex(
      (c) => c.destination === 'map/m1/travel/site' && (c.body as TravelSite).playerText === SECRET,
    );
    const hide = sent.findIndex((c) => c.destination === 'map/m1/travel/site/hidden');
    expect(text === -1 || (hide !== -1 && hide < text)).toBe(true);
  });

  it('leaves a note revealed that the GM typed on in as the board was back', async () => {
    const { sent, lose, reconnect, event } = await table(withNote({ revealed: false }));
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { playerText: 'Dark' });
    await reconnect(); // still hidden; the GM types on
    vi.advanceTimersByTime(9000);
    notes.typeNote('n1', { playerText: 'Dark.' });
    event({ type: 'NOTE_UPDATED', mapId: 'm1', note: n1({ revealed: true }) });
    notes.typeNote('n1', { playerText: 'Dark. Cold.' });
    sent.length = 0;
    notes.leaveNote('n1');
    const updates = sent.filter((c) => c.destination === 'map/m1/note/update');
    expect(updates.map((c) => (c.body as UpdateNoteCommand).revealed)).toEqual([true]);
  });

  it('hides a note the GM still types in as the board is loaded, before they can click on it', async () => {
    const { sent, lose, reconnect, serve } = await table(withNote({ revealed: false }));
    lose();
    TestBed.inject(NoteCommands).typeNote('n1', { playerText: SECRET });
    serve(withNote({ revealed: true }));
    sent.length = 0;
    await reconnect();
    const updates = sent.filter((c) => c.destination === 'map/m1/note/update');
    expect(updates.map((c) => (c.body as UpdateNoteCommand).revealed)).toEqual([false]);
  });

  it('keeps a note hidden while the board was loading, though the board is from before', async () => {
    const { sent, lose, reconnect, hold } = await table(withNote({ revealed: true }));
    const notes = TestBed.inject(NoteCommands);
    lose();
    notes.typeNote('n1', { gmText: 'A ghoul.' });
    const loading = hold();
    await reconnect();
    notes.updateNote({ noteId: 'n1', revealed: false });
    loading.next(withNote({ revealed: true }));
    loading.complete();
    await settle();
    const updates = sent.filter((c) => c.destination === 'map/m1/note/update');
    expect(updates.map((c) => (c.body as UpdateNoteCommand).revealed)).toEqual([false]);
  });
});
