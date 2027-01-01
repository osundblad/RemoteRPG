import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from '../board.store';
import { GameTime } from '../models';

/** A move of the in-game time: from when to when (seconds from Day 1 at 00:00), and what takes it back. */
export interface TimeMoved {
  undoId: string;
  from: number;
  to: number;
}

/**
 * The campaign's in-game time over HTTP: the GM saves how it is kept, moves it on or back and takes a move back (each
 * move goes in the Dice log); a burnt out light is lit anew. The new time comes to everybody with the settings.
 */
@Injectable({ providedIn: 'root' })
export class TimeCommands {
  private readonly store = inject(BoardStore);
  private readonly http = inject(HttpClient);

  /** GM: saves how the campaign keeps its time; {@code time.now} starts it, the first time it is kept. */
  async saveTime(time: GameTime): Promise<GameTime> {
    return this.store.saveInCampaign(
      () => this.http.put<GameTime>(`${this.base()}/time`, time),
      (saved) =>
        this.store.updateBoard((board) => ({
          ...board,
          settings: { ...board.settings, time: saved },
        })),
    );
  }

  /** GM: moves the time on (or back) by some seconds, or to a time. Rejects with the server's error. */
  moveTime(move: { seconds: number } | { to: number }): Promise<TimeMoved> {
    return firstValueFrom(this.http.post<TimeMoved>(`${this.base()}/time/move`, move));
  }

  /** GM: takes a move back. */
  undoTimeMove(undoId: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(`${this.base()}/time/undo`, { undoId }));
  }

  /** Lights a new light in place of a token's burnt out one (the GM, or a player who may move the PC). */
  relight(tokenId: string): Promise<void> {
    return firstValueFrom(this.http.post<void>(`${this.base()}/tokens/${tokenId}/light/new`, {}));
  }

  private base(): string {
    return `/api/sessions/${this.store.requireSessionId()}`;
  }
}
