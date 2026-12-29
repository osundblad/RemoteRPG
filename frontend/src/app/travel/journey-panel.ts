import { Component, computed, inject } from '@angular/core';
import type { TravelWay } from '../core/models';
import { BoardJourney, SuggestedWay } from '../pages/board/board-journey';
import { BoardTravel } from '../pages/board/board-travel';
import { SegmentedControl, SegmentOption } from '../ui/segmented-control';
import { hexCount, hoursText, totalMinutes } from './travel-time';

const WAYS: readonly SegmentOption<TravelWay>[] = [
  { value: 'FOOT', label: 'On foot', text: 'On foot', title: 'Over land; roads are quicker' },
  {
    value: 'BOAT',
    label: 'By boat',
    text: 'By boat',
    title: 'Over water, from one shore to another',
  },
];

/**
 * In the Travel section: how the selected party travels, and the routes the players suggest (for a player their own),
 * while there are several parties with whom each is for.
 */
@Component({
  selector: 'app-journey-panel',
  imports: [SegmentedControl],
  template: `
    @if (started()) {
      <app-segmented-control
        label="How the party travels"
        fitWords
        [options]="ways"
        [value]="journey.way()"
        (picked)="journey.way.set($event)"
      />
    }
    @if (travel.isGm()) {
      @if (journey.suggestions().length) {
        <section class="box" aria-label="The players suggest">
          <h3 class="caps-label">The players suggest</h3>
          <ul>
            @for (way of journey.suggestions(); track way.participantId) {
              <li>
                <span class="who">
                  <span class="dot" [style.background]="way.color"></span>
                  <span>{{ way.name }}: {{ told(way) }}</span>
                </span>
                <span class="buttons">
                  <button type="button" class="small" (click)="journey.look(way)">Show</button>
                  <button
                    type="button"
                    class="small"
                    (click)="journey.dismiss(way.participantId)"
                    [attr.aria-label]="'Dismiss the suggestion of ' + way.name"
                  >
                    Dismiss
                  </button>
                </span>
              </li>
            }
          </ul>
        </section>
      }
    } @else if (journey.mySuggestion(); as mine) {
      <section class="box" aria-label="Your suggestion">
        <h3 class="caps-label">Your suggestion</h3>
        <span>{{ told(mine) }}</span>
        <button type="button" class="small" (click)="journey.dismiss()">
          Remove my suggestion
        </button>
      </section>
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .box {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      padding: var(--space-sm);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      font-size: var(--text-sm);
      overflow-wrap: anywhere;
    }
    h3,
    ul {
      margin: 0;
      padding: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
      list-style: none;
    }
    li {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs);
    }
    .who {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .dot {
      flex: none;
      width: 0.7em;
      height: 0.7em;
      border-radius: 50%;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
  `,
})
export class JourneyPanel {
  protected readonly travel = inject(BoardTravel);
  protected readonly journey = inject(BoardJourney);
  protected readonly ways = WAYS;
  protected readonly started = computed(() => this.travel.party()?.hex != null);

  protected told({ route, hexes, way, party }: SuggestedWay): string {
    const whom = this.travel.severalParties() ? `${party.name}, ` : '';
    const how = way === 'BOAT' ? ' by boat' : '';
    return route
      ? `${whom}${hexCount(hexes.length)}${how}, ${hoursText(totalMinutes(route))}`
      : `${whom}${hexCount(hexes.length)}${how}, not possible that way`;
  }
}
