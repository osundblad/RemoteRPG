import { Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BoardStore } from '../core/board.store';
import { SafetyCardKind } from '../core/models';
import { SafetyCardService } from '../core/safety-cards';
import { Icon } from '../ui/icon';

/** What a GM's card says: what is asked for, and what to do about it. */
export const GM_CARD: Record<SafetyCardKind, { heading: string; advice: string }> = {
  SKIP: {
    heading: 'Safety card: skip this.',
    advice: "Move past what's happening now. Don't ask who or why.",
  },
  PAUSE: { heading: 'Safety card: pause.', advice: "Take a short break. Don't ask who." },
  REWIND: {
    heading: 'Safety card: rewind.',
    advice: "Take back what just happened. Don't ask who.",
  },
};

/** What the browser tab is called, before the page's own title, while a GM has a card open and another tab is shown. */
export const CARD_TITLE = 'Safety card';

/** What a player's card says. */
export const PLAYER_CARD: Record<SafetyCardKind, string> = {
  SKIP: 'Someone asks to skip this. Move on, no questions asked.',
  PAUSE: 'Someone asks for a short pause.',
  REWIND: 'Someone asks to take back what just happened.',
};

/**
 * The safety cards shown on this screen (see {@link SafetyCardService}), first in the row at the top of the board,
 * or on their own on the other pages ({@link withBoardLink}). A GM's card says what to do and has Got it; a player's
 * says what someone asks for and can be put away, and says so a moment once a GM got it. Each looks like no other
 * notice, with one soft pulse as it comes (and again when the card is played again), none for those who ask for less
 * motion. Nothing on it says who played it. While a GM has a card open and the browser shows another tab, the tab's
 * title says so (one of these is shown at a time: the board's, or the other pages').
 */
@Component({
  selector: 'app-safety-card-notices',
  imports: [Icon, RouterLink],
  template: `
    @for (card of safety.cards(); track card.id + ':' + card.times) {
      @if (store.isGm()) {
        <div class="board-notice floating safety" role="alert">
          <app-icon name="safety-card" [size]="18" />
          <span class="words"
            ><strong>{{ gmCard[card.kind].heading }}</strong> {{ gmCard[card.kind].advice }}</span
          >
          @if (withBoardLink()) {
            <a class="button small" routerLink="/board">Board</a>
          }
          <button type="button" class="small primary" (click)="safety.gotIt(card.id)">
            Got it
          </button>
        </div>
      } @else if (card.got) {
        <div class="board-notice floating safety got" role="status">The GM got it.</div>
      } @else {
        <div class="board-notice floating safety" role="alert">
          <app-icon name="safety-card" [size]="18" />
          <span class="words">{{ playerCard[card.kind] }}</span>
          <button
            type="button"
            class="small close"
            aria-label="Close"
            title="Close"
            (click)="safety.dismiss(card.id)"
          >
            <app-icon name="close" [size]="14" />
          </button>
        </div>
      }
    }
  `,
  host: {
    '(document:visibilitychange)': 'visibilityChanged()',
  },
  styles: `
    :host {
      display: contents;
    }
    /* A calm blue: not the green, red or amber of what was just done, nor the gold of a turn. */
    .safety {
      border: 2px solid var(--accent);
      white-space: normal;
      max-width: 36rem;
      pointer-events: auto;
      animation: safety-pulse 1.4s ease-out 1;
    }
    .safety > app-icon {
      flex: none;
      color: var(--accent);
    }
    .words {
      flex: 1;
      min-width: 0;
    }
    .got {
      color: var(--muted);
    }
    .close {
      display: inline-flex;
      padding: var(--space-2xs);
    }
    @keyframes safety-pulse {
      0% {
        box-shadow:
          var(--shadow-popover),
          0 0 0 0 color-mix(in srgb, var(--accent) 60%, transparent);
      }
      100% {
        box-shadow:
          var(--shadow-popover),
          0 0 0 14px transparent;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .safety {
        animation: none;
      }
    }
  `,
})
export class SafetyCardNotices {
  /** Off the board, a GM's card also has a link back to the board. */
  readonly withBoardLink = input(false);

  protected readonly safety = inject(SafetyCardService);
  protected readonly store = inject(BoardStore);
  protected readonly gmCard = GM_CARD;
  protected readonly playerCard = PLAYER_CARD;
  private readonly hidden = signal(typeof document !== 'undefined' && document.hidden);

  constructor() {
    // The tab's title is the page's own again once no card is open, the tab is shown again, or the cards go.
    let before: string | null = null;
    effect(() => {
      const marked =
        this.hidden() && this.store.isGm() && this.safety.cards().some((card) => !card.got);
      if (marked && before === null) {
        before = document.title;
        document.title = `${CARD_TITLE} · ${before}`;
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

  protected visibilityChanged(): void {
    this.hidden.set(document.hidden);
  }
}

/**
 * The safety cards on every page of the campaign but the board, which shows them in its own top row: at the top of the
 * notices, so a GM on the Campaign page or the tables still gets them.
 */
@Component({
  selector: 'app-safety-card-host',
  imports: [SafetyCardNotices],
  template: `
    @if (!safety.onBoard()) {
      <app-safety-card-notices [withBoardLink]="true" />
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class SafetyCardHost {
  protected readonly safety = inject(SafetyCardService);
}
