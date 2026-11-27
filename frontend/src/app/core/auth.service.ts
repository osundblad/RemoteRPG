import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthApiService } from './auth-api.service';
import { AuthStatus } from './models';

/**
 * What the server says about this visitor's sign-in (see AccessControl.md), asked once and shared by the route guards
 * and the pages. Signing in and out go through the server's own pages, which load the app anew; a change made in the
 * app (a new name) calls {@link refresh}.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly answer = signal<AuthStatus | null>(null);
  /** The question under way or answered; null before the first and after one that failed, so the next asks again. */
  private asked: Promise<AuthStatus | null> | null = null;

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
        }
        return status;
      },
      () => {
        if (this.asked === question) {
          this.asked = null;
        }
        return null;
      },
    );
    return question;
  }
}
