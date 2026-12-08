import {
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../core/notice-time';

/**
 * A message that something went wrong, on a red card laid over the top of the board, so nothing on the page moves for
 * it. An ordinary one (a refusal, a command not sent) fades away by itself after {@link NOTICE_SHOWN_MS}, but not while
 * the pointer is over it or the focus is in it (fading, it comes back), and the time starts anew when it is left; one
 * that {@link stays} (the board cannot be loaded, the viewer is no longer in the campaign) waits for Dismiss.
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
    '[class.fading-away]': 'fading()',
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
  private fadeTimer: ReturnType<typeof setTimeout> | undefined;
  /** In the last part of its time: fading away. */
  protected readonly fading = signal(false);
  /** The pointer is over the card or the focus in it. */
  private held = false;

  constructor() {
    // A new message gets its full time.
    effect(() => {
      this.message();
      this.stays();
      untracked(() => this.restart());
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  protected hold(): void {
    this.held = true;
    this.stop();
  }

  protected release(): void {
    this.held = false;
    this.restart();
  }

  private restart(): void {
    this.stop();
    if (!this.stays() && !this.held) {
      this.fadeTimer = setTimeout(() => this.fading.set(true), NOTICE_SHOWN_MS - NOTICE_FADE_MS);
      this.timer = setTimeout(() => this.dismissed.emit(), NOTICE_SHOWN_MS);
    }
  }

  /** No more going by itself for now: shown in full. */
  private stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.fadeTimer);
    this.fading.set(false);
  }
}
