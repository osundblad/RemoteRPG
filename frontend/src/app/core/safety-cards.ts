import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { BoardStore } from './board.store';
import { SafetyCard, SafetyCardChange } from './models';

/** How long the players see a card no GM got yet, as the server keeps it for them. */
export const PLAYERS_SEE_MS = 120_000;
/** How long the players see that a GM got a card. */
export const GOT_SHOWN_MS = 5_000;

/**
 * A safety card as this screen shows it. {@code got}: a GM got it, which the players see a moment. {@code times}: how
 * often it was played while shown, so a card played again shows (and pulses) anew.
 */
export interface ShownSafetyCard extends SafetyCard {
  got: boolean;
  times: number;
}

/**
 * The safety cards shown on this screen, on every page of the campaign (the board shows them in its top row, the
 * other pages on their own, see {@link onBoard}). A GM's card stays until a GM got it; a player's goes once a GM got
 * it (after saying so for {@link GOT_SHOWN_MS}), after {@link PLAYERS_SEE_MS}, or when the player puts it away. It is
 * made with the first page that shows cards (the board, or the app once a card is open), off the app's first download,
 * and starts from the cards the store has open.
 */
@Injectable({ providedIn: 'root' })
export class SafetyCardService {
  private readonly store = inject(BoardStore);

  /** The cards shown, the one played first first. */
  readonly cards = signal<readonly ShownSafetyCard[]>([]);
  /** Whether the board page is shown, which shows the cards in its own top row; every other page shows them itself. */
  readonly onBoard = signal(false);

  /** Each player's card's timer: to go after a while, or after saying a GM got it. */
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** The cards a player put away or saw go, which the board loaded again does not bring back. */
  private readonly done = new Set<string>();

  constructor() {
    this.loaded(this.store.openSafetyCards());
    const changes = this.store.safetyCardChanges.subscribe((change) => this.apply(change));
    inject(DestroyRef).onDestroy(() => {
      changes.unsubscribe();
      this.timers.forEach(clearTimeout);
    });
  }

  /** GM: got the card; it goes for every GM once the server says so, and the players are told. */
  gotIt(id: string): void {
    this.store.send('safety/got', { id });
  }

  /** A player puts a card away, before it goes by itself. */
  dismiss(id: string): void {
    this.done.add(id);
    this.remove(id);
  }

  private apply(change: SafetyCardChange): void {
    switch (change.type) {
      case 'reset':
        this.timers.forEach(clearTimeout);
        this.timers.clear();
        this.done.clear();
        this.cards.set([]);
        return;
      case 'loaded':
        this.loaded(change.cards);
        return;
      case 'played':
        this.played(change.card);
        return;
      case 'got':
        this.got(change.card.id);
        return;
    }
  }

  /**
   * The cards open when the board was loaded (again, after the connection was lost): a card shown and not among them
   * was got or went meanwhile, but a player's "got" keeps its moment; one put away does not come back.
   */
  private loaded(open: readonly SafetyCard[]): void {
    const ids = new Set(open.map((card) => card.id));
    for (const card of this.cards()) {
      if (!ids.has(card.id) && !card.got) {
        this.remove(card.id);
      }
    }
    for (const card of open) {
      if (!this.done.has(card.id) && !this.cards().some((shown) => shown.id === card.id)) {
        this.add(card);
      }
    }
  }

  /** A card played, or played again: shown anew, also when it was put away. */
  private played(card: SafetyCard): void {
    this.done.delete(card.id);
    const shown = this.cards().find((c) => c.id === card.id);
    if (!shown) {
      this.add(card);
      return;
    }
    this.cards.update((all) =>
      all.map((c) => (c.id === card.id ? { ...c, got: false, times: c.times + 1 } : c)),
    );
    this.goAfter(card.id, PLAYERS_SEE_MS);
  }

  /** A GM got the card: gone for a GM; a player sees so a moment. */
  private got(id: string): void {
    if (!this.cards().some((card) => card.id === id)) {
      return;
    }
    if (this.store.isGm()) {
      this.remove(id);
      return;
    }
    this.cards.update((all) => all.map((c) => (c.id === id ? { ...c, got: true } : c)));
    this.goAfter(id, GOT_SHOWN_MS);
  }

  private add(card: SafetyCard): void {
    this.cards.update((all) => [...all, { id: card.id, kind: card.kind, got: false, times: 1 }]);
    this.goAfter(card.id, PLAYERS_SEE_MS);
  }

  /** A player's card goes by itself after a while (a GM's stays until a GM got it). */
  private goAfter(id: string, ms: number): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    if (this.store.isGm()) {
      return;
    }
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        this.done.add(id);
        this.remove(id);
      }, ms),
    );
  }

  private remove(id: string): void {
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.cards.update((all) => all.filter((card) => card.id !== id));
  }
}
