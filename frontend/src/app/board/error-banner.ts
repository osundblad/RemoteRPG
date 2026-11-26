import { Component, DestroyRef, effect, inject, input, output, untracked } from '@angular/core';

/** How long an ordinary message stays before it goes by itself, in milliseconds. */
export const ERROR_SHOWN_MS = 10_000;

/**
 * A message that something went wrong, on a red card laid over the top of the board, so nothing on the page moves for
 * it. An ordinary one (a refusal, a command not sent) goes by itself after {@link ERROR_SHOWN_MS}, but not while the
 * pointer is over it or the focus is in it, and the time starts anew when it is left; one that {@link stays} (the
 * board cannot be loaded, the viewer is no longer in the campaign) waits for Dismiss.
 */
@Component({
  selector: 'app-error-banner',
  template: `
    <span class="message">{{ message() }}</span>
    <button type="button" class="small" (click)="dismissed.emit()">Dismiss</button>
  `,
  styles: `
    :host {
      display: flex;
      gap: var(--space-md);
      align-items: center;
      max-width: min(36rem, 100%);
      padding: var(--space-sm) var(--space-md);
      background: var(--error-bg);
      border: 1px solid var(--error);
      border-radius: var(--radius);
      box-shadow: var(--shadow-popover);
    }
    .message {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }
  `,
  host: {
    role: 'alert',
    '(mouseenter)': 'hold()',
    '(mouseleave)': 'release()',
    '(focusin)': 'hold()',
    '(focusout)': 'release()',
  },
})
export class ErrorBanner {
  readonly message = input.required<string>();
  /** Waits for Dismiss instead of going by itself. */
  readonly stays = input(false);
  /** Dismiss was pressed, or the time ran out. */
  readonly dismissed = output<void>();

  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The pointer is over the card or the focus in it. */
  private held = false;

  constructor() {
    // A new message gets its full time.
    effect(() => {
      this.message();
      this.stays();
      untracked(() => this.restart());
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected hold(): void {
    this.held = true;
    clearTimeout(this.timer);
  }

  protected release(): void {
    this.held = false;
    this.restart();
  }

  private restart(): void {
    clearTimeout(this.timer);
    if (!this.stays() && !this.held) {
      this.timer = setTimeout(() => this.dismissed.emit(), ERROR_SHOWN_MS);
    }
  }
}
