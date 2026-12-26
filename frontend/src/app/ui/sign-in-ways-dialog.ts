import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  output,
  signal,
} from '@angular/core';
import {
  missingProviders,
  MOST_SIGN_IN_WAYS,
  SIGN_IN_LABELS,
  SignInProvider,
  SignInWay,
  signInWayName,
  signInWayNamed,
  signInWayWho,
} from '../core/models';
import { Modal, ModalActions } from './modal';

/**
 * The ways a user signs in (see AccessControl.md), one's own on the home page or a user's on the Users page: lists
 * them, removes one after asking in its row, and, for one's own, adds another or signs in once more with one that can
 * only be removed just after that. The parent loads the list (null while it loads) and does the removing: it passes the
 * list in anew, and what came of it in {@link message} or {@link error}.
 */
@Component({
  selector: 'app-sign-in-ways-dialog',
  imports: [Modal, ModalActions, DatePipe],
  template: `
    <app-modal [heading]="heading()" width="36rem" (canceled)="escape()">
      @if (ways(); as list) {
        <p>{{ intro() }}</p>
        <!-- Always there while the list is, so that what comes into it is read out. -->
        <div role="status">
          @if (message(); as text) {
            <p class="banner success">{{ text }}</p>
          }
        </div>
        <ul>
          @for (way of list; track way.id) {
            <li>
              <div class="way">
                <strong>{{ labels[way.provider] }}</strong>
                <span class="who">
                  @if (named(way); as name) {
                    <bdi class="name" [title]="name">{{ name }}</bdi>
                  }
                  @if (way.email) {
                    <span class="email"
                      >{{ way.email }}
                      @if (!way.emailVerified) {
                        <span class="hint">(not verified)</span>
                      }
                    </span>
                  }
                  <span class="hint">Added {{ way.addedAt | date: 'yyyy-MM-dd' }}</span>
                  @if (way.current) {
                    <span class="hint current">Signed in with this here</span>
                  }
                  @if (way.removal === 'SUPERADMIN') {
                    <span class="hint">Can't be removed: you would lose your superadmin role.</span>
                  }
                  @if (way.removal === 'WAIT') {
                    <span class="hint wait"
                      >Can be removed after {{ way.removableAt | date: 'yyyy-MM-dd' }}, a week after
                      you added another. Sooner? Ask an admin.</span
                    >
                  }
                </span>
                @if (asking() !== way.id) {
                  @if (way.removal === 'ALLOWED') {
                    <button
                      type="button"
                      class="small remove"
                      [disabled]="busy()"
                      [attr.data-way]="way.id"
                      [attr.aria-label]="'Remove ' + spoken(way)"
                      (click)="ask(way)"
                    >
                      Remove...
                    </button>
                  } @else if (way.removal === 'SIGN_IN_AGAIN' && offered().includes(way.provider)) {
                    <button
                      type="button"
                      class="small again"
                      [disabled]="busy()"
                      [attr.aria-label]="'Sign in again with ' + spoken(way) + ' to remove it'"
                      (click)="signInAgain.emit(way)"
                    >
                      Sign in again to remove...
                    </button>
                  } @else if (
                    way.removal === 'WAIT' && !way.current && offered().includes(way.provider)
                  ) {
                    <!-- It cannot go yet, but the newer ones can be removed once signed in with it. -->
                    <button
                      type="button"
                      class="small again"
                      [disabled]="busy()"
                      [attr.aria-label]="'Sign in with ' + spoken(way)"
                      (click)="signInAgain.emit(way)"
                    >
                      Sign in with {{ labels[way.provider] }}
                    </button>
                  }
                }
              </div>
              @if (asking() === way.id) {
                <div class="question" role="group" [attr.aria-labelledby]="'remove-way-' + way.id">
                  <div [id]="'remove-way-' + way.id">
                    @for (line of question(way); track $index) {
                      <p>{{ line }}</p>
                    }
                  </div>
                  <div class="answers">
                    <button type="button" class="small keep" (click)="keep()">Cancel</button>
                    <button
                      type="button"
                      class="small danger"
                      [disabled]="busy()"
                      (click)="remove.emit(way)"
                    >
                      Remove {{ labels[way.provider] }}{{ way.current ? ' and sign out' : '' }}
                    </button>
                  </div>
                </div>
              }
            </li>
          }
        </ul>
        @if (most(); as text) {
          <p class="hint most">{{ text }}</p>
        }
        @if (footnote(); as text) {
          <p class="hint">{{ text }}</p>
        }
        @if (addable().length) {
          <div class="add">
            @for (provider of addable(); track provider) {
              <button type="button" class="small" [disabled]="busy()" (click)="add.emit(provider)">
                Add {{ labels[provider] }}
              </button>
            }
          </div>
        }
      } @else if (!error()) {
        <p class="hint" role="status">Finding the ways to sign in...</p>
      }
      @if (error(); as text) {
        <p class="problem" role="alert">{{ text }}</p>
      }
      <app-modal-actions>
        @if (!ways() && error()) {
          <button type="button" (click)="retry.emit()">Try again</button>
        }
        <button type="button" class="close" (click)="closed.emit()">Close</button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    ul {
      margin: 0 0 var(--space-md);
      padding: 0;
      list-style: none;
    }
    li {
      padding: var(--space-sm) 0;
      border-top: 1px solid var(--border);
    }
    .way {
      display: grid;
      grid-template-columns: 5.5rem minmax(0, 1fr) auto;
      gap: var(--space-sm);
      align-items: start;
    }
    .who {
      display: grid;
    }
    .name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .email {
      overflow-wrap: anywhere;
    }
    .question {
      margin-top: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
    }
    .question p {
      margin: 0 0 var(--space-sm);
      overflow-wrap: anywhere;
    }
    .answers {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-sm);
    }
    .add {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-sm);
    }
  `,
})
export class SignInWaysDialog {
  /** The ways to sign in, the oldest first; null while they load. */
  readonly ways = input.required<readonly SignInWay[] | null>();
  /** Whose they are, for an admin; null for one's own. */
  readonly user = input<string | null>(null);
  /** The ways to sign in the server offers: another can be added, or signed in with once more. One's own only. */
  readonly offered = input<readonly SignInProvider[]>([]);
  /** While a removal is under way. */
  readonly busy = input(false);
  /** What was just done. */
  readonly message = input<string | null>(null);
  /** Why loading the list or removing one failed. */
  readonly error = input<string | null>(null);

  readonly remove = output<SignInWay>();
  readonly signInAgain = output<SignInWay>();
  readonly add = output<SignInProvider>();
  readonly retry = output<void>();
  readonly closed = output<void>();

  protected readonly labels = SIGN_IN_LABELS;
  protected readonly named = signInWayNamed;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** The one asked about, by its id. */
  private readonly asked = signal<string | null>(null);
  /** The one asked about while it may still be removed: none once it is gone, or no longer may be. */
  protected readonly asking = computed(() => {
    const id = this.asked();
    return this.ways()?.some((way) => way.id === id && way.removal === 'ALLOWED') ? id : null;
  });

  protected readonly heading = computed(() => {
    const user = this.user();
    return user === null ? 'Ways to sign in' : `How ${user} signs in`;
  });

  protected readonly intro = computed(() => {
    const user = this.user();
    if (user !== null) {
      return `Remove one only when ${user} has asked for it, such as one they can no longer use.`;
    }
    return this.ways()?.length === 1
      ? 'This is how you sign in. Add another, and you can still get in if you lose this one.'
      : 'Each of these opens this same account, with your campaigns.';
  });

  /** The providers of which the user has none yet. */
  private readonly missing = computed(() =>
    this.user() === null ? missingProviders(this.offered(), this.ways() ?? []) : [],
  );
  private readonly full = computed(() => (this.ways()?.length ?? 0) >= MOST_SIGN_IN_WAYS);
  protected readonly addable = computed(() => (this.full() ? [] : this.missing()));

  /**
   * That there is a most, said only once it is reached: with how to add another where one can be added then (a second
   * account of a provider is not offered), and to an admin, whom a user who cannot add one is sent to.
   */
  protected readonly most = computed(() => {
    if (!this.full()) {
      return null;
    }
    const most = `An account can have at most ${MOST_SIGN_IN_WAYS} ways to sign in.`;
    const user = this.user();
    if (user !== null) {
      return `${most} ${user} can add another once fewer than ${MOST_SIGN_IN_WAYS} are left.`;
    }
    return this.missing().length
      ? `${most} To add another, first remove one you no longer use or don't recognize.`
      : most;
  });

  /** What to know of those that cannot be removed. */
  protected readonly footnote = computed(() => {
    const ways = this.ways() ?? [];
    if (this.user() !== null) {
      return ways.length === 1 ? 'At least one way to sign in always stays.' : null;
    }
    const older = ways.filter((way) => way.removal === 'SIGN_IN_AGAIN' && !way.current);
    if (!older.length) {
      return null;
    }
    const which = older.length === 1 ? SIGN_IN_LABELS[older[0].provider] : 'one of the older ones';
    return `Can't sign in with ${which} any more? Ask an admin of this server to remove it.`;
  });

  /** A way to sign in as a screen reader says it: "Google, olle@example.com". */
  protected spoken(way: SignInWay): string {
    const who = signInWayWho(way);
    return SIGN_IN_LABELS[way.provider] + (who ? `, ${who}` : '');
  }

  /** What removing it does, a paragraph each: what always happens, then what applies to this one. */
  protected question(way: SignInWay): string[] {
    const user = this.user();
    const others = (this.ways() ?? []).filter((other) => other !== way).map(signInWayName);
    const label = SIGN_IN_LABELS[way.provider];
    const name = signInWayName(way);
    const lines: string[] = [];
    if (user !== null) {
      lines.push(
        `Remove ${name} from ${user}'s account? After this, only ${others.join(' and ')} ` +
          `${others.length === 1 ? 'opens' : 'open'} it. Devices signed in with ${label} are signed out right away. ` +
          "You can't put it back for them.",
      );
    } else if (way.current) {
      lines.push(
        `Remove ${name}? You are signed out on this browser too, and on every device signed in with it; boards ` +
          'open on them close. Your account, campaigns and characters stay. ' +
          `From then on, sign in with ${others.join(' or ')}: make sure you can.`,
      );
    } else {
      lines.push(
        `Remove ${name}? Devices signed in with it are signed out right away, and boards open on them close. ` +
          'Your account, campaigns and characters stay.',
      );
    }
    if (way.boardOpen) {
      lines.push('A board is open right now on a device signed in with it.');
    }
    if (way.sameEmailAs) {
      const same = SIGN_IN_LABELS[way.sameEmailAs];
      lines.push(
        others.length < MOST_SIGN_IN_WAYS
          ? `It has the same email as ${same}, so signing in with it later adds it back.`
          : `It has the same email as ${same}, so signing in with it later does not work while there are ` +
              `${MOST_SIGN_IN_WAYS} or more.`,
      );
    } else if (user === null) {
      lines.push(`If you sign in with ${label} later, you get a new, empty account.`);
    }
    if (way.emailChanges) {
      const whose = user === null ? "Your account's" : "The account's";
      const account = user === null ? 'Your account' : 'The account';
      lines.push(
        way.emailAfter
          ? `${whose} email becomes ${way.emailAfter}.`
          : `${account} will have no email.`,
      );
    }
    if (way.endsSignUpMessages) {
      const who = user === null ? 'You' : 'They';
      lines.push(`${who} will no longer get Telegram messages about new accounts or the database.`);
    }
    return lines;
  }

  protected ask(way: SignInWay): void {
    this.asked.set(way.id);
    this.focusOn('.question .keep');
  }

  /** The question is answered with no: back to the button that asked it. */
  protected keep(): void {
    const id = this.asked();
    this.asked.set(null);
    this.focusOn(`[data-way="${id}"]`);
  }

  /** Escape answers a question first, and closes the dialog when there is none. */
  protected escape(): void {
    if (this.asking()) {
      this.keep();
    } else {
      this.closed.emit();
    }
  }

  /** One was removed, and its row is gone: the focus goes to the next that can be, else to Close. */
  removed(): void {
    this.asked.set(null);
    this.focusOn('.remove, .close');
  }

  private focusOn(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {
      injector: this.injector,
    });
  }
}
