import { Component, inject, input, signal } from '@angular/core';
import { Icon } from './icon';
import { UnsavedWork } from './unsaved-work';

/** How long Board waits for the browser to close the tab before taking it as refused. */
export const CLOSE_WAIT_MS = 500;

/**
 * The way back to the board from a tab the board opened beside it (the help, the token maker): Board, which closes the
 * tab so that the browser shows the game again (going to the board here would open a second one); should the browser
 * refuse to close it, a line says where the game is instead.
 */
@Component({
  selector: 'app-back-to-game',
  imports: [Icon],
  template: `
    @if (closeRefused()) {
      <p class="game-open" role="status">
        Your game is open in the tab you came from. You can close this one.
      </p>
    } @else {
      <button
        type="button"
        class="back"
        aria-label="Back to the board (closes this tab)"
        [title]="'Your game is still open in the tab you came from; this closes ' + page() + '.'"
        (click)="closeTab()"
      >
        <app-icon name="back" [size]="16" /> Board
      </button>
    }
  `,
  styles: `
    /* It closes the tab, so it is a button, looking as the link back does elsewhere. */
    button.back {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--field);
      color: var(--text);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    button.back:hover {
      border-color: var(--accent);
    }
    .game-open {
      margin: 0;
      color: var(--muted);
    }
  `,
})
export class BackToGame {
  /** What the tab shows, as the button's title names it, e.g. "the help". */
  readonly page = input.required<string>();

  private readonly work = inject(UnsavedWork);
  /** Whether the browser kept the tab open when Board asked it to close. */
  protected readonly closeRefused = signal(false);

  /**
   * Closes the tab; a browser that refuses (a tab no script opened) leaves it open, and then it says so. With work not
   * saved the browser asks first, and whoever stays goes on with it: Board stays too.
   */
  protected closeTab(): void {
    window.close();
    setTimeout(() => {
      if (!window.closed && !this.work.anyDraft()) {
        this.closeRefused.set(true);
      }
    }, CLOSE_WAIT_MS);
  }
}
