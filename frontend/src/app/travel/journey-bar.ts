import { Component, inject } from '@angular/core';
import { BoardJourney } from '../pages/board/board-journey';
import { hexCount } from './travel-time';

/** GM: how far the party has come on its journey, at the top of the board, with the button that halts it. */
@Component({
  selector: 'app-journey-bar',
  template: `
    @if (journey.underWay(); as now) {
      <div class="board-notice floating" role="status">
        <span>Traveling: {{ now.hexes }} of {{ count(now.of) }}</span>
        <button
          type="button"
          class="small"
          title="The party stops in the hex it is in, and only the time so far passes"
          (click)="journey.halt()"
        >
          Halt
        </button>
      </div>
    }
  `,
})
export class JourneyBar {
  protected readonly journey = inject(BoardJourney);
  protected readonly count = hexCount;
}
