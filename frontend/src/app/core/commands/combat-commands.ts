import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';
import { NewCombatEntry } from '../models';

/**
 * The fight on the shown map (see {@link Combat}): starting and ending it, the values, whose turn it is and the order.
 * The server checks each command: the GM may do anything, a player only what their own PCs may.
 */
@Injectable({ providedIn: 'root' })
export class CombatCommands {
  private readonly store = inject(BoardStore);

  /** GM: starts a fight with these entries; the server rolls what it rolls, and the players roll their own. */
  start(entries: readonly NewCombatEntry[]): void {
    this.store.sendToMap('combat/start', { entries });
  }

  /** GM: ends the fight; the map keeps its turns. */
  end(): void {
    this.store.sendToMap('combat/end');
  }

  /** Rolls the entries' values: a player their own PCs' that have none, the GM any. */
  roll(entryIds: readonly string[]): void {
    this.store.sendToMap('combat/roll', { entryIds });
  }

  /** GM: rolls every entry of PCs/NPCs that has no value yet. */
  rollTheRest(): void {
    this.store.sendToMap('combat/roll', { rest: true });
  }

  /** Types an entry's value: the GM any, at any time (null takes it away); a player their own PC's while gathering. */
  setValue(entryId: string, value: number | null): void {
    this.store.sendToMap('combat/value', { entryId, value });
  }

  /** GM: starts the round before every value is in. */
  begin(): void {
    this.store.sendToMap('combat/begin');
  }

  /** Ends the turn of {@code entryId}, which must be whose turn it is (so two presses move on once). */
  next(entryId: string | null): void {
    this.store.sendToMap('combat/next', { entryId });
  }

  /** GM: goes back one turn within the round. */
  previous(): void {
    this.store.sendToMap('combat/previous');
  }

  /** GM: starts the next round. */
  newRound(): void {
    this.store.sendToMap('combat/new-round');
  }

  /** GM: moves an entry to just before another, or to the end (null). */
  move(entryId: string, before: string | null): void {
    this.store.sendToMap('combat/move', { entryId, before });
  }

  /** The entry whose turn it is holds its action. */
  hold(entryId: string): void {
    this.store.sendToMap('combat/hold', { entryId });
  }

  /** An entry acts now: interrupting the turn under way, or {@code after} it. */
  actNow(entryId: string, after: boolean): void {
    this.store.sendToMap('combat/act-now', { entryId, after });
  }

  /** GM: PCs/NPCs or free entries join the fight. */
  add(entries: readonly NewCombatEntry[]): void {
    this.store.sendToMap('combat/add', { entries });
  }

  /** GM: takes an entry out of the fight. */
  remove(entryId: string): void {
    this.store.sendToMap('combat/remove', { entryId });
  }

  /** GM: puts the PCs/NPCs of the entries in the first of them. */
  group(entryIds: readonly string[]): void {
    this.store.sendToMap('combat/group', { entryIds });
  }

  /** GM: takes these PCs/NPCs out of their entry into one of their own. */
  split(entryId: string, tokenIds: readonly string[]): void {
    this.store.sendToMap('combat/split', { entryId, tokenIds });
  }

  /**
   * Whose turn it is ({@code entryId}) waits: it swaps its value, or card, with {@code withId}, still to act after it,
   * which then has the turn.
   */
  swap(entryId: string, withId: string): void {
    this.store.sendToMap('combat/swap', { entryId, with: withId });
  }

  /** GM: gives an entry the card chosen; who held it gets the entry's in exchange. */
  chooseCard(entryId: string, card: number): void {
    this.store.sendToMap('combat/card', { entryId, card });
  }

  /** An entry keeps its card for the next round rather than drawing, or no longer does. */
  keepCard(entryId: string, keep: boolean): void {
    this.store.sendToMap('combat/keep-card', { entryId, keep });
  }
}
