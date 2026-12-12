import { Component, computed, input, signal } from '@angular/core';

/** How long a toast stays shown, fading in and out included, in milliseconds. */
export const TOAST_MS = 2500;

/**
 * A short notice of what was just done, such as "Added direction." or "Deleted 5 pictures.", that a {@link Toast} shows
 * over the top of the page for {@link TOAST_MS} and is then gone. Each one shown gets an id of its own, so a new one is
 * a new element and fades in again. The owner calls {@link stop} when it is destroyed.
 */
export class ToastMessage {
  private readonly shown = signal<{ id: number; text: string } | null>(null);
  /** The notice shown, or null when there is none. */
  readonly current = this.shown.asReadonly();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastId = 0;

  /** Shows the notice for its full time, in place of the one shown; null takes it away. */
  show(text: string | null): void {
    clearTimeout(this.timer);
    this.shown.set(text ? { id: ++this.lastId, text } : null);
    if (text) {
      this.timer = setTimeout(() => this.shown.set(null), TOAST_MS);
    }
  }

  /** Takes the notice away at once. */
  clear(): void {
    this.show(null);
  }

  /** No more going by itself (for an owner destroyed). */
  stop(): void {
    clearTimeout(this.timer);
  }
}

/**
 * Shows a {@link ToastMessage} as a green card at the top of the page, over what is there, so nothing on the page moves
 * for it; it fades in and out, and lets clicks through to what is under it.
 *
 * Usage: {@code <app-toast [message]="notice" />} with {@code notice = new ToastMessage()}.
 */
@Component({
  selector: 'app-toast',
  template: `
    @for (shown of list(); track shown.id) {
      <p class="banner success toast" role="status">{{ shown.text }}</p>
    }
  `,
  styles: `
    .toast {
      position: fixed;
      top: 4rem;
      left: 50%;
      z-index: var(--z-window);
      max-width: min(40rem, calc(100vw - 2rem));
      border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-dialog);
      transform: translateX(-50%);
      pointer-events: none;
      animation:
        toast-in 150ms ease-out,
        toast-out 150ms ease-in ${TOAST_MS - 150}ms forwards;
    }
    @keyframes toast-in {
      from {
        opacity: 0;
      }
    }
    @keyframes toast-out {
      to {
        opacity: 0;
      }
    }
  `,
})
export class Toast {
  readonly message = input.required<ToastMessage>();
  /** The notice as a list of none or one, so that each new one is a new element and fades in again. */
  protected readonly list = computed(() => {
    const shown = this.message().current();
    return shown ? [shown] : [];
  });
}
