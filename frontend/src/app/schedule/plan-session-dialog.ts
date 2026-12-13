import { Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorText } from '../core/api-error';
import { PlannedSession, Schedule, ScheduleChange } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import {
  clockTime,
  dateValue,
  dayName,
  dayWord,
  instantOf,
  isZone,
  lengthWords,
  suggestedStart,
  timeValue,
  wallOf,
  wallTime,
  WallTime,
  zonePlace,
  VIEWER_CLOCK,
} from '../core/session-times';
import { Modal, ModalActions } from '../ui/modal';
import { NoticeService } from '../ui/notices';

/** The lengths a session may be given, in minutes. */
export const SESSION_LENGTHS = [60, 90, 120, 150, 180, 210, 240, 300, 360, 480, 600, 720];
/** The length of a first session. */
const DEFAULT_MINUTES = 180;
/** Within this of a session's start, players' Google calendars may not catch up with a change in time. */
const SOON_MS = 24 * 60 * 60_000;

function sameWall(a: WallTime, b: WallTime): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute
  );
}

/**
 * GM: plans a session, or changes or cancels one, from the board's People box or the game's row on the home page:
 * its date, start and length in the campaign's clock (which the GM may change), and a line for the players. With a
 * Discord channel, a tick posts it there, ticked for a new session, a new time and a cancelling, and not for a new note
 * or length alone. A new session is suggested a week (or the last gap) after the last one. Says when a change is near
 * enough that players' Google calendars may not catch up, and what came of posting it.
 */
@Component({
  selector: 'app-plan-session-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="session() ? 'Change the session' : 'Plan the next session'"
      width="30rem"
      [closeOnBackdrop]="false"
      (cancelled)="closed.emit()"
    >
      <div class="fields">
        <label>
          <span>Date</span>
          <input type="date" name="date" [value]="date()" (input)="date.set(valueOf($event))" />
        </label>
        <label>
          <span>Start</span>
          <input type="time" name="time" [value]="time()" (input)="time.set(valueOf($event))" />
        </label>
        <label>
          <span>Length</span>
          <select name="length" (change)="minutes.set(+valueOf($event))">
            @for (length of lengths(); track length) {
              <option [value]="length" [selected]="length === minutes()">
                {{ lengthWords(length) }}
              </option>
            }
          </select>
        </label>
      </div>
      <p class="hint zone">
        Times in {{ place() }} time
        @if (!changingZone()) {
          ·
          <button
            type="button"
            class="link"
            title="The clock the date and start are in: the game's, for everybody's calendar"
            (click)="changingZone.set(true)"
          >
            Change
          </button>
        }
      </p>
      @if (changingZone()) {
        <label class="zone-field">
          <span>Time zone</span>
          <select name="zone" (change)="zone.set(valueOf($event))">
            @for (name of zones(); track name) {
              <option [value]="name" [selected]="name === zone()">{{ zoneLabel(name) }}</option>
            }
          </select>
        </label>
      }
      @if (yourTime(); as yours) {
        <p class="hint">That's {{ yours }} your time.</p>
      }
      <label class="note">
        <span>Note for the players <span class="optional">(optional)</span></span>
        <input
          name="note"
          maxlength="200"
          placeholder="Chapter 3: the crypt"
          [value]="note()"
          (input)="note.set(valueOf($event))"
        />
      </label>
      @if (schedule().discord === 'CONNECTED') {
        <label class="check">
          <input
            type="checkbox"
            name="post"
            [checked]="post()"
            (change)="postChosen.set(checkedOf($event))"
          />
          {{ session() ? 'Post the change in Discord' : 'Post in Discord' }}
        </label>
      } @else if (schedule().discord === 'STOPPED') {
        <p class="hint">
          Discord posts stopped: its webhook was deleted. Connect a new one on the Campaign page.
        </p>
      }
      @if (soon()) {
        <p class="banner warning">
          Players' Google calendars can take hours to catch up. Post it in Discord or tell them.
        </p>
      }
      @if (passed()) {
        <p class="problem" role="alert">That time has passed.</p>
      }
      @if (problem(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      @if (session(); as s) {
        @if (confirmingCancel()) {
          <div class="confirm-cancel" role="group" aria-label="Cancel the session">
            <p>Cancel the session of {{ dayOf(s) }}?</p>
            <button
              type="button"
              class="small danger"
              [disabled]="busy()"
              (click)="cancelSession(s)"
            >
              Cancel session
            </button>
            <button type="button" class="small" (click)="confirmingCancel.set(false)">
              Keep it
            </button>
          </div>
        } @else {
          <button type="button" class="link cancel-session" (click)="confirmingCancel.set(true)">
            Cancel this session...
          </button>
        }
      }
      <app-modal-actions>
        <button type="button" (click)="closed.emit()">Close</button>
        <button
          type="button"
          class="primary"
          [disabled]="busy() || !startAt() || passed()"
          (click)="save()"
        >
          {{ busy() ? 'Saving...' : 'Save' }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .fields {
      display: grid;
      grid-template-columns: 1fr auto auto;
      gap: var(--space-sm);
    }
    label {
      display: grid;
      gap: var(--space-xs);
    }
    .zone {
      margin: var(--space-sm) 0;
    }
    .zone-field,
    .note {
      margin-bottom: var(--space-sm);
    }
    .optional {
      color: var(--muted);
      font-weight: normal;
    }
    .check {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    .confirm-cancel {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
    }
    .confirm-cancel p {
      flex-basis: 100%;
      margin: 0;
    }
    .cancel-session {
      color: var(--muted);
    }
  `,
})
export class PlanSessionDialog {
  private readonly api = inject(ScheduleApiService);
  private readonly notices = inject(NoticeService);
  private readonly clock = inject(VIEWER_CLOCK);
  private readonly hour12 = this.clock.hour12;
  private readonly viewerZone = this.clock.zone;

  /** The game's login the GM plans as. */
  readonly participantId = input.required<string>();
  readonly schedule = input.required<Schedule>();
  /** The session to change; null to plan a new one. */
  readonly session = input<PlannedSession | null>(null);
  /** The campaign's name, for the text to copy for a chat. */
  readonly campaignName = input('');

  /** The game's sessions after a change, once it is saved. */
  readonly changed = output<Schedule>();
  readonly closed = output<void>();

  protected readonly lengthWords = lengthWords;
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);
  protected readonly changingZone = signal(false);
  protected readonly confirmingCancel = signal(false);
  /** The GM's own choice of posting in Discord; null while they have not made one. */
  protected readonly postChosen = signal<boolean | null>(null);

  /** The clock the session was planned in, or the game's, or the GM's own for a game's first. */
  private readonly firstZone = computed(() => {
    const zone = this.session()?.timeZone ?? this.schedule().timeZone ?? this.viewerZone;
    return isZone(zone) ? zone : this.viewerZone;
  });
  /** Its start as it was, or as suggested, in that clock. */
  private readonly firstStart = computed(
    () => {
      const session = this.session();
      const at = session
        ? new Date(session.startsAt)
        : suggestedStart(this.schedule().previousSlots, this.firstZone(), new Date());
      return wallTime(at, this.firstZone());
    },
    { equal: sameWall },
  );

  protected readonly zone = linkedSignal(() => this.firstZone());
  protected readonly date = linkedSignal(() => dateValue(this.firstStart()));
  protected readonly time = linkedSignal(() => timeValue(this.firstStart()));
  protected readonly minutes = linkedSignal(
    () =>
      this.session()?.minutes ??
      this.schedule()
        .sessions.filter((s) => !s.cancelled)
        .at(-1)?.minutes ??
      DEFAULT_MINUTES,
  );
  protected readonly note = linkedSignal(() => this.session()?.note ?? '');

  /** The lengths to choose from, with the session's own when it is none of them. */
  protected readonly lengths = computed(() => {
    const minutes = this.minutes();
    return SESSION_LENGTHS.includes(minutes)
      ? SESSION_LENGTHS
      : [...SESSION_LENGTHS, minutes].sort((a, b) => a - b);
  });
  protected readonly place = computed(() => zonePlace(this.zone()));
  /** The time zones to choose from: the game's, the GM's, and every other the browser knows. */
  protected readonly zones = computed(() => {
    const known = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    return [...new Set([this.zone(), this.viewerZone, ...(known ? known('timeZone') : [])])];
  });

  /** The start chosen; null while the date or time is not a whole one. */
  protected readonly startAt = computed(() => {
    const wall = wallOf(this.date(), this.time());
    return wall ? instantOf(wall, this.zone()) : null;
  });
  /** Whether the session chosen would be over already. */
  protected readonly passed = computed(() => {
    const start = this.startAt();
    return !!start && start.getTime() + this.minutes() * 60_000 <= Date.now();
  });
  /** Whether the session's time changes (a new one's always does). */
  private readonly retimed = computed(() => {
    const session = this.session();
    const start = this.startAt();
    return !session || !start || new Date(session.startsAt).getTime() !== start.getTime();
  });
  /** Whether to post it in Discord: the GM's choice, else for a new session or a new time. */
  protected readonly post = computed(() => this.postChosen() ?? this.retimed());
  /** Whether the session, as it was or as it will be, starts within a day: calendars may lag behind. */
  protected readonly soon = computed(() => {
    const now = Date.now();
    const starts = [this.startAt(), this.session() ? new Date(this.session()!.startsAt) : null];
    return (
      this.retimed() &&
      starts.some((start) => !!start && start.getTime() > now && start.getTime() - now < SOON_MS)
    );
  });
  /** The start in the GM's own clock, when that is another than the one it is planned in. */
  protected readonly yourTime = computed(() => {
    const start = this.startAt();
    if (!start || this.zone() === this.viewerZone) {
      return null;
    }
    const zoned = wallTime(start, this.zone());
    const mine = wallTime(start, this.viewerZone);
    return sameWall(zoned, mine)
      ? null
      : `${dayWord(start, this.viewerZone, new Date())}, ${clockTime(start, this.viewerZone, this.hour12)}`;
  });

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected checkedOf(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected zoneLabel(zone: string): string {
    return zone.replace(/_/g, ' ');
  }

  protected dayOf(session: PlannedSession): string {
    return dayName(new Date(session.startsAt), this.firstZone(), new Date());
  }

  protected async save(): Promise<void> {
    const start = this.startAt();
    if (!start) {
      return;
    }
    const session = this.session();
    const post = this.schedule().discord === 'CONNECTED' && this.post();
    const request = {
      startsAt: start.toISOString(),
      minutes: this.minutes(),
      timeZone: this.zone(),
      note: this.note().trim(),
      post,
    };
    await this.run(
      session
        ? this.api.change(this.participantId(), session.id, request)
        : this.api.plan(this.participantId(), request),
      session ? 'Session changed' : 'Session planned',
      start,
    );
  }

  protected async cancelSession(session: PlannedSession): Promise<void> {
    const post = this.schedule().discord === 'CONNECTED' && (this.postChosen() ?? true);
    await this.run(
      this.api.cancel(this.participantId(), session.id, post),
      'Session cancelled',
      null,
    );
  }

  /** Saves the change, and says what came of it; a session planned or moved can be copied for a chat. */
  private async run(
    call: ReturnType<ScheduleApiService['plan']>,
    done: string,
    start: Date | null,
  ): Promise<void> {
    this.busy.set(true);
    this.problem.set(null);
    try {
      const change = await firstValueFrom(call);
      this.tell(change, done, start);
      this.changed.emit(change.schedule);
    } catch (error) {
      this.problem.set(errorText(error, "Couldn't save the session."));
    } finally {
      this.busy.set(false);
    }
  }

  private tell(change: ScheduleChange, done: string, start: Date | null): void {
    if (change.posted === true) {
      this.notices.success(`${done} and posted in Discord.`);
    } else if (change.posted === false) {
      this.notices.warning(`${done}, but not posted in Discord: ${change.why ?? 'it failed'}`);
    } else if (start && this.schedule().discord !== 'CONNECTED') {
      const text = this.chatText(start);
      this.notices.info(`${done}.`, {
        label: 'Copy for chat',
        run: () => void navigator.clipboard?.writeText(text).catch(() => undefined),
      });
    } else {
      this.notices.success(`${done}.`);
    }
  }

  /** The session for a group chat, in the game's clock: "Next session of Kryptan: Fri 20 Dec, 19:00 Stockholm time." */
  private chatText(start: Date): string {
    const zone = this.zone();
    const name = this.campaignName().trim();
    const when = `${dayName(start, zone, new Date())}, ${clockTime(start, zone, this.hour12)}`;
    return `Next session${name ? ` of ${name}` : ''}: ${when} ${zonePlace(zone)} time.`;
  }
}
