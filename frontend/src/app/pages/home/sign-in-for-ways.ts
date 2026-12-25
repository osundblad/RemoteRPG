import { Component, input, output } from '@angular/core';
import { SignInProvider } from '../../core/models';

/** A way to sign in, as a link that starts it. */
export interface SignInOption {
  provider: SignInProvider;
  label: string;
  href: string;
}

/**
 * For a visitor who came by the link to their ways to sign in (`#/ways`), as a message about a new one holds, and is
 * not signed in: says which to sign in with, before the list can be shown.
 */
@Component({
  selector: 'app-sign-in-for-ways',
  template: `
    <h2>Ways to sign in</h2>
    <p>
      Sign in to see how your account is signed in to. Use a way you had before the one you want to
      remove.
    </p>
    <div class="options">
      @for (option of options(); track option.provider) {
        <a
          class="button primary"
          [href]="option.href"
          (click)="chosen.emit({ event: $event, option })"
          >Sign in with {{ option.label }}</a
        >
      }
    </div>
    <p class="hint">
      If signing in is refused here, open this page in your normal browser instead of inside another
      app.
    </p>
  `,
  styles: `
    :host {
      display: block;
    }
    h2,
    p {
      margin: 0 0 var(--space-md);
    }
    .options {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
      max-width: 20rem;
      margin-bottom: var(--space-md);
      text-align: center;
    }
    .hint {
      margin: 0;
    }
  `,
})
export class SignInForWays {
  readonly options = input.required<readonly SignInOption[]>();
  /** One of the links was followed; the event, so that one the page starts itself can be stopped. */
  readonly chosen = output<{ event: MouseEvent; option: SignInOption }>();
}
