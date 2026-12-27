import { Component, computed, inject } from '@angular/core';
import { MAP_FOLDS_KEY, SheetSection } from '../board/panels/sheet-section';
import { MINUTE, parseDuration } from '../core/game-time';
import type { TravelTimes } from '../core/models';
import { BoardTravel } from '../pages/board/board-travel';
import { valueOf } from '../ui/dom-events';
import { NoticeService } from '../ui/notices';
import { TERRAINS, VEGETATIONS } from './land-kinds';
import { hoursText, timesOf } from './travel-time';

/** The least and the most the server takes. */
const MAX_MINUTES = 7 * 24 * 60;
const MAX_KM = 1000;
const MIN_PERCENT = 10;
const MAX_PERCENT = 1000;

/** What slows the party, or may. */
const KINDS = [
  ...TERRAINS.flatMap(({ key, name }) => (key ? [{ of: 'terrain' as const, key, name }] : [])),
  ...VEGETATIONS.flatMap(({ key, name }) =>
    key ? [{ of: 'vegetation' as const, key, name }] : [],
  ),
];
type Kind = (typeof KINDS)[number];

/** GM: how long the hexes of the travel map shown take to travel, in the Map section. */
@Component({
  selector: 'app-travel-times-panel',
  imports: [SheetSection],
  template: `
    @if (times(); as now) {
      <app-sheet-section
        role="group"
        aria-label="Travel times"
        heading="Travel times"
        rememberAs="travel-times"
        startFolded
        [rememberIn]="foldsKey"
      >
        <label class="row">
          <span>A plain hex, or by road</span>
          <input
            type="text"
            maxlength="20"
            title="A time, as 2 h or 1 h 30 min"
            [value]="text(now.hexMinutes)"
            (change)="setMinutes('hexMinutes', $event)"
          />
        </label>
        <label class="row">
          <span>A hex by boat</span>
          <input
            type="text"
            maxlength="20"
            title="A time, as 2 h or 1 h 30 min"
            [value]="text(now.waterMinutes)"
            (change)="setMinutes('waterMinutes', $event)"
          />
        </label>
        <label class="row">
          <span>Kilometers across a hex</span>
          <input type="number" min="1" [max]="maxKm" [value]="now.hexKm" (change)="setKm($event)" />
        </label>
        <p class="hint">
          In percent of a plain hex. A hex takes its terrain times its vegetation: a forest of 150%
          on hills of 150% takes 225%.
        </p>
        @for (kind of kinds; track kind.key) {
          <label class="row">
            <span>{{ kind.name }}</span>
            <input
              type="number"
              [min]="minPercent"
              [max]="maxPercent"
              step="10"
              [value]="percent(now, kind)"
              (change)="setPercent(kind, $event)"
            />
          </label>
        }
      </app-sheet-section>
    }
  `,
  styles: `
    app-sheet-section {
      --section-gap: var(--space-xs);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-sm);
      font-size: var(--text-sm);
    }
    .row input {
      flex: none;
      width: 6.5rem;
    }
    .hint {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class TravelTimesPanel {
  protected readonly travel = inject(BoardTravel);
  private readonly notices = inject(NoticeService);
  protected readonly foldsKey = MAP_FOLDS_KEY;
  protected readonly text = hoursText;
  protected readonly maxKm = MAX_KM;
  protected readonly minPercent = MIN_PERCENT;
  protected readonly maxPercent = MAX_PERCENT;
  protected readonly times = computed(() => {
    const travel = this.travel.travel();
    return travel && timesOf(travel);
  });
  protected readonly kinds = KINDS;

  protected percent(times: TravelTimes, { of, key }: Kind): number {
    return (times[of] as Partial<Record<string, number>>)[key] ?? 100;
  }

  protected setMinutes(field: 'hexMinutes' | 'waterMinutes', event: Event): void {
    const minutes = Math.round((parseDuration(valueOf(event)) ?? 0) / MINUTE);
    if (minutes < 1 || minutes > MAX_MINUTES) {
      this.refuse(event, field, 'Write a time from 1 minute to a week, as 2 h or 1 h 30 min.');
      return;
    }
    this.travel.setTimes({ [field]: minutes });
    (event.target as HTMLInputElement).value = hoursText(minutes);
  }

  protected setKm(event: Event): void {
    const hexKm = this.whole(event, 1, MAX_KM);
    if (hexKm === null) {
      this.refuse(event, 'hexKm', `A hex is from 1 to ${MAX_KM} km across.`);
      return;
    }
    this.travel.setTimes({ hexKm });
  }

  protected setPercent(kind: Kind, event: Event): void {
    const percent = this.whole(event, MIN_PERCENT, MAX_PERCENT);
    const times = this.times();
    if (percent === null || !times) {
      const told = `Write a percentage from ${MIN_PERCENT} to ${MAX_PERCENT}.`;
      (event.target as HTMLInputElement).value = times ? `${this.percent(times, kind)}` : '';
      this.notices.info(told);
      return;
    }
    this.travel.setTimes({ [kind.of]: { ...times[kind.of], [kind.key]: percent } });
  }

  private whole(event: Event, least: number, most: number): number | null {
    const value = Number(valueOf(event));
    return Number.isInteger(value) && value >= least && value <= most ? value : null;
  }

  /** Puts back what the field held, and says what goes there. */
  private refuse(event: Event, field: 'hexMinutes' | 'waterMinutes' | 'hexKm', told: string): void {
    const now = this.times()?.[field] ?? 0;
    (event.target as HTMLInputElement).value = field === 'hexKm' ? `${now}` : hoursText(now);
    this.notices.info(told);
  }
}
