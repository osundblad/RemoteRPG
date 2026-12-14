import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import {
  dayAndMinute,
  dayTimeText,
  DAY,
  HOUR,
  isNight,
  MAX_TIME,
  MINUTE,
  nextMorning,
  parseClock,
  parseDuration,
  timeOf,
  timeRunning,
} from '../../core/game-time';
import { GameTime } from '../../core/models';
import { Icon } from '../../ui/icon';
import { menuItemFor } from '../../ui/menu-keys';
import { NoticeService } from '../../ui/notices';
import { TimeChanges } from './time-changes';

/**
 * The campaign's in-game time in the top bar while the GM keeps it: a sun by day and a moon by night, and "Day 3 ·
 * 14:20". The GM's is a menu that moves it on (10 minutes, an hour, to the next morning, a day, or a while typed, also
 * back) or sets the day and time, and shows a slashed eye while the players do not see it. A player sees the time, while
 * the GM lets them.
 */
@Component({
  selector: 'app-board-time',
  imports: [Icon, NgTemplateOutlet],
  template: `
    @let now = shownNow();
    @if (now !== null) {
      @if (isGm()) {
        <span class="time-menu">
          <button
            #timeButton
            type="button"
            class="small time"
            aria-haspopup="menu"
            [attr.aria-expanded]="open()"
            [attr.aria-label]="'In-game time: ' + text()"
            [title]="gmTitle()"
            (click)="toggle()"
            (keydown.arrowdown)="$event.preventDefault(); openMenu()"
          >
            <ng-container *ngTemplateOutlet="sky" />
            <span class="text">{{ text() }}</span>
            @if (!time()?.playersSee) {
              <app-icon class="hidden-mark" name="eye-off" [size]="14" />
            }
          </button>
          @if (open()) {
            <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
            <div
              class="time-list floating"
              role="menu"
              aria-label="Move the time"
              (keydown)="menuKey($event)"
            >
              <button #item type="button" role="menuitem" (click)="by(10 * minute)">
                +10 minutes
              </button>
              <button #item type="button" role="menuitem" (click)="by(hour)">+1 hour</button>
              <button #item type="button" role="menuitem" (click)="toTime(morning())">
                Next morning (06:00)
              </button>
              <button #item type="button" role="menuitem" (click)="by(day)">+1 day</button>
              <div class="menu-divider" role="separator"></div>
              <form class="row" (submit)="$event.preventDefault(); other(otherField.value)">
                <input
                  #otherField
                  type="text"
                  aria-label="Move the time by"
                  placeholder="2h 30m, or -15m"
                  title="How long to move the time on: 2h 30m, 45m, 1d, or a number of minutes; -15m moves it back"
                />
                <button type="submit" class="small">Move</button>
              </form>
              <button
                #item
                type="button"
                role="menuitem"
                [attr.aria-expanded]="setting()"
                (click)="setting.set(!setting())"
              >
                Set day and time…
              </button>
              @if (setting()) {
                <form
                  class="row"
                  (submit)="$event.preventDefault(); set(dayField.value, clockField.value)"
                >
                  <label
                    >Day
                    <input #dayField class="day" type="number" min="1" [value]="current().day" />
                  </label>
                  <label
                    >Time
                    <input
                      #clockField
                      class="clock"
                      type="text"
                      inputmode="numeric"
                      placeholder="14:20"
                      [value]="current().clock"
                    />
                  </label>
                  <button type="submit" class="small">Set</button>
                </form>
              }
            </div>
          }
        </span>
      } @else {
        <span
          class="time"
          role="img"
          [attr.aria-label]="'In-game time: ' + text()"
          title="In-game time. The GM moves it on."
        >
          <ng-container *ngTemplateOutlet="sky" />
          <span class="text">{{ text() }}</span>
        </span>
      }
    }
    <ng-template #sky>
      @if (night()) {
        <app-icon name="moon" [size]="14" />
      } @else {
        <svg
          class="sun"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="4" />
          <path
            d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
          />
        </svg>
      }
    </ng-template>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .time-menu {
      position: relative;
    }
    .time {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    span.time {
      padding: 0 var(--space-xs);
      font-size: var(--text-sm);
    }
    .hidden-mark {
      color: var(--muted);
    }
    .time-list {
      position: absolute;
      top: calc(100% + var(--space-xs));
      left: 0;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      width: 16rem;
      padding: var(--space-xs);
    }
    .time-list [role='menuitem'] {
      padding: var(--space-sm) var(--space-md);
      border: none;
      border-radius: var(--radius);
      background: none;
      color: inherit;
      font-size: var(--text-sm);
      text-align: left;
    }
    .time-list [role='menuitem']:hover,
    .time-list [role='menuitem']:focus-visible {
      background: var(--tint);
    }
    .row {
      display: flex;
      align-items: end;
      gap: var(--space-xs);
      padding: var(--space-xs) var(--space-md);
      font-size: var(--text-sm);
    }
    .row input[type='text']:not(.clock) {
      flex: 1;
      min-width: 0;
    }
    .row label {
      display: flex;
      flex-direction: column;
    }
    .day {
      width: 5rem;
    }
    .clock {
      width: 4.5rem;
    }
    .menu-divider {
      height: 1px;
      margin: var(--space-xs) 0;
      background: var(--border);
    }
  `,
})
export class BoardTime {
  /** The campaign's in-game time, as the viewer gets it (a player's has no {@code now} while they may not see it). */
  readonly time = input<GameTime | null | undefined>(null);
  readonly isGm = input(false);

  private readonly changes = inject(TimeChanges);
  private readonly notices = inject(NoticeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly minute = MINUTE;
  protected readonly hour = HOUR;
  protected readonly day = DAY;

  /** The time now while it shows, else null. */
  protected readonly shownNow = computed(() => {
    const time = this.time();
    return timeRunning(time) ? time.now : null;
  });
  protected readonly text = computed(() => dayTimeText(this.shownNow() ?? 0));
  protected readonly night = computed(() => isNight(this.shownNow() ?? 0));
  protected readonly morning = computed(() => nextMorning(this.shownNow() ?? 0));
  /** The day and time of day now, for the fields that set them. */
  protected readonly current = computed(() => {
    const { day, minute } = dayAndMinute(this.shownNow() ?? 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return { day, clock: `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}` };
  });
  protected readonly gmTitle = computed(
    () =>
      `In-game time: move it on, or set it` +
      (this.time()?.playersSee ? '' : '. The players do not see it.'),
  );

  /** Whether the GM's menu is open, and the fields that set the day and time in it. */
  protected readonly open = signal(false);
  protected readonly setting = signal(false);
  private readonly button = viewChild<ElementRef<HTMLButtonElement>>('timeButton');
  private readonly items = viewChildren<ElementRef<HTMLElement>>('item');

  constructor() {
    // Only an open menu listens to the page: Escape or a click outside closes it.
    effect((onCleanup) => {
      if (!this.open()) {
        return;
      }
      const onKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          this.close();
        }
      };
      const onClick = (event: MouseEvent) => {
        if (!this.host.nativeElement.contains(event.target as Node)) {
          this.open.set(false);
        }
      };
      document.addEventListener('keydown', onKeydown);
      document.addEventListener('click', onClick);
      onCleanup(() => {
        document.removeEventListener('keydown', onKeydown);
        document.removeEventListener('click', onClick);
      });
    });
  }

  protected toggle(): void {
    if (this.open()) {
      this.open.set(false);
    } else {
      this.openMenu();
    }
  }

  /** Opens the menu with its first item in focus. */
  protected openMenu(): void {
    this.setting.set(false);
    this.open.set(true);
    // The items only exist after the next render.
    setTimeout(() => this.items()[0]?.nativeElement.focus());
  }

  private close(): void {
    this.open.set(false);
    this.button()?.nativeElement.focus();
  }

  /** Up and Down go round the menu's items, Home and End to the first and the last; not while typing in a field. */
  protected menuKey(event: KeyboardEvent): void {
    if ((event.target as HTMLElement).tagName === 'INPUT') {
      return;
    }
    const to = menuItemFor(
      event.key,
      this.items().map((i) => i.nativeElement),
    );
    if (to) {
      event.preventDefault();
      to.focus();
    }
  }

  protected by(seconds: number): void {
    this.close();
    void this.changes.by(seconds);
  }

  protected toTime(time: number): void {
    this.close();
    void this.changes.to(time);
  }

  /** Moves the time by a while typed: "2h 30m", "-15m"; anything else is told, and the menu stays. */
  protected other(text: string): void {
    const seconds = parseDuration(text);
    if (seconds === null || seconds === 0) {
      this.notices.error('Type how long, as 2h 30m, 45m or 1d; -15m moves the time back.');
      return;
    }
    this.by(seconds);
  }

  /** Sets the day and the time of day typed (14:20). */
  protected set(dayText: string, clockText: string): void {
    const day = Number(dayText);
    const minute = parseClock(clockText);
    if (!Number.isInteger(day) || day < 1 || minute === null) {
      this.notices.error('Type a day from 1 and a time as 14:20.');
      return;
    }
    this.toTime(Math.min(timeOf(day, minute), MAX_TIME));
  }
}
