import { DestroyRef, effect, inject, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { errorText } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import { TimeCommands } from '../../core/commands/time-commands';
import { HOUR, passedText, timeRunning } from '../../core/game-time';
import { LightOut } from '../../core/models';
import { NoticeService } from '../../ui/notices';

/**
 * Tells in notices what the in-game time brought. A player hears when it jumps an hour or more ("8 hours pass. It is
 * now Day 4 · 06:00."); the GM has a notice of their own for each move. Everybody hears of the lights that burnt out
 * (the GM of all, a player of their own PCs'), with Light a new one. Made by the board page, in its injection context,
 * and stopped with it.
 */
export class TimeNotices {
  private readonly store = inject(BoardStore);
  private readonly notices = inject(NoticeService);
  private readonly commands = inject(TimeCommands);
  /** The time now when last seen, null while it is not kept (or not shown to the viewer). */
  private last: number | null = null;

  constructor() {
    effect(() => {
      const time = this.store.campaign()?.settings.time;
      const now = timeRunning(time) ? time.now : null;
      untracked(() => this.moved(now));
    });
    this.store.lightsOut
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((out) => this.wentOut(out));
  }

  private moved(now: number | null): void {
    const before = this.last;
    this.last = now;
    if (before === null || now === null || this.store.isGm() || now - before < HOUR) {
      return;
    }
    this.notices.info(passedText(now - before, now));
  }

  private wentOut(out: readonly LightOut[]): void {
    const me = this.store.me()?.participantId;
    const told = this.store.isGm() ? out : out.filter((l) => l.ownerParticipantId === me);
    if (!told.length) {
      return;
    }
    const names = [...new Set(told.map((l) => l.label))].join(', ');
    this.notices.info(`Lights went out: ${names}`, {
      label: 'Light a new one',
      run: () => void this.relight(told),
    });
  }

  private async relight(out: readonly LightOut[]): Promise<void> {
    for (const light of out) {
      try {
        await this.commands.relight(light.tokenId);
      } catch (e) {
        this.notices.error(errorText(e, `Could not light a new one for ${light.label}.`));
      }
    }
  }
}
