import { Component, computed, inject, input, OnInit, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { errorText } from '../core/api-error';
import { calendarLinks } from '../core/calendar-links';
import { CalendarFeed } from '../core/models';
import { ScheduleApiService } from '../core/schedule-api.service';
import { happenedWhen, VIEWER_CLOCK } from '../core/session-times';
import { CopyButton } from '../ui/copy-button';
import { Modal, ModalActions } from '../ui/modal';

/**
 * Someone's calendar address (see CalendarFeeds on the server), from a game's "Add to calendar" menu or, signed in,
 * the account menu: the address to copy, and the buttons that subscribe Google's calendar or Apple's and Outlook's to
 * it; when a calendar last fetched it; and making a new address, which stops the old one in every calendar at once.
 * Made the first time it is asked for.
 */
@Component({
  selector: 'app-calendar-address-dialog',
  imports: [Modal, ModalActions, CopyButton],
  template: `
    <app-modal heading="Your calendar address" width="32rem" (cancelled)="closed.emit()">
      @if (feed(); as f) {
        <p>
          {{
            f.kind === 'ACCOUNT'
              ? "All your games' sessions, kept up to date in your calendar."
              : "This game's sessions, kept up to date in your calendar."
          }}
        </p>
        <div class="address">
          <input
            type="text"
            readonly
            name="address"
            aria-label="Calendar address"
            [value]="links()!.https"
            (focus)="select($event)"
          />
          <app-copy-button [text]="links()!.https" label="Copy" fieldLabel="Calendar address" />
        </div>
        <div class="subscribe">
          <a class="button small" [href]="links()!.google" target="_blank" rel="noopener"
            >Add to Google Calendar</a
          >
          <a class="button small" [href]="links()!.webcal">Add to Apple Calendar or Outlook</a>
        </div>
        <p class="hint">
          Personal to you: it shows
          {{ f.kind === 'ACCOUNT' ? "your games' names" : "the game's name" }}, times and notes.
          Don't post it; the other players get their own from the game.
        </p>
        <p class="hint checked" role="status">{{ checked() }}</p>
        @if (renewing()) {
          <div class="renew" role="group" aria-label="Make a new address">
            <p>
              The old address stops at once, in every calendar using it, on all your devices. You'll
              add the new one afterwards.
            </p>
            <button type="button" class="small danger" [disabled]="busy()" (click)="renew()">
              Make new address
            </button>
            <button type="button" class="small" (click)="renewing.set(false)">Keep this one</button>
          </div>
        } @else {
          <button type="button" class="link quiet" (click)="renewing.set(true)">
            Make a new address...
          </button>
        }
      } @else if (!problem()) {
        <p class="hint" role="status">Finding your address...</p>
      }
      @if (problem(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button type="button" (click)="closed.emit()">Close</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .address {
      display: flex;
      gap: var(--space-sm);
      align-items: center;
    }
    .address input {
      flex: 1;
      min-width: 0;
      font-family: var(--font-mono, monospace);
      font-size: var(--text-sm);
    }
    .subscribe {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      margin: var(--space-sm) 0;
    }
    .renew {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
      padding: var(--space-sm);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
    }
    .renew p {
      flex-basis: 100%;
      margin: 0;
    }
    .quiet {
      color: var(--muted);
    }
  `,
})
export class CalendarAddressDialog implements OnInit {
  private readonly api = inject(ScheduleApiService);
  private readonly clock = inject(VIEWER_CLOCK);

  /** The game's login whose feed it is (the user's, when they are signed in); null for the signed-in user's own. */
  readonly participantId = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly feed = signal<CalendarFeed | null>(null);
  protected readonly problem = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly renewing = signal(false);
  protected readonly links = computed(() => {
    const feed = this.feed();
    return feed ? calendarLinks(feed.path) : null;
  });
  /** When a calendar last fetched it, Google's first, as Google's is the slow one. */
  protected readonly checked = computed(() => {
    const feed = this.feed();
    const when = (at: string) =>
      happenedWhen(new Date(at), new Date(), this.clock.zone, this.clock.hour12);
    if (feed?.googleCheckedAt) {
      return `Google Calendar last checked it ${when(feed.googleCheckedAt)}.`;
    }
    if (feed?.otherCheckedAt) {
      return `A calendar last checked it ${when(feed.otherCheckedAt)}.`;
    }
    return 'No calendar has used it yet.';
  });

  async ngOnInit(): Promise<void> {
    await this.load(false);
  }

  protected select(event: Event): void {
    (event.target as HTMLInputElement).select();
  }

  protected async renew(): Promise<void> {
    this.renewing.set(false);
    await this.load(true);
  }

  private async load(renew: boolean): Promise<void> {
    const participantId = this.participantId();
    this.busy.set(true);
    this.problem.set(null);
    try {
      this.feed.set(
        await firstValueFrom(
          participantId
            ? renew
              ? this.api.newFeed(participantId)
              : this.api.feed(participantId)
            : renew
              ? this.api.myNewFeed()
              : this.api.myFeed(),
        ),
      );
    } catch (error) {
      this.problem.set(errorText(error, "Couldn't get your calendar address."));
    } finally {
      this.busy.set(false);
    }
  }
}
