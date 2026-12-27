import { DatePipe, NgTemplateOutlet } from '@angular/common';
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
import { AdminUser, SIGN_IN_LABELS } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Icon } from '../ui/icon';
import { isWaiting, WaitingCard } from './admin-waiting-cards';

/** What an admin asks for on the phone's Users page; the page does it, with its questions. */
export type UserAction =
  | 'approve'
  | 'undo'
  | 'block'
  | 'unblock'
  | 'rename'
  | 'ways'
  | 'make-admin'
  | 'unmake-admin'
  | 'delete';

/** An action, and whom it is for. */
export interface UserChoice {
  readonly action: UserAction;
  readonly user: AdminUser;
}

/**
 * The users on a narrow window, in place of the page's table: a card for each one waiting for approval, made to be
 * pressed with a thumb, and a line for everybody else that unfolds to what can be done with them. It only shows and
 * asks: the page ({@code AdminUsersPage}) holds the users and changes them.
 */
@Component({
  selector: 'app-admin-users-phone',
  imports: [DatePipe, Icon, NgTemplateOutlet],
  template: `
    <section aria-labelledby="waiting-heading">
      <h2 id="waiting-heading">Waiting for approval ({{ waiting() }})</h2>
      @for (card of cards(); track card.user.id) {
        @let user = card.user;
        @let state = stateOf(card);
        @let open = unfolded().has(user.id);
        <article [class.waiting]="state === null" [attr.data-user]="user.id">
          <h3 tabindex="-1">{{ user.displayName }}</h3>
          @if (user.email) {
            <p class="muted">{{ user.email }}</p>
          }
          <p class="muted">
            {{ methods(user) }}, signed up {{ user.createdAt | date: 'yyyy-MM-dd HH:mm' }}
          </p>
          <div class="row">
            @if (state !== null) {
              <span class="state" [class.approved]="user.status === 'APPROVED' && !card.gone">
                {{ state }}
              </span>
              @if (canUndo(card)) {
                <button
                  type="button"
                  [disabled]="working().has(user.id)"
                  [attr.aria-label]="'Undo approving ' + user.displayName"
                  (click)="ask('undo', user)"
                >
                  Undo
                </button>
              }
            } @else if (changeable()(user)) {
              <button
                type="button"
                class="primary"
                [disabled]="working().has(user.id)"
                [attr.aria-label]="'Approve ' + user.displayName"
                (click)="ask('approve', user)"
              >
                {{ working().has(user.id) ? 'Approving...' : 'Approve' }}
              </button>
              <button
                type="button"
                [disabled]="working().has(user.id)"
                [attr.aria-label]="'Block ' + user.displayName"
                (click)="ask('block', user)"
              >
                Block
              </button>
            }
            @if (!card.gone && changeable()(user)) {
              <button
                type="button"
                class="more"
                [attr.aria-expanded]="open"
                [attr.aria-label]="'More for ' + user.displayName"
                (click)="unfold(user)"
              >
                <app-icon name="more" [size]="20" />
              </button>
            }
          </div>
          @if (problems().get(user.id); as message) {
            <p class="problem" role="alert">{{ message }}</p>
          }
          @if (open && !card.gone) {
            <div class="actions">
              <ng-container *ngTemplateOutlet="renameButton; context: { $implicit: user }" />
              <ng-container *ngTemplateOutlet="deleteButton; context: { $implicit: user }" />
            </div>
          }
        </article>
      } @empty {
        <p class="muted">Nobody is waiting for approval.</p>
      }
    </section>

    <section aria-labelledby="everyone-heading">
      <h2 id="everyone-heading">Users ({{ others().length }})</h2>
      <input
        type="search"
        aria-label="Search users by name or email"
        placeholder="Search by name or email"
        [value]="search()"
        (input)="search.set(valueOf($event))"
      />
      <ul class="plain-list">
        @for (user of found(); track user.id) {
          @let open = unfolded().has(user.id);
          <li [attr.data-user]="user.id">
            <button type="button" class="line" [attr.aria-expanded]="open" (click)="unfold(user)">
              <span class="name">{{ user.displayName }}</span>
              @if (tag(user); as text) {
                <span class="tag">{{ text }}</span>
              }
              <app-icon [name]="open ? 'chevron-up' : 'chevron-down'" [size]="16" />
            </button>
            @if (open) {
              <div class="details">
                @if (user.email) {
                  <p class="muted">{{ user.email }}</p>
                }
                <p class="muted">
                  {{ methods(user) }}. Last signed in
                  {{ user.lastSignedInAt | date: 'yyyy-MM-dd HH:mm' }}
                </p>
                @if (renamable()(user)) {
                  <div class="actions">
                    <ng-container *ngTemplateOutlet="renameButton; context: { $implicit: user }" />
                    @if (changeable()(user)) {
                      @let blocked = user.status === 'BLOCKED';
                      <button
                        type="button"
                        [disabled]="working().has(user.id)"
                        [attr.aria-label]="(blocked ? 'Unblock ' : 'Block ') + user.displayName"
                        (click)="ask(blocked ? 'unblock' : 'block', user)"
                      >
                        {{ blocked ? 'Unblock' : 'Block' }}
                      </button>
                      @if (user.methods.length > 1) {
                        <button
                          type="button"
                          [attr.aria-label]="'Change how ' + user.displayName + ' signs in'"
                          (click)="ask('ways', user)"
                        >
                          Ways to sign in...
                        </button>
                      }
                      @if (superadmin() && user.status === 'APPROVED') {
                        <button
                          type="button"
                          [disabled]="working().has(user.id)"
                          [attr.aria-label]="
                            (user.admin ? 'Unmake admin ' : 'Make admin ') + user.displayName
                          "
                          (click)="ask(user.admin ? 'unmake-admin' : 'make-admin', user)"
                        >
                          {{ user.admin ? 'Unmake admin' : 'Make admin' }}
                        </button>
                      }
                      <ng-container
                        *ngTemplateOutlet="deleteButton; context: { $implicit: user }"
                      />
                    }
                  </div>
                }
                @if (whyFixed(user); as why) {
                  <p class="muted">{{ why }}</p>
                }
                @if (problems().get(user.id); as message) {
                  <p class="problem" role="alert">{{ message }}</p>
                }
              </div>
            }
          </li>
        } @empty {
          <li class="none muted">Nobody by that name or email.</li>
        }
      </ul>
    </section>

    <ng-template #renameButton let-user>
      <button
        type="button"
        [attr.aria-label]="'Rename ' + user.displayName"
        (click)="ask('rename', user)"
      >
        Rename
      </button>
    </ng-template>
    <ng-template #deleteButton let-user>
      <button
        type="button"
        class="danger delete"
        [disabled]="working().has(user.id)"
        [attr.aria-label]="'Delete ' + user.displayName"
        (click)="ask('delete', user)"
      >
        Delete
      </button>
    </ng-template>
  `,
  styles: `
    h2 {
      margin: var(--space-xl) 0 var(--space-md);
      font-size: var(--text-md);
    }
    section:first-child h2 {
      margin-top: 0;
    }
    h3 {
      margin: 0;
      font-size: var(--text-md);
    }
    h3:focus {
      outline: none;
    }
    p {
      margin: 0;
    }
    h3,
    p,
    .name {
      overflow-wrap: anywhere;
    }
    .muted {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .problem {
      margin-top: var(--space-sm);
      white-space: pre-line;
    }
    /* Everything pressed is as tall as a fingertip. */
    button,
    input {
      min-height: 44px;
    }
    article {
      margin-bottom: var(--space-md);
      padding: var(--space-md) var(--space-lg);
      border: 1px solid var(--border);
      border-left: 3px solid var(--border-strong);
      border-radius: var(--radius);
      background: var(--panel);
    }
    article.waiting {
      border-left-color: var(--accent);
    }
    /* As tall whatever is in it, so that the cards below stay where they are once this one is decided. */
    .row {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      min-height: 44px;
      margin-top: var(--space-md);
    }
    .row .primary,
    .state {
      flex: 1;
    }
    .state {
      font-weight: 600;
    }
    .state.approved {
      color: var(--success);
    }
    .more {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 44px;
      padding: 0;
    }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--space-sm);
      margin-top: var(--space-md);
    }
    /* On a line of its own, away from what is pressed more. */
    .delete {
      grid-column: 1 / -1;
    }
    input {
      width: 100%;
      margin-bottom: var(--space-sm);
    }
    ul {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    li + li {
      border-top: 1px solid var(--border);
    }
    .line {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      width: 100%;
      min-height: 48px;
      border: none;
      background: none;
      text-align: left;
    }
    .line app-icon {
      margin-left: auto;
      color: var(--muted);
    }
    .tag {
      flex-shrink: 0;
    }
    .details {
      padding: 0 var(--space-md) var(--space-md);
    }
    .details .actions + p {
      margin-top: var(--space-sm);
    }
    .none {
      padding: var(--space-md);
    }
  `,
})
export class AdminUsersPhone {
  /** Those who wait for approval, and those who did when the page was opened, in the places they have had since. */
  readonly cards = input.required<readonly WaitingCard[]>();
  /** Everybody, in the order they are listed. */
  readonly users = input.required<readonly AdminUser[]>();
  /** Whom this admin approved or blocked here: said without "meanwhile", and an approval can be undone. */
  readonly decided = input.required<ReadonlySet<string>>();
  /** The users being changed, whose buttons wait. */
  readonly working = input.required<ReadonlySet<string>>();
  /** Why the last change of a user failed, by their id. */
  readonly problems = input.required<ReadonlyMap<string, string>>();
  /** Whether the viewer may change the user. */
  readonly changeable = input.required<(user: AdminUser) => boolean>();
  /** Whether the viewer may rename the user: themselves, and whomever they may change. */
  readonly renamable = input.required<(user: AdminUser) => boolean>();
  /** Whether the viewer is a superadmin, who makes and unmakes admins. */
  readonly superadmin = input.required<boolean>();
  /** The viewer's own user id. */
  readonly viewerId = input<string | null>();

  /** An action the admin asks for. */
  readonly chosen = output<UserChoice>();

  protected readonly valueOf = valueOf;
  protected readonly search = signal('');
  /** The users whose further actions are shown. */
  protected readonly unfolded = signal<ReadonlySet<string>>(new Set());

  /** How many still wait. */
  protected readonly waiting = computed(
    () => this.cards().filter((card) => !card.gone && isWaiting(card.user)).length,
  );
  protected readonly others = computed(() => this.users().filter((user) => !isWaiting(user)));
  /** Those the search finds, by a part of their name or email. */
  protected readonly found = computed(() => {
    const wanted = this.search().trim().toLowerCase();
    return this.others().filter((user) =>
      [user.displayName, user.email ?? ''].some((text) => text.toLowerCase().includes(wanted)),
    );
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /**
   * Puts the focus on the name of the user's card, when the button that had it is gone or waits: not on the button that
   * took its place, which a second press meant for the first would press.
   */
  focusCard(userId: string): void {
    afterNextRender(
      () => {
        const active = document.activeElement;
        if (!active || active === document.body || (active as HTMLButtonElement).disabled) {
          const cards = [...this.host.querySelectorAll<HTMLElement>('article')];
          cards
            .find((c) => c.dataset['user'] === userId)
            ?.querySelector('h3')
            ?.focus();
        }
      },
      { injector: this.injector },
    );
  }

  /** What became of a card's user; null while they wait. */
  protected stateOf(card: WaitingCard): string | null {
    if (card.gone) {
      return 'Account deleted';
    }
    if (isWaiting(card.user)) {
      return null;
    }
    const state = card.user.status === 'BLOCKED' ? 'Blocked' : 'Approved';
    return this.decided().has(card.user.id) ? state : `${state} meanwhile`;
  }

  /** Whether the card offers to let its user wait again: approved here by this admin, and not made an admin since. */
  protected canUndo(card: WaitingCard): boolean {
    const { user } = card;
    return !card.gone && user.status === 'APPROVED' && !user.admin && this.decided().has(user.id);
  }

  protected methods(user: AdminUser): string {
    return user.methods.map((method) => SIGN_IN_LABELS[method]).join(', ');
  }

  /** What stands beside a name: only what sets the user apart. */
  protected tag(user: AdminUser): string | null {
    if (user.superadmin) {
      return 'Superadmin';
    }
    if (user.status === 'BLOCKED') {
      return 'Blocked';
    }
    return user.admin ? 'Admin' : null;
  }

  /** Why nothing of the user, or only their own name, can be changed here; null when more can, or while the viewer is unknown. */
  protected whyFixed(user: AdminUser): string | null {
    const viewer = this.viewerId();
    if (user.superadmin) {
      return "Superadmins are set in the server's configuration.";
    }
    if (!viewer || this.changeable()(user)) {
      return null;
    }
    return user.id === viewer
      ? 'Delete your own account on the home page.'
      : 'Only a superadmin can rename, block or delete an admin.';
  }

  protected unfold(user: AdminUser): void {
    this.unfolded.update((open) => {
      const next = new Set(open);
      if (!next.delete(user.id)) {
        next.add(user.id);
      }
      return next;
    });
  }

  protected ask(action: UserAction, user: AdminUser): void {
    this.chosen.emit({ action, user });
  }
}
