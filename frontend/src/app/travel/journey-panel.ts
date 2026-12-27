import { Component, computed, inject } from '@angular/core';
import { offeredRests, RestButton } from '../board/panels/rest-button';
import { BoardStore } from '../core/board.store';
import type { TravelWay } from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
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
 * In the Travel section: how the party travels, the routes the players suggest (for a player their own), and who the
 * party is: a click on a PC opens its sheet, and the GM gives them all a rest.
 */
@Component({
  selector: 'app-journey-panel',
  imports: [RestButton, SegmentedControl],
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
    @if (journey.party().length) {
      <section class="box" [attr.aria-label]="partyTitle()">
        <h3 class="caps-label">{{ partyTitle() }}</h3>
        <ul>
          @for (pc of journey.party(); track pc.id) {
            <li>
              <button
                type="button"
                class="small pc"
                title="Open the sheet"
                (click)="actions.openSheetWindow(pc.id)"
              >
                <span class="dot" [style.background]="pc.color"></span>
                <span>{{ pc.label }}</span>
              </button>
            </li>
          }
        </ul>
        @if (restMap(); as mapId) {
          <app-rest-button
            [rests]="board()?.rests ?? []"
            [resources]="board()?.resources ?? []"
            [pcs]="names()"
            [mapId]="mapId"
            [time]="board()?.settings?.time ?? null"
          />
        }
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
    .who,
    .pc {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .pc {
      width: 100%;
      text-align: left;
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
  private readonly store = inject(BoardStore);
  protected readonly actions = inject(BoardActions);
  protected readonly travel = inject(BoardTravel);
  protected readonly journey = inject(BoardJourney);
  protected readonly ways = WAYS;
  protected readonly board = this.store.board;
  protected readonly started = computed(() => this.travel.travel()?.party.hex != null);
  protected readonly names = computed(() => this.journey.party().map((pc) => pc.label));
  protected readonly partyTitle = computed(() =>
    this.travel.isGm() ? 'The party' : this.names().length > 1 ? 'Your PCs' : 'Your PC',
  );

  /** The map to give a rest on, for the GM while one of the campaign's rests does something; null for none. */
  protected readonly restMap = computed(() => {
    const board = this.board();
    const offered = offeredRests(
      board?.rests ?? [],
      board?.resources ?? [],
      board?.settings?.time ?? null,
    ).some((rest) => !rest.problem);
    return this.travel.mayChange() && offered ? this.store.activeMapId() : null;
  });

  protected told({ route, hexes, way }: SuggestedWay): string {
    const how = way === 'BOAT' ? ' by boat' : '';
    return route
      ? `${hexCount(hexes.length)}${how}, ${hoursText(totalMinutes(route))}`
      : `${hexCount(hexes.length)}${how}, not possible that way`;
  }
}
