import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { BoardStore } from './board.store';
import { HandoutReads } from './handout-reads';
import { Handout } from './models';

const KEY = 'rrpg.handoutsRead.s1.p-cara';

function handout(id: string, shownAt: string | null, revealed = true): Handout {
  return {
    id,
    title: id,
    playerText: '',
    gmText: null,
    imageId: null,
    revealed,
    toAll: true,
    players: null,
    shownAt,
  };
}

describe('HandoutReads', () => {
  afterEach(() => localStorage.clear());

  function setup(handouts: Handout[], isGm = false) {
    const board = signal<{ handouts: Handout[] } | null>({ handouts });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: BoardStore,
          useValue: {
            me: signal({ sessionId: 's1', participantId: 'p-cara' }),
            isGm: signal(isGm),
            board,
          },
        },
      ],
    });
    const reads = TestBed.inject(HandoutReads);
    TestBed.tick();
    return { reads, board };
  }

  it('counts the revealed handouts the player has not opened since they were last shown', () => {
    const { reads } = setup([
      handout('a', '2026-12-11T10:00:00Z'),
      handout('b', '2026-12-11T11:00:00Z'),
    ]);

    expect([...reads.unread()]).toEqual(['a', 'b']);
  });

  it('keeps a handout read in this browser until it is shown again, not when it is merely changed', () => {
    const letter = handout('a', '2026-12-11T10:00:00Z');
    const { reads, board } = setup([letter]);

    reads.read(letter);
    expect(reads.unread().size).toBe(0);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ a: '2026-12-11T10:00:00Z' });

    board.set({ handouts: [{ ...letter, playerText: 'changed' }] });
    expect(reads.unread().size).toBe(0);

    board.set({ handouts: [{ ...letter, shownAt: '2026-12-11T12:00:00Z' }] });
    expect([...reads.unread()]).toEqual(['a']);
  });

  it('reads what was kept, and forgets the handouts the player no longer has when it keeps another', () => {
    localStorage.setItem(KEY, JSON.stringify({ a: '2026-12-11T10:00:00Z', gone: 'x' }));
    const b = handout('b', '2026-12-11T11:00:00Z');
    const { reads } = setup([handout('a', '2026-12-11T10:00:00Z'), b]);
    expect([...reads.unread()]).toEqual(['b']);

    reads.read(b);

    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      a: '2026-12-11T10:00:00Z',
      b: '2026-12-11T11:00:00Z',
    });
  });

  it('has nothing unread for the GM, nor what was never shown', () => {
    expect(setup([handout('a', '2026-12-11T10:00:00Z')], true).reads.unread().size).toBe(0);
    TestBed.resetTestingModule();
    expect(setup([handout('a', null), handout('b', 'x', false)]).reads.unread().size).toBe(0);
  });

  it('keeps nothing for what was never shown', () => {
    const { reads } = setup([handout('a', null)]);

    reads.read(handout('a', null));

    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
