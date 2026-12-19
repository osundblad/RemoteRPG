import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApiService } from './auth-api.service';
import { AuthStatus } from './models';

/** How long after a failed first question the server is asked again; then twice as long, and so on. */
export const FIRST_RETRY_MS = 1000;
/** The longest wait between two askings again. */
export const LONGEST_RETRY_MS = 30_000;
/** After how many failed questions in a row, with no answer yet, the server counts as not reachable. */
export const UNREACHABLE_AFTER = 3;

/**
 * What the server says about this visitor's sign-in (see AccessControl.md), asked once and shared by the route guards
 * and the pages. Signing in and out go through the server's own pages, which load the app anew; a change made in the
 * app (a new name) calls {@link refresh}. While the server has never answered (it was restarting, say), it is asked
 * again by itself, a little later each time, so that a page opened then does not stay in the dark: what is offered
 * (the create form, the tools for new campaigns) waits for the answer.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly answer = signal<AuthStatus | null>(null);
  /** The question under way or answered; null before the first and after one that failed, so the next asks again. */
  private asked: Promise<AuthStatus | null> | null = null;
  /** The asking again planned after a failed question, while nothing is known. */
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** How long until the next asking again: doubled each time, up to {@link LONGEST_RETRY_MS}. */
  private retryMs = FIRST_RETRY_MS;
  /** The questions failed in a row since the last answer. */
  private readonly failures = signal(0);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopRetrying());
  }

  /** The server's last answer; null until it has answered (or when it could not be asked). */
  readonly status = this.answer.asReadonly();
  /** Whether the visitor is signed in with an account. */
  readonly signedIn = computed(() => !!this.status()?.email);
  /** An admin or superadmin of the server; false while that is not known. */
  readonly isAdmin = computed(() => {
    const role = this.status()?.role;
    return role === 'ADMIN' || role === 'SUPERADMIN';
  });
  /**
   * Whether the visitor may create (or import) a campaign: always without the sign-in gate, else an approved user.
   * True while that is not known: the server still refuses what the visitor may not do.
   */
  readonly canHost = computed(() => {
    const status = this.status();
    return !status || !status.loginRequired || status.canHost;
  });
  /**
   * Whether the server has never answered, the last {@link UNREACHABLE_AFTER} questions all failing: the page says so
   * rather than staying in the dark. It is still asked again by itself, and answers as soon as it can.
   */
  readonly unreachable = computed(
    () => this.answer() === null && this.failures() >= UNREACHABLE_AFTER,
  );
  /** The name the signed-in user is shown by; null for a guest. */
  readonly displayName = computed(() => this.status()?.displayName ?? null);

  /**
   * The status, asked of the server only the first time (or again after the last question failed). Resolves to null
   * when the server cannot be asked; {@link status} then keeps the last answer.
   */
  load(): Promise<AuthStatus | null> {
    this.asked ??= this.ask();
    return this.asked;
  }

  /** Asks the server again, after something changed the status (signing in or out, a new name). */
  refresh(): Promise<AuthStatus | null> {
    this.asked = this.ask();
    return this.asked;
  }

  private ask(): Promise<AuthStatus | null> {
    const question: Promise<AuthStatus | null> = firstValueFrom(this.authApi.authStatus()).then(
      (status) => {
        if (this.asked === question) {
          this.answer.set(status); // an older question answered late does not replace a newer answer
          this.stopRetrying();
          this.retryMs = FIRST_RETRY_MS;
          this.failures.set(0);
        }
        return status;
      },
      () => {
        if (this.asked === question) {
          this.asked = null;
          this.failures.update((n) => n + 1);
          if (this.answer() === null) {
            this.askAgainLater();
          }
        }
        return null;
      },
    );
    return question;
  }

  /** Plans asking again, once, while the server has never answered. */
  private askAgainLater(): void {
    if (this.retry !== null) {
      return;
    }
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.load();
    }, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, LONGEST_RETRY_MS);
  }

  private stopRetrying(): void {
    if (this.retry !== null) {
      clearTimeout(this.retry);
      this.retry = null;
    }
  }
}
