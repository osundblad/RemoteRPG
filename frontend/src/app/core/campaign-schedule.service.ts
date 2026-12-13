import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BoardStore } from './board.store';
import { Schedule } from './models';
import { ScheduleApiService } from './schedule-api.service';

/**
 * The board's game's planned sessions, for its People box: loaded as they are asked for, and again whenever the server
 * says they changed (a GM planned one, a player can't make it), once they have been loaded.
 */
@Injectable({ providedIn: 'root' })
export class CampaignSchedule {
  private readonly api = inject(ScheduleApiService);
  private readonly store = inject(BoardStore);
  /** The sessions as last heard of, with the login they are of. */
  private readonly loaded = signal<{ participantId: string; schedule: Schedule } | null>(null);

  /** The game's sessions as last heard of; null until they are loaded (in another game too). */
  readonly schedule = computed(() => {
    const loaded = this.loaded();
    return loaded && loaded.participantId === this.store.me()?.participantId
      ? loaded.schedule
      : null;
  });

  constructor() {
    effect(() => {
      if (this.store.scheduleChanged() > 0 && untracked(this.schedule) !== null) {
        void untracked(() => this.load()).catch(() => undefined);
      }
    });
  }

  /** Loads the sessions from the server. */
  async load(): Promise<Schedule | null> {
    const participantId = this.store.me()?.participantId;
    if (!participantId) {
      return null;
    }
    const schedule = await firstValueFrom(this.api.schedule(participantId));
    this.keep(participantId, schedule);
    return schedule;
  }

  /** Keeps the sessions after a change made here, as the server answered it. */
  set(schedule: Schedule): void {
    const participantId = this.store.me()?.participantId;
    if (participantId) {
      this.keep(participantId, schedule);
    }
  }

  private keep(participantId: string, schedule: Schedule): void {
    // An answer for a login the board has left by now is dropped.
    if (this.store.me()?.participantId === participantId) {
      this.loaded.set({ participantId, schedule });
    }
  }
}
