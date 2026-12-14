import { inject, Injectable } from '@angular/core';
import { errorText } from '../core/api-error';
import { ClockCommands } from '../core/commands/clock-commands';
import { Clock, ClockFilled } from '../core/models';
import { NoticeService } from '../ui/notices';

/** How a clock reads in a notice: its name and how much of it is filled ("Guards alerted 4/6"). */
export function clockText(clock: Pick<Clock, 'name' | 'segments'>, filled: number): string {
  return `${clock.name} ${filled}/${clock.segments}`;
}

/**
 * Fills a clock at once. A notice tells the change with Undo for as long as notices with a button stay, which puts
 * back what was filled (and strikes the Dice log line through, for a shown clock). One notice per clock: another
 * change while it is shown takes its place and keeps where the run of changes began, so several clicks are taken back
 * together. A refusal is told in a notice.
 */
@Injectable({ providedIn: 'root' })
export class ClockChanges {
  private readonly commands = inject(ClockCommands);
  private readonly notices = inject(NoticeService);
  /** The notice each clock last got, and how much of it was filled before the run of changes it tells. */
  private readonly told = new Map<string, { notice: number; from: number }>();

  /** Sets how many of the clock's segments are filled. */
  set(clock: Clock, value: number): Promise<void> {
    return this.change(clock, { value });
  }

  /** Fills (or, below 0, empties) that many more of the clock's segments. */
  add(clock: Clock, add: number): Promise<void> {
    return this.change(clock, { add });
  }

  private async change(clock: Clock, change: { value: number } | { add: number }): Promise<void> {
    let changed: ClockFilled;
    try {
      changed = await this.commands.fill(clock.id, change);
    } catch (e) {
      this.notices.error(errorText(e, `Could not change ${clock.name}.`));
      return;
    }
    const now = changed.clock.filled;
    const earlier = this.told.get(clock.id);
    const shown = earlier && this.notices.notices().some((n) => n.id === earlier.notice);
    if (shown) {
      this.notices.dismiss(earlier.notice);
    }
    // The Dice log line knows where it began; otherwise the run of changes this notice tells, or this one.
    const from = changed.from ?? (shown ? earlier.from : clock.filled);
    const line = changed.line;
    if (line === null && from === now) {
      this.told.delete(clock.id);
      return;
    }
    const notice = this.notices.info(
      `${changed.clock.name} ${from}/${changed.clock.segments} → ${now}/${changed.clock.segments}`,
      {
        label: 'Undo',
        run: () => {
          this.told.delete(clock.id);
          void this.undo(changed.clock, line, from);
        },
      },
    );
    this.told.set(clock.id, { notice, from });
  }

  private async undo(clock: Clock, line: string | null, from: number): Promise<void> {
    try {
      await this.commands.fill(clock.id, { value: from, ...(line === null ? {} : { undo: line }) });
    } catch (e) {
      this.notices.error(errorText(e, `Could not take back the change of ${clock.name}.`));
    }
  }
}
