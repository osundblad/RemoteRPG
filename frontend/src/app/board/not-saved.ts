import { Component, computed, effect, ElementRef, inject, input, signal } from '@angular/core';
import { startedWhen, isToday } from '../core/log-times';
import { Saving } from '../core/models';
import { clockTime, VIEWER_CLOCK } from '../core/session-times';
import { Icon } from '../ui/icon';

/**
 * GM: tells that the game has not been saved for a while, as when the database is away: "Not saved since 18:42", in a
 * quiet amber, as play goes on. Pressing it says what that means and what does not work meanwhile. It goes once the
 * server says that the game is saved again (which a notice tells, see BoardStore); its words stay until they are
 * closed when they are open then. While the connection is lost nobody knows, so nothing shows. A screen reader hears
 * once that it is so.
 */
@Component({
  selector: 'app-not-saved',
  imports: [Icon],
  host: {
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(keydown.escape)': 'close(true)',
  },
  template: `
    <span class="sr-only" role="status">
      @if (saving().unsavedSince) {
        The game is not saved since {{ since() }}. You can keep playing.
      }
    </span>
    @if (shown()) {
      <button
        type="button"
        class="small marker"
        aria-haspopup="dialog"
        [class.saved]="!saving().unsavedSince"
        [attr.aria-expanded]="open()"
        [attr.aria-label]="heading() + '. What this means'"
        [title]="tooltip()"
        (click)="open.set(!open())"
      >
        <app-icon [name]="saving().unsavedSince ? 'warning' : 'check'" [size]="16" />
        <span class="word">{{ heading() }}</span>
      </button>
      @if (open()) {
        <div class="words floating" role="dialog" [attr.aria-label]="heading()">
          @if (saving().unsavedSince) {
            <h3>{{ heading() }}</h3>
            <p>
              The server can't save right now. You can keep playing: it keeps trying, and saves the
              game as soon as it can.
            </p>
            <p>
              If the server stops before that, what has happened since {{ since() }} may be lost.
            </p>
            <p>
              Until then nobody new can join, and new maps, uploads and changed settings are
              refused. Showing or hiding a map and pausing the players still work, but come undone
              if the server stops.
            </p>
            <p>
              <strong>Stay in the campaign:</strong> you may not get back in until saving works
              again.
            </p>
          } @else {
            <p>{{ heading() }}.</p>
          }
        </div>
      }
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
    }
    /* Quieter than Reconnecting..., which is filled: here play goes on. */
    .marker {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      border-color: var(--warning);
      background: var(--warning-bg);
      white-space: nowrap;
    }
    .marker app-icon {
      color: var(--warning);
    }
    .marker.saved {
      border-color: var(--border);
      background: none;
    }
    .marker.saved app-icon {
      color: var(--muted);
    }
    .words {
      position: absolute;
      top: calc(100% + var(--space-xs));
      right: 0;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      width: 21rem;
      padding: var(--space-md);
      font-size: var(--text-sm);
    }
    h3,
    p {
      margin: 0;
    }
    h3 {
      font-size: var(--text-base);
    }
    /* As the page buttons beside it, whose words go where the bar would run out of room (see BoardHeader). */
    @media (max-width: 1100px) {
      .marker .word {
        display: none;
      }
    }
  `,
})
export class NotSaved {
  /** Whether the game is saved, as the server last said. */
  readonly saving = input.required<Saving>();
  /** Whether the connection is up: without it nobody knows. */
  readonly connected = input.required<boolean>();

  private readonly zone = inject(VIEWER_CLOCK).zone;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Whether the words are shown. */
  protected readonly open = signal(false);
  protected readonly shown = computed(
    () =>
      this.connected() &&
      (!!this.saving().unsavedSince || (this.open() && !!this.saving().savedAgainAt)),
  );
  protected readonly since = computed(() => this.time(this.saving().unsavedSince));
  protected readonly heading = computed(() =>
    this.saving().unsavedSince
      ? `Not saved since ${this.since()}`
      : `Saved again at ${this.time(this.saving().savedAgainAt)}`,
  );
  protected readonly tooltip = computed(() =>
    this.saving().unsavedSince
      ? "The server can't save the game right now. You can keep playing. Click to read more."
      : this.heading(),
  );

  constructor() {
    // Words for something no longer shown (the connection was lost, say) do not open by themselves the next time.
    effect(() => {
      if (!this.shown()) {
        this.open.set(false);
      }
    });
  }

  /** Closes the words; with {@code focus}, the focus goes back to the marker (Escape). */
  protected close(focus = false): void {
    if (!this.open()) {
      return;
    }
    this.open.set(false);
    if (focus) {
      this.host.nativeElement.querySelector<HTMLButtonElement>('.marker')?.focus();
    }
  }

  protected onDocumentPointerDown(event: PointerEvent): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) {
      this.open.set(false);
    }
  }

  /** "18:42", with its day when that is not today. */
  private time(moment: string | null): string {
    if (!moment) {
      return '';
    }
    const at = new Date(moment);
    const now = new Date();
    return isToday(at, now, this.zone) ? clockTime(at, this.zone) : startedWhen(at, now, this.zone);
  }
}
