import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot } from '../../testing/board-session';
import { NoteCommands } from '../core/commands/note-commands';
import { BoardSnapshot, UpdateNoteCommand } from '../core/models';
import { BoardNotes } from './board-notes';

/** The window of a note over the real store, as two GMs write in the note. */
describe('The texts of a note window', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  function saved(playerText: string, revealed = false): BoardSnapshot {
    const board = campaignSnapshot();
    const [first, ...others] = board.maps;
    const notes = [{ ...first.notes[0], playerText, revealed }];
    return { ...board, maps: [{ ...first, notes }, ...others] };
  }

  function press(el: HTMLElement, name: string) {
    [...el.querySelectorAll('button')].find((b) => b.textContent.trim() === name)!.click();
  }

  /** Note n1 open for the GM, with the text on the server. */
  async function open(playerText: string, revealed = false) {
    let load: Observable<BoardSnapshot> = of(saved(playerText, revealed));
    const session = await boardSession({ api: { board: () => load } });
    const notes = TestBed.inject(NoteCommands);
    const fixture = TestBed.createComponent(BoardNotes);
    const draw = () => {
      fixture.componentRef.setInput('notes', session.shownMap().notes);
      fixture.componentRef.setInput('mapId', 'm1');
      fixture.componentRef.setInput('isGm', true);
      fixture.detectChanges();
      fixture.detectChanges();
    };
    draw();
    fixture.componentInstance.open('n1');
    draw();
    const el = fixture.nativeElement as HTMLElement;
    const field = el.querySelector('textarea')!;
    return {
      ...session,
      el,
      draw,
      shows: () => field.value,
      type(text: string) {
        field.value = text;
        field.dispatchEvent(new Event('input'));
        draw();
      },
      leave() {
        notes.leaveNote('n1');
        draw();
      },
      /** The server sends the note with the text. */
      hear(text: string) {
        const [note] = saved(text).maps[0].notes;
        session.event({ type: 'NOTE_UPDATED', mapId: 'm1', note });
        draw();
      },
      serve: (board: Observable<BoardSnapshot>) => (load = board),
      async dropped(text: string) {
        session.lose();
        vi.advanceTimersByTime(1000);
        load = of(saved(text));
        session.sent.length = 0;
        await session.reconnect();
        draw();
      },
      updates: () =>
        session.sent
          .filter(({ destination }) => destination.endsWith('/note/update'))
          .map(({ body }) => body as UpdateNoteCommand),
    };
  }

  it('are those of another GM until something is typed', async () => {
    const { hear, shows, type, leave } = await open('Old');
    hear('Theirs');
    expect(shows()).toBe('Theirs');
    type('Mine');
    leave();
    hear('Mine');
    hear('Old');
    expect(shows()).toBe('Old');
  });

  it('are the ones that Save sends, though another GM wrote before they were lost', async () => {
    const { el, draw, hear, shows, type, leave, dropped, updates } = await open('Old');
    type('Mine');
    leave();
    hear('Theirs');
    await dropped('Theirs');
    expect(shows()).toBe('Mine');
    expect(el.querySelector('app-unsaved-text')!.textContent).toContain('changed since');
    press(el, 'Save');
    draw();
    expect(updates().map((update) => update.playerText)).toEqual(['Mine']);
  });

  it('are the ones revealed, though the text typed is back to what was saved', async () => {
    const { el, draw, hear, shows, type, leave, updates } = await open('Old');
    type('Older');
    type('Old');
    hear('Theirs');
    const shown = shows();
    leave();
    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    draw();
    vi.advanceTimersByTime(1000);
    const revealed = updates().filter((update) => update.revealed);
    expect(revealed.map((update) => update.playerText)).toEqual([shown]);
  });

  it('wait for Save when one is refused, also those not sent yet, and the click with them', async () => {
    const { el, draw, type, leave, refuse, updates } = await open('Old');
    type('Too long');
    leave();
    type('Shorter');
    leave(); // waits for the pause between sends
    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    refuse('Note text is too long');
    await vi.advanceTimersByTimeAsync(0);
    draw();
    expect(el.querySelector('app-unsaved-text')).not.toBeNull();
    press(el, 'Discard');
    await vi.advanceTimersByTimeAsync(1000);
    expect(updates().map((update) => [update.playerText, update.revealed])).toEqual([
      ['Too long', false],
    ]);
  });

  it('wait for Save when one is refused, but hiding the note does not', async () => {
    const { el, draw, type, leave, refuse, updates } = await open('Old', true);
    type('Too long');
    leave();
    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    refuse('Note text is too long');
    await vi.advanceTimersByTimeAsync(1000);
    draw();
    expect(updates().map((update) => [update.playerText, update.revealed])).toEqual([
      ['Too long', true],
      ['Old', false],
    ]);
    expect(el.querySelector('app-unsaved-text')).not.toBeNull();
  });

  it('are not shown to the players as one is saved right after the note was hidden', async () => {
    const { el, draw, type, leave, refuse, updates } = await open('Old', true);
    type('Too long');
    leave();
    el.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    refuse('Note text is too long');
    await vi.advanceTimersByTimeAsync(0);
    draw();
    expect(el.querySelector<HTMLInputElement>('input[type=checkbox]')!.checked).toBe(false);
    type('Shorter');
    expect(updates().at(-1)).toMatchObject({ playerText: 'Old', revealed: false }); // at once
    press(el, 'Save');
    await vi.advanceTimersByTimeAsync(1000);
    expect(updates().at(-1)).toMatchObject({ playerText: 'Shorter', revealed: false });
    expect(updates().filter((u) => u.revealed && u.playerText === 'Shorter')).toEqual([]);
  });

  it('wait for the load after a refusal, and hiding is sent though the board has no reveal yet', async () => {
    const { el, type, refuse, serve, updates } = await open('Old');
    const load = new Subject<BoardSnapshot>();
    const box = el.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    type('New');
    box.click(); // revealed, with the text
    box.click(); // and hidden again
    serve(load);
    refuse('A token cannot go there');
    await vi.advanceTimersByTimeAsync(1500);
    expect(updates().map((u) => u.revealed)).toEqual([true]);
    load.next(saved('Old')); // overtook the reveal
    load.complete();
    await vi.advanceTimersByTimeAsync(1000);
    expect(updates().map((u) => [u.playerText, u.revealed])).toEqual([
      ['New', true],
      ['Old', false],
    ]);
  });

  it('are kept in the other field, on its way still, as the refused one is discarded', async () => {
    const { el, draw, type, leave, refuse } = await open('Old');
    type('Too long');
    leave();
    await vi.advanceTimersByTimeAsync(1000);
    refuse('Note text is too long');
    const gmText = el.querySelectorAll('textarea')[1];
    gmText.value = 'A ghoul.';
    gmText.dispatchEvent(new Event('input'));
    leave(); // after the refusal
    await vi.advanceTimersByTimeAsync(0);
    draw();
    press(el, 'Discard');
    draw();
    expect(gmText.value).toBe('A ghoul.');
  });

  it('are not put back to a refused one as the GM types on', async () => {
    const { shows, type, leave, refuse, draw, updates } = await open('Old');
    type('Too long');
    leave();
    refuse('Note text is too long');
    type('Shorter');
    await vi.advanceTimersByTimeAsync(0);
    draw();
    vi.advanceTimersByTime(20_000);
    draw();
    expect(shows()).toBe('Shorter');
    expect(updates().map((update) => update.playerText)).toEqual(['Too long']);
  });

  it('stay as they were typed when the server refuses them, and are not revealed until saved', async () => {
    const { el, shows, type, leave, refuse, draw, hear } = await open('Old');
    type('Too long');
    leave();
    refuse('Note text is too long');
    await vi.advanceTimersByTimeAsync(0);
    draw();
    hear('Theirs');
    expect(shows()).toBe('Too long');
    expect(el.querySelector('app-unsaved-text')!.textContent).toContain('changed since');
    expect(el.querySelector<HTMLInputElement>('input[type=checkbox]')!.disabled).toBe(true);
  });
});
