import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';

/**
 * Turns and states on the shown map: the turn order, who has acted, and the states on tokens.
 */
@Injectable({ providedIn: 'root' })
export class TurnCommands {
  private readonly store = inject(BoardStore);

  /** Turns turn tracking on the shown map on (starting at Turn 1) or off. */
  setTurnsEnabled(enabled: boolean): void {
    this.store.sendToMap('turns', { enabled });
  }

  /** The New turn button: clears who has acted on the shown map and counts the turn on. */
  nextTurn(): void {
    this.store.sendToMap('turn/next');
  }

  /** Corrects the turn counter of the shown map; who has acted is left alone. */
  setTurn(turn: number): void {
    this.store.sendToMap('turn/set', { turn });
  }

  setActed(tokenId: string, acted: boolean): void {
    this.store.sendToMap('token/acted', { tokenId, acted });
  }

  /** Shows the PCs' and NPCs' states on the shown map and lets them be set, or not. */
  setStatesEnabled(enabled: boolean): void {
    this.store.sendToMap('states', { enabled });
  }

  /** Whether the turns left on states are shown to the GM only, on the active map. */
  setStateTurnsGmOnly(turnsGmOnly: boolean): void {
    this.store.sendToMap('states', { turnsGmOnly });
  }

  /**
   * Puts a token in a campaign state (for {@code turns} turns, or until cleared when null) or takes it out. With
   * {@code turnOf}, an entry of the map's fight, the turns count down on that entry's turns rather than its own.
   */
  setTokenState(
    tokenId: string,
    stateId: string,
    on: boolean,
    turns: number | null = null,
    turnOf: string | null = null,
  ): void {
    this.store.sendToMap('token/state', {
      tokenId,
      stateId,
      on,
      turns,
      ...(turnOf ? { turnOf } : {}),
    });
  }
}
