import { Component, computed, inject } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { TimeCommands } from '../core/commands/time-commands';
import {
  dayTimeText,
  DEFAULT_START,
  MAX_TIME,
  NO_TIME,
  parseClock,
  timeOf,
} from '../core/game-time';
import { GameTime } from '../core/models';
import { SaveBar } from '../ui/save-bar';
import { SaveRun } from '../ui/save-run';
import { CampaignDraft } from './campaign-draft';

/** The longest a round, a turn and a rest may take, as the server takes them. */
export const MAX_ROUND_SECONDS = 600;
export const MAX_TURN_MINUTES = 1440;
export const MAX_REST_MINUTES = 43_200;

/**
 * What the Time section edits: how the time is kept, without what it is now (which the GM moves on the board, and
 * which would start the draft again each time), and the day and time of day it starts at, before it first does.
 */
export interface TimeDraft {
  kept: boolean;
  playersSee: boolean;
  roundSeconds: number | null;
  turnMinutes: number | null;
  restMinutes: Record<string, number>;
  startDay: number | null;
  startClock: string;
}

/** The key of the lengths that names a rest, in any case, or undefined. */
function sameRest(restMinutes: Record<string, number>, rest: string): string | undefined {
  const name = rest.trim().toLowerCase();
  return Object.keys(restMinutes).find((key) => key.trim().toLowerCase() === name);
}

/** The draft of a saved time; it starts at Day 1, 08:00. */
export function timeDraft(time: GameTime): TimeDraft {
  return {
    kept: time.kept,
    playersSee: time.playersSee,
    roundSeconds: time.roundSeconds,
    turnMinutes: time.turnMinutes,
    restMinutes: { ...(time.restMinutes ?? {}) },
    startDay: 1,
    startClock: '08:00',
  };
}

/** Why a draft cannot be saved, or null; {@code started} once the time has a value, which leaves out where it starts. */
export function timeProblem(draft: TimeDraft, started: boolean): string | null {
  const whole = (n: number | null, max: number) =>
    n !== null && Number.isInteger(n) && n >= 1 && n <= max;
  if (!whole(draft.roundSeconds, MAX_ROUND_SECONDS)) {
    return `A round takes from 1 to ${MAX_ROUND_SECONDS} seconds.`;
  }
  if (draft.turnMinutes !== null && !whole(draft.turnMinutes, MAX_TURN_MINUTES)) {
    return `A turn takes from 1 to ${MAX_TURN_MINUTES} minutes, or leave it empty.`;
  }
  for (const [rest, minutes] of Object.entries(draft.restMinutes)) {
    if (!whole(minutes, MAX_REST_MINUTES)) {
      return `${rest} takes from 1 to ${MAX_REST_MINUTES} minutes, or leave it empty.`;
    }
  }
  if (
    !started &&
    draft.kept &&
    (!whole(draft.startDay, 100_000) || parseClock(draft.startClock) === null)
  ) {
    return 'The time starts on a day from 1, at a time such as 08:00.';
  }
  return null;
}

/** The time to save from a draft and the time saved: what it is now stays, and a time kept the first time starts. */
export function savedTime(draft: TimeDraft, stored: GameTime): GameTime {
  const start =
    draft.startDay !== null && parseClock(draft.startClock) !== null
      ? Math.min(timeOf(draft.startDay, parseClock(draft.startClock)!), MAX_TIME)
      : DEFAULT_START;
  return {
    kept: draft.kept,
    now: stored.now ?? (draft.kept ? start : null),
    playersSee: draft.playersSee,
    roundSeconds: draft.roundSeconds ?? NO_TIME.roundSeconds,
    turnMinutes: draft.turnMinutes,
    restMinutes: draft.restMinutes,
  };
}

/**
 * GM: the campaign's in-game time. Kept, it shows in the board's top bar (to the players too, unless they may not see
 * it), the GM moves it on there, and rounds of a fight, turns outside fights and rests move it on by themselves, as long
 * as they take; lights tokens carry may burn down in it. Before it is first kept, it says where it starts; after, what
 * it is now. Edited as a draft and saved for the whole campaign.
 */
@Component({
  selector: 'app-campaign-time-editor',
  imports: [SaveBar],
  template: `
    @let d = draft();
    <label class="check">
      <input type="checkbox" [checked]="d.kept" (change)="update({ kept: checked($event) })" />
      Keep in-game time
    </label>
    <p class="hint">
      The time shows in the board's top bar, and the GM moves it on there. Rounds, turns and rests
      move it on by themselves, and lights carried by PCs and NPCs can burn down.
    </p>
    @if (d.kept) {
      @if (now(); as at) {
        <p class="now">Now: {{ at }}</p>
      } @else {
        <div class="row">
          <label
            >Starts on day
            <input
              class="day"
              type="number"
              min="1"
              [value]="d.startDay ?? ''"
              (change)="update({ startDay: numberOf($event) })"
            />
          </label>
          <label
            >at
            <input
              class="clock"
              type="text"
              inputmode="numeric"
              placeholder="08:00"
              [value]="d.startClock"
              (change)="update({ startClock: textOf($event) })"
            />
          </label>
        </div>
      }
      <label class="check">
        <input
          type="checkbox"
          [checked]="d.playersSee"
          (change)="update({ playersSee: checked($event) })"
        />
        Players see the time
      </label>
      <div class="row">
        <label
          >A round takes (seconds)
          <input
            type="number"
            min="1"
            [max]="maxRound"
            [value]="d.roundSeconds ?? ''"
            (change)="update({ roundSeconds: numberOf($event) })"
          />
        </label>
        <label
          title="New turn outside a fight moves the time on this long; leave it empty when it does not"
          >A turn outside fights takes (minutes)
          <input
            type="number"
            min="1"
            [max]="maxTurn"
            [value]="d.turnMinutes ?? ''"
            (change)="update({ turnMinutes: numberOf($event) })"
          />
        </label>
      </div>
      @if (restNames().length) {
        <div class="row">
          @for (rest of restNames(); track rest) {
            <label
              >{{ rest }} takes (minutes)
              <input
                type="number"
                min="1"
                [max]="maxRest"
                [value]="minutesOf(d.restMinutes, rest) ?? ''"
                (change)="setRest(rest, numberOf($event))"
              />
            </label>
          }
        </div>
      } @else {
        <p class="hint">Rests, made in the Resources section, can take some time too.</p>
      }
    }
    <app-save-bar
      [dirty]="dirty()"
      [run]="saveRun"
      [problem]="problem()"
      (revert)="revert()"
      (save)="save()"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .hint,
    .now {
      margin: 0;
    }
    .check {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm) var(--space-md);
    }
    .row label {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs, 2px);
    }
    .row input {
      width: 8rem;
    }
    .row .day,
    .row .clock {
      width: 5rem;
    }
  `,
})
export class CampaignTimeEditor {
  private readonly store = inject(BoardStore);
  private readonly commands = inject(TimeCommands);

  protected readonly maxRound = MAX_ROUND_SECONDS;
  protected readonly maxTurn = MAX_TURN_MINUTES;
  protected readonly maxRest = MAX_REST_MINUTES;

  /** The time saved. */
  private readonly stored = computed(() => this.store.board()?.settings.time ?? NO_TIME);
  private readonly time = new CampaignDraft<TimeDraft>(() => timeDraft(this.stored()));
  /** What is being edited; starts again from the saved time whenever how it is kept changes. */
  protected readonly draft = this.time.draft;
  protected readonly dirty = this.time.dirty;
  protected readonly saveRun = new SaveRun();

  /** What the time is now, once it has started: "Day 3 · 14:20"; null before. */
  protected readonly now = computed(() => {
    const now = this.stored().now;
    return now === null ? null : dayTimeText(now);
  });
  /** The campaign's rests, each of which may take some time; and those that are gone but still have a length. */
  protected readonly restNames = computed(() => {
    const names = (this.store.board()?.rests ?? []).map((r) => r.name);
    const known = new Set(names.map((n) => n.trim().toLowerCase()));
    const gone = Object.keys(this.draft().restMinutes).filter(
      (n) => !known.has(n.trim().toLowerCase()),
    );
    return [...names, ...gone];
  });
  protected readonly problem = computed(() =>
    timeProblem(this.draft(), this.stored().now !== null),
  );

  protected update(change: Partial<TimeDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
    this.saveRun.error.set(null);
  }

  /** How long a rest takes, found by its name in any case, as the server finds it. */
  protected minutesOf(restMinutes: Record<string, number>, rest: string): number | null {
    const key = sameRest(restMinutes, rest);
    return key === undefined ? null : restMinutes[key];
  }

  /** Sets how long a rest takes, under its name as the campaign writes it now; empty: it takes no time. */
  protected setRest(rest: string, minutes: number | null): void {
    this.draft.update((d) => {
      const restMinutes = { ...d.restMinutes };
      const key = sameRest(restMinutes, rest);
      if (key !== undefined) {
        delete restMinutes[key];
      }
      if (minutes !== null) {
        restMinutes[rest] = minutes;
      }
      return { ...d, restMinutes };
    });
    this.saveRun.error.set(null);
  }

  protected revert(): void {
    this.time.revert();
    this.saveRun.error.set(null);
  }

  protected async save(): Promise<void> {
    await this.saveRun.run(
      () => this.commands.saveTime(savedTime(this.draft(), this.stored())),
      'Could not save the time.',
    );
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected textOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  /** A number field's value; null when it is empty. */
  protected numberOf(event: Event): number | null {
    const value = (event.target as HTMLInputElement).value.trim();
    return value === '' ? null : Number(value);
  }
}
