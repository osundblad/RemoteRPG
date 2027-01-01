import { Component, computed, inject, linkedSignal } from '@angular/core';
import { BoardStore } from '../core/board.store';
import { BoardJourney } from '../pages/board/board-journey';
import { valueOf } from '../ui/dom-events';
import { hexCount } from './travel-time';
import { WhoComes } from './who-comes';

/**
 * GM: something the party meets on its way, at the top of the board: first the question what to do about it, before
 * anybody moves, and once the party has stopped there, a map to take everyone to.
 */
@Component({
  selector: 'app-met-bar',
  imports: [WhoComes],
  template: `
    @if (journey.met(); as met) {
      <section class="board-notice floating" aria-label="Something on the way">
        <div role="status">
          <strong>{{
            met.asked
              ? 'Something on the way. Only you see this.'
              : met.party.name + ' stopped here'
          }}</strong>
          <p>{{ met.what ?? met.problem ?? 'Make up what it is: no table is chosen for it.' }}</p>
          @if (met.asked) {
            <p class="hint">{{ where() }} Nobody has moved yet.</p>
          }
        </div>
        @if (met.asked) {
          <div class="buttons">
            <button
              type="button"
              class="small primary"
              title="Travel there and stop"
              (click)="journey.stopThere()"
            >
              Stop there
            </button>
            <button
              type="button"
              class="small"
              title="Go on as if nothing were there"
              (click)="journey.ignore()"
            >
              Ignore it
            </button>
            <button type="button" class="small" (click)="journey.leave()">Cancel</button>
          </div>
        } @else {
          <div class="buttons">
            @if (maps().length) {
              <select aria-label="A map for it" (change)="mapId.set(value($event))">
                @for (map of maps(); track map.id) {
                  <option [value]="map.id" [selected]="map.id === mapId()">{{ map.name }}</option>
                }
              </select>
              <app-who-comes #who [mapId]="mapId()!" departure="MET" />
              <button
                type="button"
                class="small"
                title="Shows the map to the players and takes their view there"
                (click)="journey.takeEveryoneToMet(mapId()!, who.tokenIds())"
              >
                Take everyone there
              </button>
            }
            <button type="button" class="small" (click)="journey.leave()">Close</button>
          </div>
        }
      </section>
    }
  `,
  styles: `
    .board-notice {
      flex-direction: column;
      align-items: stretch;
      gap: var(--space-sm);
      width: min(27rem, 90vw);
      border-left: 4px solid var(--warning);
      white-space: normal;
      overflow-wrap: anywhere;
    }
    p {
      max-height: 9rem;
      margin: var(--space-xs) 0 0;
      overflow: auto;
      white-space: pre-line;
    }
    .buttons {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs);
    }
    select {
      flex: 1;
      min-width: 8rem;
    }
  `,
})
export class MetBar {
  protected readonly journey = inject(BoardJourney);
  private readonly store = inject(BoardStore);
  protected readonly value = valueOf;
  /** The maps it can be played on. */
  protected readonly maps = computed(() =>
    (this.store.board()?.maps ?? []).filter((map) => !map.travel),
  );
  protected readonly mapId = linkedSignal<string | null>(() => this.maps()[0]?.id ?? null);

  /** Where and when it is, as "Conifer forest, after 2 of 4 hexes, Day 1 · 19:20 (night).". */
  protected readonly where = computed(() => {
    const met = this.journey.met();
    return met
      ? `${[met.land, `after ${met.hexes} of ${hexCount(met.route.hexes.length)}`, met.when].filter(Boolean).join(', ')}.`
      : '';
  });
}
