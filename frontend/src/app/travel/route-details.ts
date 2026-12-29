import { Component, computed, inject } from '@angular/core';
import { BoardJourney } from '../pages/board/board-journey';
import { BoardTravel } from '../pages/board/board-travel';
import { hexCount, hoursText, totalMinutes } from './travel-time';

/**
 * The way from the selected party to the hex picked on a travel map: how long it is and when the party would be there, for the
 * GM with the buttons to travel it, for a player with the one that suggests it.
 */
@Component({
  selector: 'app-route-details',
  template: `
    @if (journey.asked()) {
      @if (travel.severalParties()) {
        <span class="caps-label">{{ travel.party()?.name }}</span>
      }
      @if (journey.lookedAt(); as suggestion) {
        <span>
          {{ suggestion.name }} suggests this way.
          @if (!suggestion.route) {
            It cannot be gone like that; this is the quickest.
          }
        </span>
      }
      @if (journey.route(); as route) {
        <strong>
          {{ journey.guesses() ? 'About ' : '' }}{{ hours(route) }} ·
          {{ count(route.hexes.length) }}
          {{ how() }}
        </strong>
        <span class="hint">
          {{ journey.km() }} km{{ journey.arrival() ? ' · arrives ' + journey.arrival() : '' }}
        </span>
        @if (journey.guesses()) {
          <span class="hint">
            Unexplored hexes are counted as {{ route.way === 'BOAT' ? 'water' : 'plain' }}.
          </span>
        }
        @if (journey.breakdown().length > 1) {
          <details>
            <summary>How the time adds up</summary>
            <ul>
              @for (part of journey.breakdown(); track part.land) {
                <li>
                  <span>{{ part.land }} × {{ part.hexes }}</span
                  >&ngsp;
                  <span>{{ text(part.minutes) }}</span>
                </li>
              }
            </ul>
          </details>
        }
        @if (travel.mayChange()) {
          @if (!journey.mayTravel()) {
            <span class="hint">NPCs do not travel by the clock: place them where they are.</span>
          } @else if (!journey.shownToPlayers()) {
            <span class="hint">
              The map is hidden from the players: show it to travel, or place the party here.
            </span>
          } @else if (!journey.underWay()) {
            @if (journey.nightFalls()) {
              <span class="hint">Night falls on the way.</span>
            }
            <div class="buttons">
              <button type="button" class="small primary" (click)="journey.go(route)">
                Travel
              </button>
              @if (journey.untilNightfall(); as part) {
                <button
                  type="button"
                  class="small"
                  [title]="'Travel the ' + count(part.hexes.length) + ' reached before 18:00'"
                  (click)="journey.go(part)"
                >
                  Until nightfall
                </button>
              }
            </div>
          }
        } @else if (journey.maySuggest()) {
          <div class="buttons">
            <button
              type="button"
              class="small primary"
              title="Show this way to everybody, for the GM to follow"
              (click)="journey.suggest(route)"
            >
              Suggest this way
            </button>
          </div>
        }
      } @else {
        <span>No way there {{ how() }}.</span>
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
    .hint {
      margin: 0;
    }
    summary {
      cursor: pointer;
    }
    ul {
      margin: var(--space-xs) 0 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      justify-content: space-between;
      gap: var(--space-sm);
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
  `,
})
export class RouteDetails {
  protected readonly journey = inject(BoardJourney);
  protected readonly travel = inject(BoardTravel);
  protected readonly how = computed(() => (this.journey.way() === 'BOAT' ? 'by boat' : 'on foot'));
  protected readonly count = hexCount;
  protected readonly text = hoursText;

  protected hours(route: Parameters<typeof totalMinutes>[0]): string {
    return hoursText(totalMinutes(route));
  }
}
