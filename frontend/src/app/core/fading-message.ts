import { signal } from '@angular/core';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from './notice-time';

/**
 * A message told in passing, such as why a file was refused, that goes by itself as the board's error banners do: it
 * fades for the last {@link NOTICE_FADE_MS} of {@link NOTICE_SHOWN_MS} (bind {@link fading} to the class fading-away)
 * and is then gone. While the pointer is over it ({@link hold}) it stays in full, and its time starts anew when the
 * pointer leaves ({@link release}). The owner calls {@link stop} when it is destroyed.
 */
export class FadingMessage {
  private readonly shown = signal<string | null>(null);
  private readonly fadingNow = signal(false);
  /** The message, or null when there is none. */
  readonly text = this.shown.asReadonly();
  /** In the last part of its time: fading away. */
  readonly fading = this.fadingNow.asReadonly();

  private timer: ReturnType<typeof setTimeout> | undefined;
  private fadeTimer: ReturnType<typeof setTimeout> | undefined;
  private held = false;

  /** Shows the message for its full time, in place of the one shown. */
  show(text: string): void {
    this.shown.set(text);
    this.restart();
  }

  /** Takes the message away at once; gone, it is no longer under the pointer (it tells no mouseleave). */
  clear(): void {
    this.held = false;
    this.stop();
    this.shown.set(null);
  }

  /** The pointer is over the message: it stays in full. */
  hold(): void {
    this.held = true;
    this.stop();
  }

  /** The pointer left the message: its time starts anew. */
  release(): void {
    this.held = false;
    this.restart();
  }

  /** No more going by itself for now: shown in full (and the timers gone, for an owner destroyed). */
  stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.fadeTimer);
    this.fadingNow.set(false);
  }

  private restart(): void {
    this.stop();
    if (this.shown() !== null && !this.held) {
      this.fadeTimer = setTimeout(() => this.fadingNow.set(true), NOTICE_SHOWN_MS - NOTICE_FADE_MS);
      this.timer = setTimeout(() => this.clear(), NOTICE_SHOWN_MS);
    }
  }
}
