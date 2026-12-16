import { Component, DestroyRef, effect, inject, input, output, signal } from '@angular/core';

/** Whose turn a player is told of: their own now, or next. */
export type TurnNoticeKind = 'turn' | 'next';

/** What the browser tab is called while it is the player's turn and another tab is shown. */
const TURN_TITLE = 'Your turn';

/**
 * A player's notice at the top of the board in a fight: "Your turn" with End turn while it is the turn of their own
 * PC(s), a smaller "You're next" when it comes next. While it is their turn and the browser shows another tab, the
 * tab's title says so too.
 */
@Component({
  selector: 'app-turn-notice',
  template: `
    @if (kind() === 'turn') {
      <div class="board-notice floating turn" role="status">
        <span><strong>Your turn</strong>{{ name() ? ': ' + name() : '' }}</span>
        @if (paused()) {
          <span class="paused">Moving is paused by the GM</span>
        }
        <button
          type="button"
          class="small primary"
          title="End your turn and pass it on (N)"
          (click)="endTurn.emit()"
        >
          End turn
        </button>
      </div>
    } @else if (kind() === 'next') {
      <div class="board-notice floating next" role="status">
        You're next{{ name() ? ': ' + name() : '' }}
      </div>
    }
  `,
  styles: `
    /* The gold of the ring around the tokens whose turn it is. */
    .turn {
      border: 2px solid #ffc83d;
    }
    .paused {
      color: var(--warning);
      font-size: var(--text-sm);
    }
    .next {
      padding: var(--space-xs) var(--space-md);
      font-size: var(--text-sm);
      color: var(--muted);
    }
  `,
  host: {
    '(document:visibilitychange)': 'visibilityChanged()',
  },
})
export class TurnNotice {
  readonly kind = input<TurnNoticeKind | null>(null);
  /** The PC(s) whose turn it is, or comes. */
  readonly name = input('');
  /** The GM has paused the players' moves: said on their turn, so they do not wonder why their PC stays put. */
  readonly paused = input(false);
  readonly endTurn = output();

  protected readonly hidden = signal(typeof document !== 'undefined' && document.hidden);

  protected visibilityChanged(): void {
    this.hidden.set(document.hidden);
  }

  constructor() {
    // The tab's title is the page's own again once the turn is over, the tab shown again or the notice gone.
    let before: string | null = null;
    effect(() => {
      const marked = this.kind() === 'turn' && this.hidden();
      if (marked && before === null) {
        before = document.title;
        document.title = `${TURN_TITLE} · ${before}`;
      } else if (!marked && before !== null) {
        document.title = before;
        before = null;
      }
    });
    inject(DestroyRef).onDestroy(() => {
      if (before !== null) {
        document.title = before;
      }
    });
  }
}
