import { inject, Injectable } from '@angular/core';
import { errorText } from '../../core/api-error';
import { TimeCommands } from '../../core/commands/time-commands';
import { dayTimeText, durationText } from '../../core/game-time';
import { NoticeService } from '../../ui/notices';

/** How a move of the time reads in the GM's notice: "Day 3 · 15:20 (+1 hour)", "Day 3 · 14:05 (-15 minutes)". */
export function movedText(from: number, to: number): string {
  const by = to - from;
  return `${dayTimeText(to)} (${by >= 0 ? '+' : ''}${durationText(by)})`;
}

/**
 * The GM moves the in-game time on (or back) at once. A notice tells the new time and by how much, with Undo for as
 * long as notices with a button stay. Moves while it is shown make one run: the notice counts from where the run began,
 * and Undo takes all of them back, the last first. A refusal is told in a notice.
 */
@Injectable({ providedIn: 'root' })
export class TimeChanges {
  private readonly commands = inject(TimeCommands);
  private readonly notices = inject(NoticeService);
  /** The run of moves the shown notice tells: its notice, where it began, and the moves to take back. */
  private run: { notice: number; from: number; undoIds: string[] } | null = null;

  /** Moves the time on by some seconds; back, below 0. */
  by(seconds: number): Promise<void> {
    return this.move({ seconds });
  }

  /** Moves the time to a time (seconds from Day 1 at 00:00). */
  to(time: number): Promise<void> {
    return this.move({ to: time });
  }

  private async move(move: { seconds: number } | { to: number }): Promise<void> {
    let moved;
    try {
      moved = await this.commands.moveTime(move);
    } catch (e) {
      this.notices.error(errorText(e, 'Could not move the time.'));
      return;
    }
    const earlier =
      this.run && this.notices.notices().some((n) => n.id === this.run!.notice) ? this.run : null;
    if (earlier) {
      this.notices.dismiss(earlier.notice);
    }
    const from = earlier?.from ?? moved.from;
    const undoIds = [...(earlier?.undoIds ?? []), moved.undoId];
    const notice = this.notices.info(movedText(from, moved.to), {
      label: 'Undo',
      run: () => {
        this.run = null;
        void this.undo(undoIds);
      },
    });
    this.run = { notice, from, undoIds };
  }

  private async undo(undoIds: readonly string[]): Promise<void> {
    try {
      for (const id of [...undoIds].reverse()) {
        await this.commands.undoTimeMove(id);
      }
    } catch (e) {
      this.notices.error(errorText(e, 'Could not take the move of the time back.'));
    }
  }
}
