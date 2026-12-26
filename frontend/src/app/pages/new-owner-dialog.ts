import { formatDate } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  LOCALE_ID,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { NewOwnerChoice, NewOwnerChoices, quoted, SIGN_IN_LABELS } from '../core/models';
import { valueOf } from '../ui/dom-events';
import { Modal, ModalActions } from '../ui/modal';

let nextId = 0;

/**
 * How the user signs in, after "signs in": what they cannot choose, which tells them from one who took a name that
 * looks the same or like another's email. Put after their name only where that is {@link quoted}, as a bare name could be
 * made to read as this does.
 */
export function signsIn(user: NewOwnerChoice, locale: string): string {
  const methods = user.methods.map((method) => SIGN_IN_LABELS[method]).join(', ');
  return user.email
    ? `as ${user.email}`
    : `with ${methods}, first on ${formatDate(user.createdAt, 'yyyy-MM-dd HH:mm', locale)}`;
}

/**
 * An admin gives a campaign to another owner: a list of the approved users, those in the campaign first, narrowed by
 * typing a part of a name or an email, and what the change does for the one chosen, whom the button that confirms it
 * names. The page does the giving, and closes the dialog or says why it could not.
 */
@Component({
  selector: 'app-new-owner-dialog',
  imports: [Modal, ModalActions],
  template: `
    <app-modal
      [heading]="'New owner of ' + campaign()"
      width="34rem"
      [closeOnBackdrop]="false"
      (canceled)="cancel()"
    >
      <label class="field">
        <span>Find an approved user</span>
        <input
          #search
          type="search"
          autocomplete="off"
          spellcheck="false"
          placeholder="Name or email"
          [value]="typed()"
          (input)="typed.set(valueOf($event))"
        />
      </label>
      @if (choices()) {
        @if (shown().length) {
          <div class="users" role="radiogroup" aria-label="Approved users">
            @for (user of shown(); track user.id) {
              <label class="user">
                <input
                  type="radio"
                  [name]="group"
                  [value]="user.id"
                  [checked]="user.id === chosenId()"
                  (change)="chosenId.set(user.id)"
                />
                <span class="who">
                  <strong>{{ user.displayName }}</strong>
                  <span class="muted">{{ signsInAs(user) }}</span>
                </span>
                @if (standing(user); as text) {
                  <span class="place">{{ text }}</span>
                }
              </label>
            }
          </div>
        } @else {
          <p class="empty">
            @if (byEmail()) {
              No approved user has such an email. Try their name: not everybody has an email here.
            } @else {
              No such user. Only somebody who has signed in on this server and been approved can own
              a campaign.
            }
          </p>
        }
      } @else if (!error()) {
        <p class="empty" role="status">Loading the users...</p>
      }
      <div class="changes" aria-live="polite">
        @if (chosen(); as user) {
          <p class="identity">{{ identity(user) }}</p>
          <p>{{ becomes(user) }}</p>
          <p>{{ before(user) }}</p>
        }
      </div>
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      <app-modal-actions>
        <button type="button" [disabled]="busy()" (click)="cancel()">Cancel</button>
        <button type="button" class="primary" [disabled]="busy() || !chosen()" (click)="confirm()">
          {{ giveLabel() }}
        </button>
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    .users {
      display: flex;
      flex-direction: column;
      max-height: 16rem;
      margin-top: var(--space-sm);
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    .user {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      cursor: pointer;
    }
    .user + .user {
      border-top: 1px solid var(--border);
    }
    .user:hover,
    .user:has(input:checked) {
      background: var(--tint-hover);
    }
    .who {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .muted,
    .place,
    .empty {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .place {
      flex: none;
    }
    .changes p,
    .problem,
    .empty {
      margin: var(--space-md) 0 0;
      overflow-wrap: anywhere;
    }
  `,
})
export class NewOwnerDialog {
  /** The campaign's name. */
  readonly campaign = input.required<string>();
  /** Who it can be given to; null while they load. */
  readonly choices = input.required<NewOwnerChoices | null>();
  /** While the campaign is being given away. */
  readonly busy = input(false);
  /** Why the users could not be loaded, or the campaign not given away. */
  readonly error = input<string | null>(null);

  /** The user to own the campaign. */
  readonly confirmed = output<NewOwnerChoice>();
  readonly canceled = output<void>();

  protected readonly valueOf = valueOf;
  protected readonly group = `new-owner-${nextId++}`;
  protected readonly typed = signal('');
  protected readonly chosenId = signal<string | null>(null);
  private readonly locale = inject(LOCALE_ID);
  private readonly search = viewChild.required<ElementRef<HTMLInputElement>>('search');

  /** Whether what is typed is a part of an email: then no name is searched, as a name may look like one. */
  protected readonly byEmail = computed(() => this.typed().includes('@'));
  /** The users whose name or email holds what is typed. */
  protected readonly shown = computed(() => {
    const part = this.typed().trim().toLowerCase();
    return (this.choices()?.users ?? []).filter(
      (user) =>
        user.email?.toLowerCase().includes(part) ||
        (!this.byEmail() && user.displayName.toLowerCase().includes(part)),
    );
  });
  /** The user chosen, while they show: nobody out of sight is given a campaign. */
  protected readonly chosen = computed(
    () => this.shown().find((user) => user.id === this.chosenId()) ?? null,
  );

  protected readonly giveLabel = computed(() => {
    const user = this.chosen();
    if (!user) {
      return 'Give it away';
    }
    return this.isYou(user) ? 'Take it over' : `Give to ${quoted(user.displayName)}`;
  });

  constructor() {
    // Before the dialog's own focus, which then leaves it in the field.
    afterNextRender(() => this.search().nativeElement.focus());
  }

  protected confirm(): void {
    const user = this.chosen();
    if (user && !this.busy()) {
      this.confirmed.emit(user);
    }
  }

  /** Closes the dialog, but not while the campaign is being given away, which closing it would not stop. */
  protected cancel(): void {
    if (!this.busy()) {
      this.canceled.emit();
    }
  }

  /** Whether the user is the admin asking, listed first of a campaign nobody owns: choosing them takes it over. */
  protected isYou(user: NewOwnerChoice): boolean {
    const choices = this.choices();
    return !choices?.owner && choices?.you === user.id;
  }

  /**
   * What stands at the right of the user's row: that it is the admin asking, and their place in the campaign. Not in
   * the name's place, as anybody may call themselves "You".
   */
  protected standing(user: NewOwnerChoice): string {
    const place = user.place && (user.place === 'GM' ? 'Game Master' : 'Player');
    return [this.isYou(user) && 'You', place].filter(Boolean).join(', ');
  }

  /** The line under the user's name in the list. */
  protected signsInAs(user: NewOwnerChoice): string {
    return user.email ?? `Signs in ${signsIn(user, this.locale)}`;
  }

  /** The same where the campaign is given to them, without their name. */
  protected identity(user: NewOwnerChoice): string {
    return `Signs in ${signsIn(user, this.locale)}.`;
  }

  /** What the user becomes. */
  protected becomes(user: NewOwnerChoice): string {
    if (this.isYou(user)) {
      return this.youBecome(user);
    }
    const name = quoted(user.displayName);
    switch (user.place) {
      case 'GM':
        return `${name} becomes the owner.`;
      case 'PLAYER':
        return `${name} becomes the owner and a Game Master. If they are on the board now, it reconnects.`;
      default:
        return `${name} becomes the owner, and joins the campaign as a Game Master.`;
    }
  }

  /** The same of the admin asking. */
  private youBecome(user: NewOwnerChoice): string {
    switch (user.place) {
      case 'GM':
        return 'You become the owner.';
      case 'PLAYER':
        return 'You become the owner and a Game Master. If you are on the board now, it reconnects.';
      default:
        return 'You become the owner, and join the campaign as a Game Master.';
    }
  }

  /** What whoever had the owner's rights loses, or who has them when nobody had. */
  protected before(user: NewOwnerChoice): string {
    const { owner, ownerStays } = this.choices()!;
    if (owner) {
      return ownerStays
        ? `${quoted(owner)} stays as a Game Master, but can no longer delete or download the campaign, or hand it over.`
        : `${quoted(owner)} is no longer its owner.`;
    }
    const who = this.isYou(user) ? 'you' : quoted(user.displayName);
    return `Nobody owns it now. From then on ${who} can delete, download and manage it.`;
  }
}
