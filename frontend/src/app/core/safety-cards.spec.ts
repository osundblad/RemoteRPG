import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from './board.store';
import { SafetyCard, SafetyCardChange } from './models';
import { GOT_SHOWN_MS, PLAYERS_SEE_MS, SafetyCardService } from './safety-cards';

const skip: SafetyCard = { id: 'c1', kind: 'SKIP' };
const pause: SafetyCard = { id: 'c2', kind: 'PAUSE' };

/** The service over a store that only tells of the cards, as a GM or a player. */
function setup(gm: boolean, open: SafetyCard[] = []) {
  const changes = new Subject<SafetyCardChange>();
  const store = {
    safetyCardChanges: changes,
    openSafetyCards: signal(open),
    isGm: signal(gm),
    send: vi.fn(),
  };
  TestBed.configureTestingModule({ providers: [{ provide: BoardStore, useValue: store }] });
  const safety = TestBed.inject(SafetyCardService);
  const shown = () => safety.cards().map((c) => `${c.kind}${c.got ? ' got' : ''}`);
  return { safety, changes, store, shown };
}

describe('SafetyCardService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts from the cards the store has open, made after they came', () => {
    const { changes, shown } = setup(false, [skip, pause]);
    expect(shown()).toEqual(['SKIP', 'PAUSE']);
    changes.next({ type: 'got', card: skip });
    expect(shown()).toEqual(['SKIP got', 'PAUSE']);
  });

  describe('for a player', () => {
    it('shows a card until a GM got it, then says so a moment', () => {
      const { safety, changes, shown } = setup(false);
      changes.next({ type: 'played', card: skip });
      changes.next({ type: 'played', card: pause });
      expect(shown()).toEqual(['SKIP', 'PAUSE']);

      changes.next({ type: 'got', card: skip });
      expect(shown()).toEqual(['SKIP got', 'PAUSE']);
      vi.advanceTimersByTime(GOT_SHOWN_MS - 1);
      expect(shown()).toEqual(['SKIP got', 'PAUSE']);
      vi.advanceTimersByTime(1);
      expect(shown()).toEqual(['PAUSE']);
      expect(safety.cards()[0].times).toBe(1);
    });

    it('lets a card go by itself after a while, and played again shows it anew', () => {
      const { safety, changes, shown } = setup(false);
      changes.next({ type: 'played', card: skip });
      vi.advanceTimersByTime(PLAYERS_SEE_MS - 1000);
      changes.next({ type: 'played', card: skip });
      expect(safety.cards()[0].times).toBe(2);
      vi.advanceTimersByTime(PLAYERS_SEE_MS - 1);
      expect(shown()).toEqual(['SKIP']);
      vi.advanceTimersByTime(1);
      expect(shown()).toEqual([]);
    });

    it('puts a card away, which loading the board again does not bring back, but playing it again does', () => {
      const { safety, changes, shown } = setup(false);
      changes.next({ type: 'loaded', cards: [skip, pause] });
      safety.dismiss('c1');
      expect(shown()).toEqual(['PAUSE']);

      changes.next({ type: 'loaded', cards: [skip, pause] });
      expect(shown()).toEqual(['PAUSE']);

      changes.next({ type: 'played', card: skip });
      expect(shown()).toEqual(['PAUSE', 'SKIP']);
    });

    it('drops a card no longer open when the board is loaded again, but keeps a moment of "got"', () => {
      const { changes, shown } = setup(false);
      changes.next({ type: 'played', card: skip });
      changes.next({ type: 'played', card: pause });
      changes.next({ type: 'got', card: pause });
      changes.next({ type: 'loaded', cards: [] });
      expect(shown()).toEqual(['PAUSE got']);
    });

    it('forgets every card when the campaign is left', () => {
      const { safety, changes, shown } = setup(false);
      changes.next({ type: 'played', card: skip });
      safety.dismiss('c1');
      changes.next({ type: 'played', card: pause });
      changes.next({ type: 'reset' });
      expect(shown()).toEqual([]);
      changes.next({ type: 'loaded', cards: [skip] });
      expect(shown()).toEqual(['SKIP']);
      vi.advanceTimersByTime(PLAYERS_SEE_MS);
      expect(shown()).toEqual([]);
    });

    it('ignores a card got that it never showed', () => {
      const { changes, shown } = setup(false);
      changes.next({ type: 'got', card: skip });
      expect(shown()).toEqual([]);
    });
  });

  describe('for a GM', () => {
    it('keeps a card until a GM got it, and asks the server when this one does', () => {
      const { safety, changes, store, shown } = setup(true);
      changes.next({ type: 'played', card: skip });
      vi.advanceTimersByTime(PLAYERS_SEE_MS * 10);
      expect(shown()).toEqual(['SKIP']);

      safety.gotIt('c1');
      expect(store.send).toHaveBeenCalledWith('safety/got', { id: 'c1' });
      expect(shown()).toEqual(['SKIP']); // until the server says so, to every GM

      changes.next({ type: 'got', card: skip });
      expect(shown()).toEqual([]);
    });

    it('drops a card another GM got while the board was away', () => {
      const { changes, shown } = setup(true);
      changes.next({ type: 'loaded', cards: [skip, pause] });
      changes.next({ type: 'loaded', cards: [pause] });
      expect(shown()).toEqual(['PAUSE']);
    });
  });
});
