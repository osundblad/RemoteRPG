import { Component, input, output } from '@angular/core';
import { Icon } from '../ui/icon';
import { WayChoice, wayWord } from './stairs-ways';

/**
 * Go up and Go down, for a PC or NPC that stands on stairs: beside it on the board and on its card. A way with no match
 * on the map, which only the GM gets, is grayed, with why under it.
 */
@Component({
  selector: 'app-stairs-buttons',
  imports: [Icon],
  template: `
    @for (choice of ways(); track choice.way) {
      <button
        type="button"
        class="small"
        [disabled]="!choice.works"
        (mousedown)="$event.preventDefault()"
        (click)="taken.emit(choice)"
      >
        <app-icon [name]="choice.way === 'UP' ? 'arrow-up' : 'arrow-down'" [size]="16" />
        Go {{ wayWord(choice.way) }}
      </button>
      @if (!choice.works) {
        <p class="why">No other stairs on this map have tag {{ choice.tag }}.</p>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
      min-width: 90px;
      min-height: 32px;
      white-space: nowrap;
    }
    .why {
      margin: 0;
      max-width: 12rem;
      font-size: var(--text-xs);
      color: var(--muted);
    }
  `,
})
export class StairsButtons {
  readonly ways = input.required<readonly WayChoice[]>();
  /** A way pressed. */
  readonly taken = output<WayChoice>();

  protected readonly wayWord = wayWord;
}
