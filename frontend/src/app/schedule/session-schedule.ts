import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorText } from '../core/api-error';
import { calendarLinks, downloadedVersion, noteDownload } from '../core/calendar-links';
import { PlannedSession, Schedule } from '../core/models';
import { ScheduleApiService, sessionCalendarUrl } from '../core/schedule-api.service';
import { clockTime, dayName, happenedWhen, sessionWhen, VIEWER_CLOCK } from '../core/session-times';
import { Menu, MenuItem } from '../ui/menu';
import { NoticeService } from '../ui/notices';
import { CalendarAddressDialog } from './calendar-address-dialog';
import { PlanSessionDialog } from './plan-session-dialog';

/** How often the lines look at the clock, so "Today" and "On now" follow it. */
const TICK_MS = 60_000;
/** Within this of its start, a player is told their Google calendar may still show a session's old time. */
const LAG_SHOWN_MS = 48 * 60 * 60_000;

/** A list of names as a sentence: "Bo", "Bo and Cy", "Bo, Cy and Di". */
export function namesSentence(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * A game's planned sessions, on its row of the home page and in the board's People box, for everybody in it: the next
 * one in their own clock (the game's beside it when that differs), marked when it was moved, with the GM's note and who
 * can't make it; a cancelled one until its time has passed; the ones after it. A player says they can't make it; the
 * GM plans, changes and cancels them (the plan dialog). "Add to calendar" subscribes their calendar to their feed, or
 * downloads just the one session; once a calendar has fetched the feed, it says it is in their calendar, and when the
 * session changed since Google's calendar last looked, that it may still show the old time.
 */
@Component({
  selector: 'app-session-schedule',
  imports: [Menu, MenuItem, PlanSessionDialog, CalendarAddressDialog],
  template: `
    @for (cancelled of cancelledOnes(); track cancelled.id) {
      <p class="cancelled">
        <span class="mark">Cancelled:</span> {{ when(cancelled) }}
        @if (!next()) {
          · no new date yet
        }
      </p>
    }
    @if (next(); as n) {
      <p class="next">
        <span class="label">Next session: </span>
        <strong class="when">{{ when(n) }}</strong>
        @if (n.movedFrom) {
          <span class="moved"> · moved from {{ movedFrom(n) }}</span>
        }
        @if (gm()) {
          <button type="button" class="link" (click)="edit(n)">Change</button>
        }
      </p>
      @if (n.note) {
        <p class="note">{{ n.note }}</p>
      }
      @if (othersAbsent(n).length) {
        <p class="absent">{{ namesSentence(othersAbsent(n)) }} can't make it.</p>
      }
      <div class="actions">
        @if (player()) {
          @if (n.absentYou) {
            <span class="you-absent">You can't make it</span>
            <button type="button" class="link" [disabled]="busy()" (click)="setAbsent(n, false)">
              I can after all
            </button>
          } @else {
            <button
              type="button"
              class="small"
              title="Tells the GM, and the game's Discord channel"
              [disabled]="busy()"
              (click)="setAbsent(n, true)"
            >
              Can't make it
            </button>
          }
        }
        @if (inCalendar()) {
          <button
            type="button"
            class="link in-calendar"
            [title]="checkedTitle()"
            (click)="addressOpen.set(true)"
          >
            In your calendar ✓
          </button>
        } @else {
          <app-menu label="Add to calendar">
            <div role="group" [attr.aria-label]="feedWords()">
              <p class="menu-heading" aria-hidden="true">{{ feedWords() }}</p>
              <button appMenuItem (click)="subscribe('google')">Add to Google Calendar</button>
              <button appMenuItem (click)="subscribe('webcal')">
                Add to Apple Calendar or Outlook
              </button>
              <button appMenuItem (click)="addressOpen.set(true)">Copy calendar address...</button>
            </div>
            <div role="separator"></div>
            <button appMenuItem title="One event; won't follow changes" (click)="download(n)">
              Download just this session (.ics)
            </button>
          </app-menu>
        }
      </div>
      @if (lagNote(n); as lag) {
        <p class="hint lag">{{ lag }}</p>
      }
      @if (stale(n)) {
        <p class="hint stale">
          Moved since you downloaded it ·
          <button type="button" class="link" (click)="download(n)">Download the new time</button>
        </p>
      }
    } @else if (!cancelledOnes().length) {
      <p class="none">
        No session planned{{ gm() ? '.' : ' yet.' }}
        @if (gm()) {
          <button type="button" class="link" (click)="planNew()">Plan next session</button>
        }
      </p>
    }
    @if (later().length) {
      <p class="then">
        Then:
        @for (session of later(); track session.id; let last = $last) {
          @if (gm()) {
            <button type="button" class="link" title="Change this session" (click)="edit(session)">
              {{ when(session) }}</button>{{ last ? '' : ', ' }}
          } @else {
            {{ when(session) }}{{ last ? '' : ', ' }}
          }
        }
      </p>
    }
    @if (gm() && (next() || cancelledOnes().length)) {
      <button type="button" class="link plan-another" (click)="planNew()">Plan next session</button>
    }
    @if (planning(); as p) {
      <!-- Loaded when it is first opened: it is seldom needed, and so stays out of the first page's bundle. -->
      @defer (on immediate) {
        <app-plan-session-dialog
          [participantId]="participantId()"
          [schedule]="schedule()"
          [session]="p.session"
          [campaignName]="campaignName()"
          (changed)="planned($event)"
          (closed)="planning.set(null)"
        />
      }
    }
    @if (addressOpen()) {
      <app-calendar-address-dialog
        [participantId]="participantId()"
        (closed)="addressOpen.set(false)"
      />
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    p {
      margin: 0;
    }
    .label {
      color: var(--muted);
    }
    .moved,
    .note,
    .absent,
    .then,
    .none {
      color: var(--muted);
    }
    .cancelled .mark {
      color: var(--danger, var(--muted));
      font-weight: 600;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
      margin-top: var(--space-2xs);
    }
    .plan-another {
      align-self: flex-start;
    }
    .next button,
    .none button {
      margin-left: var(--space-xs);
    }
  `,
})
export class SessionSchedule {
  private readonly api = inject(ScheduleApiService);
  private readonly notices = inject(NoticeService);
  private readonly clock = inject(VIEWER_CLOCK);
  private readonly zone = this.clock.zone;
  private readonly now = signal(Date.now());
  /** Bumped when a session is downloaded, so the "moved since" notes look at the browser again. */
  private readonly downloads = signal(0);

  /** The game's login the sessions are asked for as. */
  readonly participantId = input.required<string>();
  readonly schedule = input.required<Schedule>();
  readonly campaignName = input('');
  /** The name the viewer has in the game, left out of who can't make it (they are told so otherwise). */
  readonly displayName = input('');
  /** Whether a GM may plan here: not on the board as a player. */
  readonly canPlan = input(true);

  /** The game's sessions after a change made here. */
  readonly changed = output<Schedule>();

  protected readonly busy = signal(false);
  protected readonly planning = signal<{ session: PlannedSession | null } | null>(null);
  protected readonly addressOpen = signal(false);
  protected readonly namesSentence = namesSentence;

  protected readonly gm = computed(() => this.schedule().gm && this.canPlan());
  protected readonly player = computed(() => !this.schedule().gm);
  protected readonly cancelledOnes = computed(() =>
    this.schedule().sessions.filter((s) => s.cancelled),
  );
  private readonly held = computed(() => this.schedule().sessions.filter((s) => !s.cancelled));
  protected readonly next = computed(() => this.held()[0] ?? null);
  protected readonly later = computed(() => this.held().slice(1));
  /** Whether a calendar has fetched the viewer's feed: then the sessions are in it. */
  protected readonly inCalendar = computed(() => {
    const feed = this.schedule().feed;
    return !!feed && !!(feed.googleCheckedAt || feed.otherCheckedAt);
  });
  protected readonly feedWords = computed(() =>
    this.schedule().account
      ? "All your games' sessions, kept up to date"
      : "This game's sessions, kept up to date",
  );
  protected readonly checkedTitle = computed(() => {
    const feed = this.schedule().feed;
    const at = feed?.googleCheckedAt ?? feed?.otherCheckedAt;
    const who = feed?.googleCheckedAt ? 'Google Calendar' : 'Your calendar';
    return at
      ? `${who} last checked ${happenedWhen(new Date(at), new Date(this.now()), this.zone)}`
      : '';
  });

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  protected when(session: PlannedSession): string {
    return sessionWhen(session, new Date(this.now()), this.zone, this.schedule().timeZone);
  }

  /** Where a moved session was: its old day, or its old time when it stays on the same day. */
  protected movedFrom(session: PlannedSession): string {
    const now = new Date(this.now());
    const old = dayName(new Date(session.movedFrom!), this.zone, now);
    if (old !== dayName(new Date(session.startsAt), this.zone, now)) {
      return old;
    }
    return clockTime(new Date(session.movedFrom!), this.zone);
  }

  protected othersAbsent(session: PlannedSession): string[] {
    if (!session.absentYou) {
      return session.absent;
    }
    const others = [...session.absent];
    const mine = others.indexOf(this.displayName());
    if (mine >= 0) {
      others.splice(mine, 1);
    }
    return others;
  }

  /** That Google's calendar may still show the session as it was, when it changed since Google last fetched the feed. */
  protected lagNote(session: PlannedSession): string | null {
    const checked = this.schedule().feed?.googleCheckedAt;
    if (!checked || !session.movedFrom) {
      return null;
    }
    const start = new Date(session.startsAt).getTime();
    if (
      new Date(session.changedAt).getTime() <= new Date(checked).getTime() ||
      start - this.now() > LAG_SHOWN_MS
    ) {
      return null;
    }
    const old = new Date(session.movedFrom);
    const now = new Date(this.now());
    const at = clockTime(new Date(checked), this.zone);
    return `Your Google Calendar may still show ${dayName(old, this.zone, now)}, ${clockTime(old, this.zone)}. It last checked at ${at}.`;
  }

  /** Whether this browser downloaded the session before its time last changed. */
  protected stale(session: PlannedSession): boolean {
    this.downloads();
    const version = downloadedVersion(session.id);
    return version !== null && version < session.sequence && !this.inCalendar();
  }

  protected edit(session: PlannedSession): void {
    this.planning.set({ session });
  }

  protected planNew(): void {
    this.planning.set({ session: null });
  }

  protected planned(schedule: Schedule): void {
    this.planning.set(null);
    this.changed.emit(schedule);
  }

  protected async setAbsent(session: PlannedSession, absent: boolean): Promise<void> {
    this.busy.set(true);
    try {
      this.changed.emit(
        await firstValueFrom(this.api.absent(this.participantId(), session.id, absent)),
      );
    } catch (error) {
      this.notices.error(errorText(error, "Couldn't tell the GM."));
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Subscribes the viewer's calendar to their feed: Google's page in a new tab (opened at once, as a browser lets a
   * click open one only then, and sent on once the address is known), or webcal, which Apple's Calendar and Outlook
   * take.
   */
  protected async subscribe(kind: 'google' | 'webcal'): Promise<void> {
    const tab = kind === 'google' ? window.open('', '_blank') : null;
    try {
      const feed = await firstValueFrom(this.api.feed(this.participantId()));
      const links = calendarLinks(feed.path);
      if (tab) {
        tab.opener = null;
        tab.location.href = links.google;
      } else {
        location.href = links.webcal;
      }
    } catch (error) {
      tab?.close();
      this.notices.error(errorText(error, "Couldn't get your calendar address."));
    }
  }

  /** Downloads the one session as a calendar file, noting which version, to say later when it moved. */
  protected download(session: PlannedSession): void {
    const link = document.createElement('a');
    link.href = sessionCalendarUrl(this.participantId(), session.id);
    link.download = '';
    link.click();
    noteDownload(session.id, session.sequence);
    this.downloads.update((n) => n + 1);
  }
}
