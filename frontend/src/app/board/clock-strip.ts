import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Clock } from '../core/models';
import { Icon } from '../ui/icon';
import { NoticeService } from '../ui/notices';
import { ClockChanges } from './clock-changes';
import { clockTitle, mayFillClock } from '../core/clocks';
import { ClockPie } from './clock-pie';

/** The most clocks stacked on the board; the rest are behind "+N more". */
export const STRIP_MOST = 5;

/** How long a clock that just filled pulses, in milliseconds. */
const PULSE_MS = 1_200;

/**
 * The clocks on the board, stacked at the bottom left of the part of it in sight: each pie with its name beside it,
 * − and + on pointing at it for whoever may fill it, and a click opening it in the Clocks section. The GM sees the
 * ones on the board that are hidden from the players too, marked so. Every clock the viewer sees that fills up tells
 * so in a notice, and pulses once here.
 */
@Component({
  selector: 'app-clock-strip',
  imports: [ClockPie, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pinned().length) {
      <ul class="plain-list" aria-label="Clocks on the board">
        @for (clock of stacked(); track clock.id) {
          <li [class.pulse]="pulsing().has(clock.id)" [class.hidden-clock]="!clock.shown">
            <button
              type="button"
              class="clock"
              [title]="title(clock)"
              [attr.aria-label]="title(clock) + '. Open it in Clocks'"
              (click)="opened.emit(clock.id)"
            >
              <app-clock-pie
                [segments]="clock.segments"
                [filled]="clock.filled"
                [kind]="clock.kind"
                [size]="32"
              />
              <span class="name">{{ clock.name }}</span>
              @if (!clock.shown) {
                <app-icon name="eye-off" [size]="12" class="hidden-mark" />
              }
            </button>
            @if (mayFill(clock)) {
              <span class="steps">
                <button
                  type="button"
                  [attr.aria-label]="'Empty a segment of ' + clock.name"
                  title="Empty a segment"
                  [disabled]="clock.filled === 0"
                  (click)="changes.add(clock, -1)"
                >
                  −
                </button>
                <button
                  type="button"
                  [attr.aria-label]="'Fill a segment of ' + clock.name"
                  title="Fill a segment"
                  [disabled]="clock.filled >= clock.segments"
                  (click)="changes.add(clock, 1)"
                >
                  +
                </button>
              </span>
            }
          </li>
        }
      </ul>
      @if (pinned().length > most) {
        <button type="button" class="more" (click)="opened.emit(null)">
          +{{ pinned().length - most }} more
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2xs);
      pointer-events: none;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    li {
      display: flex;
      align-items: center;
      gap: var(--space-2xs);
      pointer-events: auto;
      max-width: 16rem;
      padding: 2px var(--space-xs) 2px 2px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--panel) 85%, transparent);
      border: 1px solid var(--border);
    }
    .clock {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      min-width: 0;
      padding: 0;
      border: none;
      background: none;
      color: inherit;
      font-size: var(--text-sm);
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .hidden-clock .name {
      color: var(--muted);
    }
    .hidden-mark {
      flex: none;
      color: var(--muted);
    }
    /* − and +, out of the way until the clock is pointed at or in focus. */
    .steps {
      display: none;
    }
    li:hover .steps,
    li:focus-within .steps {
      display: inline-flex;
    }
    .steps button {
      min-width: 1.6em;
      padding: 0 var(--space-2xs);
      border: none;
      background: none;
      color: var(--muted);
      font-size: 1rem;
    }
    .steps button:hover:not(:disabled) {
      color: inherit;
    }
    .more {
      pointer-events: auto;
      font-size: var(--text-sm);
    }
    li.pulse {
      animation: clock-full ${PULSE_MS}ms ease-out;
    }
    @keyframes clock-full {
      30% {
        transform: scale(1.12);
        box-shadow: 0 0 0 4px color-mix(in srgb, var(--gold) 60%, transparent);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      li.pulse {
        animation: none;
        outline: 2px solid var(--gold);
      }
    }
  `,
})
export class ClockStrip {
  /** The campaign's clocks the viewer may see, in the order they were made. */
  readonly clocks = input<readonly Clock[]>([]);
  /** Whether the viewer is the GM: every clock on the board, hidden ones too, and every one fillable. */
  readonly isGm = input(false);
  /** A clock was clicked (null: "+N more"): open the Clocks section at it. */
  readonly opened = output<string | null>();

  protected readonly changes = inject(ClockChanges);
  private readonly notices = inject(NoticeService);

  protected readonly most = STRIP_MOST;
  /** The clocks on the board for this viewer: the GM's pinned ones, a player's pinned and shown ones. */
  protected readonly pinned = computed(() =>
    this.clocks().filter((c) => c.pinned && (c.shown || this.isGm())),
  );
  protected readonly stacked = computed(() => this.pinned().slice(0, STRIP_MOST));
  /** The clocks that just filled up, pulsing. */
  protected readonly pulsing = signal<ReadonlySet<string>>(new Set());

  /** How much of each clock was filled when last seen: none before the first look, so the first fills nothing. */
  private seen: Map<string, number> | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor() {
    effect(() => this.watch(this.clocks()));
    inject(DestroyRef).onDestroy(() => this.timers.forEach(clearTimeout));
  }

  /** Whether the viewer may fill the clock: the GM any, a player a shown one the GM lets the players fill. */
  protected mayFill(clock: Clock): boolean {
    return mayFillClock(clock, this.isGm());
  }

  protected readonly title = clockTitle;

  /** Tells of each clock that filled up since it was last seen (not of one seen full from the start). */
  private watch(clocks: readonly Clock[]): void {
    const before = this.seen;
    this.seen = new Map(clocks.map((c) => [c.id, c.filled]));
    if (!before) {
      return;
    }
    for (const clock of clocks) {
      const was = before.get(clock.id);
      if (was !== undefined && was < clock.segments && clock.filled >= clock.segments) {
        this.notices.info(`Clock full: ${clock.name}`);
        this.pulse(clock.id);
      }
    }
  }

  private pulse(id: string): void {
    this.pulsing.update((s) => new Set(s).add(id));
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.pulsing.update((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }, PULSE_MS);
    this.timers.add(timer);
  }
}
