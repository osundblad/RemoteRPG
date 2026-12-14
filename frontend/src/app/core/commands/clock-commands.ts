import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from '../board.store';
import { AddClockCommand, Clock, ClockFilled, UpdateClockCommand } from '../models';

/**
 * The campaign's clocks: the GM makes, changes and deletes them over the board's socket, shown here at once; filling
 * one (the GM, or a player where the GM lets them) goes over HTTP, which tells the Dice log line to take back.
 */
@Injectable({ providedIn: 'root' })
export class ClockCommands {
  private readonly store = inject(BoardStore);
  private readonly http = inject(HttpClient);

  /** GM: makes a new clock, empty and off the board. */
  add(command: AddClockCommand): void {
    const clock: Clock = { ...command, filled: 0, pinned: false, playersFill: false };
    this.updateClocks((all) => [...all.filter((c) => c.id !== clock.id), clock]);
    this.store.send('clock/add', command);
  }

  /** GM: changes what the command gives of a clock; fewer segments than are filled leave it full. */
  update(command: UpdateClockCommand): void {
    const { clockId, ...changes } = command;
    this.updateClocks((all) =>
      all.map((c) => {
        if (c.id !== clockId) {
          return c;
        }
        const changed = { ...c, ...changes };
        return { ...changed, filled: Math.min(changed.filled, changed.segments) };
      }),
    );
    this.store.send('clock/update', command);
  }

  /** GM: deletes a clock; with an {@code undoId} the GM can put it back (see {@code BoardUndo}). */
  remove(clockId: string, undoId: string | null = null): void {
    this.updateClocks((all) => all.filter((c) => c.id !== clockId));
    this.store.send('clock/remove', { clockId, undoId });
  }

  /**
   * Sets how many segments of a clock are filled ({@code value}) or adds to it ({@code add}); {@code undo} names the
   * caller's Dice log line this takes back. Rejects with the server's error.
   */
  async fill(
    clockId: string,
    change: { value: number; undo?: string } | { add: number },
  ): Promise<ClockFilled> {
    const filled = await firstValueFrom(
      this.http.put<ClockFilled>(
        `/api/sessions/${this.store.requireSessionId()}/clocks/${clockId}/filled`,
        change,
      ),
    );
    this.updateClocks((all) => all.map((c) => (c.id === clockId ? filled.clock : c)));
    return filled;
  }

  private updateClocks(change: (clocks: Clock[]) => Clock[]): void {
    this.store.updateBoard((board) => ({ ...board, clocks: change(board.clocks ?? []) }));
  }
}
