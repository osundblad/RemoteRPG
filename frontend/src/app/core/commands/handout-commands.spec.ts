import { TestBed } from '@angular/core/testing';
import { Observable, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession, campaignSnapshot } from '../../../testing/board-session';
import { BoardSnapshot, Handout, UpdateHandoutCommand } from '../models';
import { HandoutCommands } from './handout-commands';

/** A change of handout {@code handoutId} to {@code title}, revealed to every player. */
const update = (handoutId: string, title: string): UpdateHandoutCommand => ({
  handoutId,
  title,
  playerText: 'Dear Sir',
  gmText: 'Forged',
  imageId: null,
  revealed: true,
  toAll: true,
  players: [],
});

/** A handout as the server sends it. */
const handout = (fields: Partial<Handout>): Handout => ({
  id: 'h1',
  title: 'Letter',
  playerText: '',
  gmText: '',
  imageId: null,
  revealed: false,
  toAll: true,
  players: [],
  shownAt: null,
  ...fields,
});

describe('HandoutCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('makes a handout at once, hidden and for every player', async () => {
    const { store, last } = await boardSession();

    TestBed.inject(HandoutCommands).add({ id: 'h1', title: 'Letter' });

    expect(store.board()!.handouts).toEqual([handout({})]);
    expect(last()).toEqual({ destination: 'handout/add', body: { id: 'h1', title: 'Letter' } });
  });

  it('shows each change at once, sending the first at once and then the last every 400 ms', async () => {
    const { store, sent } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: '' });
    sent.length = 0;

    handouts.update(update('h1', 'L'));
    handouts.update(update('h1', 'Le'));
    handouts.update(update('h1', 'Let'));
    expect(store.board()!.handouts![0]).toMatchObject({ title: 'Let', revealed: true });
    expect(sent.map((c) => (c.body as UpdateHandoutCommand).title)).toEqual(['L']);
    expect(sent[0].destination).toBe('handout/update');

    vi.advanceTimersByTime(400);
    expect(sent.map((c) => (c.body as UpdateHandoutCommand).title)).toEqual(['L', 'Let']);
  });

  it('keeps what the GM typed over an older text coming back while the last is waiting', async () => {
    const { store, event } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: '' });
    handouts.update(update('h1', 'L'));
    handouts.update(update('h1', 'Letter'));

    event({ type: 'HANDOUT_UPDATED', mapId: null, handout: handout({ title: 'L' }) });

    expect(store.board()!.handouts![0].title).toBe('Letter');
  });

  it('sends what is waiting before opening a handout, and before deleting it', async () => {
    const { store, sent } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: '' });
    handouts.update(update('h1', 'L'));
    handouts.update(update('h1', 'Letter'));
    sent.length = 0;

    handouts.open('h1');
    handouts.update(update('h1', 'Letter!'));
    handouts.remove('h1', 'u1');

    expect(sent.map((c) => c.destination)).toEqual([
      'handout/update',
      'handout/open',
      'handout/update',
      'handout/remove',
    ]);
    expect(sent.at(-1)!.body).toEqual({ handoutId: 'h1', undoId: 'u1' });
    expect(store.board()!.handouts).toEqual([]);
  });

  it('opening reveals it here at once', async () => {
    const { store } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: 'Letter' });

    handouts.open('h1');

    expect(store.board()!.handouts![0].revealed).toBe(true);
  });

  it('saves what is typed when its field is left, keeping what else changed meanwhile', async () => {
    const { store, sent } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: 'Letter' });
    sent.length = 0;

    handouts.type('h1', { playerText: 'Dear Sir' });
    expect(sent).toEqual([]);
    handouts.update({ handoutId: 'h1', imageId: 'img1' }); // a picture uploaded meanwhile
    handouts.type('h1', { gmText: 'Forged' });
    handouts.flush('h1');

    const all = { title: 'Letter', playerText: 'Dear Sir', gmText: 'Forged', imageId: 'img1' };
    expect(store.board()!.handouts![0]).toMatchObject(all);
    expect(sent.at(-1)).toMatchObject({ destination: 'handout/update', body: all });
  });

  it('keeps it revealed by the click that left the field, as the text comes back from before it', async () => {
    const { store, sent, event } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({ id: 'h1', title: 'Letter' });
    sent.length = 0;

    handouts.type('h1', { gmText: 'Forged' });
    handouts.leave('h1');
    handouts.update({ handoutId: 'h1', revealed: true });
    event({ type: 'HANDOUT_UPDATED', mapId: null, handout: handout({ gmText: 'Forged' }) });

    expect(store.board()!.handouts![0]).toMatchObject({ gmText: 'Forged', revealed: true });
    vi.advanceTimersByTime(400);
    expect(sent.map((c) => c.body)).toEqual([
      expect.objectContaining({ gmText: 'Forged', revealed: false }),
      expect.objectContaining({ gmText: 'Forged', revealed: true }),
    ]);
  });

  it('opens no handout for the players while a text typed in it is not saved', async () => {
    const letter = { ...campaignSnapshot(), handouts: [handout({ playerText: 'The duke lies' })] };
    const { store, sent, lose, reconnect } = await boardSession({
      api: { board: () => of(letter) },
    });
    const handouts = TestBed.inject(HandoutCommands);
    const told = vi.spyOn(store, 'showError');
    lose();
    sent.length = 0;
    handouts.type('h1', { playerText: 'Dear Sir' });
    expect(handouts.open('h1')).toBe(false);
    expect(told).toHaveBeenLastCalledWith(expect.stringContaining('Make it again'));

    await reconnect();
    const sentOfIt = () => sent.filter((c) => c.destination.startsWith('handout'));
    expect(handouts.open('h1')).toBe(false);
    expect(told).toHaveBeenLastCalledWith(expect.stringContaining('Save or discard'));
    expect(sentOfIt()).toEqual([]);
    expect(handouts.unsavedOf('h1')).toEqual({ playerText: 'Dear Sir' });

    handouts.settleUnsaved('h1', 'save');
    expect(handouts.open('h1')).toBe(true);
    expect(sentOfIt()).toEqual([
      {
        destination: 'handout/update',
        body: expect.objectContaining({ playerText: 'Dear Sir', revealed: false }) as unknown,
      },
      { destination: 'handout/open', body: { handoutId: 'h1' } },
    ]);
  });

  it('opens no handout from a board of before an outage', async () => {
    let load: Observable<BoardSnapshot> = of({ ...campaignSnapshot(), handouts: [handout({})] });
    const { sent, lose, reconnect } = await boardSession({ api: { board: () => load } });
    load = new Subject();
    lose();
    await reconnect();
    sent.length = 0;
    expect(TestBed.inject(HandoutCommands).open('h1')).toBe(false);
    expect(sent).toEqual([]);
  });

  it('keeps whether a recap is posted in Discord, and lets go of a handout that is gone', async () => {
    const { last, sent } = await boardSession();
    const handouts = TestBed.inject(HandoutCommands);
    handouts.add({
      ...{ id: 'h1', title: 'Recap', recapOf: '2026-12-20T18:00:00Z', discordPost: true },
    });

    handouts.update({ handoutId: 'h1', revealed: true });
    expect(last()!.body).toMatchObject({ discordPost: true, revealed: true });

    sent.length = 0;
    handouts.update({ handoutId: 'gone', revealed: true });
    expect(sent).toEqual([]);
  });

  it.each([
    ['hidden', { revealed: false }, { revealed: false }],
    ['for fewer', { players: ['p1'] }, { revealed: true, players: ['p1'] }],
    ['for others', { players: ['p2', 'p3'] }, { revealed: true, players: ['p2'] }],
    ['for more', { players: ['p1', 'p2', 'p3'] }, null],
    ['for all', { toAll: true }, null],
  ])('sends of what waits behind a refused text only that it is %s', async (_, change, sends) => {
    const shown = handout({ revealed: true, toAll: false, players: ['p1', 'p2'], imageId: null });
    const load = { ...campaignSnapshot(), handouts: [shown] };
    const { sent, refuse } = await boardSession({ api: { board: () => of(load) } });
    const handouts = TestBed.inject(HandoutCommands);
    handouts.type('h1', { playerText: 'Too long' });
    handouts.leave('h1');
    handouts.update({ handoutId: 'h1', gmText: 'Secret', ...change });
    sent.length = 0;
    refuse('Handout text is too long');
    await vi.advanceTimersByTimeAsync(1000);
    const bodies = sent
      .filter(({ destination }) => destination === 'handout/update')
      .map(({ body }) => body);
    const texts = { handoutId: 'h1', title: 'Letter', playerText: '', gmText: '', imageId: null };
    expect(bodies).toEqual(sends ? [expect.objectContaining({ ...texts, ...sends })] : []);
  });
});
