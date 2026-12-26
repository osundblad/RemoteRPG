import { Component, computed, input, output } from '@angular/core';
import { SignInOption } from './sign-in-for-ways';

/**
 * For a visitor who came by the link to the Users page (`#/admin/users`), as the message about somebody waiting for
 * approval holds, and is not known to be an admin: which way to sign in, why the page stays closed, or that the server
 * cannot be asked. The home page opens the Users page as soon as an admin is signed in.
 */
@Component({
  selector: 'app-sign-in-for-users',
  template: `
    <h2>Users</h2>
    @if (!known()) {
      @if (unreachable()) {
        <p class="unreachable" role="alert">
          Can't reach the server right now. It keeps trying, and opens Users once it answers.
        </p>
        <button type="button" (click)="retry.emit()">Try again</button>
      } @else {
        <p role="status">Checking whether you are signed in...</p>
      }
    } @else if (name()) {
      <p class="not-admin">Only admins can open Users. You are signed in as {{ name() }}.</p>
    } @else {
      <p>Sign in to approve and manage users.</p>
      @if (ordered().length) {
        <div class="options">
          @for (option of ordered(); track option.provider; let first = $first) {
            <a
              class="button"
              [class.primary]="first"
              [href]="option.href"
              (click)="chosen.emit({ event: $event, option })"
              >Sign in with {{ option.label }}</a
            >
          }
        </div>
        <p class="hint">Sign in the way you usually do: another way may create a new account.</p>
        <p class="hint">
          If signing in is refused here, open this page in your normal browser instead of inside
          another app.
        </p>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    h2,
    p {
      margin: 0 0 var(--space-md);
    }
    p:last-child {
      margin-bottom: 0;
    }
    p {
      overflow-wrap: anywhere;
    }
    .options {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      max-width: 20rem;
      margin-bottom: var(--space-md);
      text-align: center;
    }
    .button,
    button {
      min-height: 44px;
    }
    .button {
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `,
})
export class SignInForUsers {
  readonly options = input.required<readonly SignInOption[]>();
  /** Whether the server has said who the visitor is. */
  readonly known = input.required<boolean>();
  /** Whether the server has not answered for a while. */
  readonly unreachable = input(false);
  /** The name of the signed-in user, who is no admin; null when signed out. */
  readonly name = input<string | null>(null);

  /** One of the links was followed; the event, so that one the page starts itself can be stopped. */
  readonly chosen = output<{ event: MouseEvent; option: SignInOption }>();
  /** Ask the server again, now. */
  readonly retry = output<void>();

  /** Telegram first: whoever got the message with the link signs in with it. */
  protected readonly ordered = computed(() =>
    [...this.options()].sort(
      (a, b) => Number(b.provider === 'TELEGRAM') - Number(a.provider === 'TELEGRAM'),
    ),
  );
}
