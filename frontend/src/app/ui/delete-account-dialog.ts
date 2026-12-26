import { Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountDeletionPreview, SharedCampaign, SharedCampaigns } from '../core/models';
import { listed } from '../core/words';
import { Modal, ModalActions } from './modal';
import { valueOf } from './dom-events';

let nextId = 0;

/**
 * Asks to confirm deleting an account (see AccessControl.md), one's own on the home page or a user's on the Users
 * page: says what goes with it (the campaigns owned, the places in others, the table projects), asks what becomes of
 * the campaigns owned that others are in, with nothing chosen beforehand, and is confirmed by
 * typing the account's display name, so a stray click or Enter never deletes one. The parent loads the preview (null
 * while it loads) and does the deleting.
 */
@Component({
  selector: 'app-delete-account-dialog',
  imports: [Modal, ModalActions, RouterLink],
  template: `
    <app-modal
      [heading]="heading()"
      width="32rem"
      [closeOnBackdrop]="false"
      (canceled)="canceled.emit()"
    >
      @if (preview(); as p) {
        <p>This cannot be undone. It takes with it:</p>
        <ul>
          @if (p.ownedCampaigns.length) {
            <li class="owned">
              <strong>{{ own() ? 'The campaigns you own' : 'The campaigns they own' }}</strong>
              that nobody else is in, deleted with everything in them:
              {{ p.ownedCampaigns.join(', ') }}.
            </li>
          }
          @if (p.trashedCampaigns.length) {
            <li class="trashed">
              {{ own() ? 'Your campaigns' : 'Their campaigns' }} in the trash, which can't be
              restored after this: {{ p.trashedCampaigns.join(', ') }}.
            </li>
          }
          @if (p.otherCampaigns.length) {
            <li class="others">
              {{ own() ? 'Your place in' : 'Their place in' }} {{ p.otherCampaigns.join(', ') }}:
              the characters stay, with the game masters.
            </li>
          }
          @if (p.tableProjects.length) {
            <li class="projects">
              The table projects {{ p.tableProjects.join(', ') }}, which campaigns can then no
              longer roll on.
            </li>
          }
          <li>
            {{ own() ? 'Your' : 'Their' }} account and ways to sign in. Signing in again later makes
            a new account, waiting for approval.
          </li>
        </ul>
        @if (p.sharedCampaigns.length) {
          <fieldset class="shared">
            <legend>
              Others are in {{ own() ? 'these campaigns of yours' : 'these campaigns of theirs' }}.
              What happens to them?
            </legend>
            <ul>
              @for (campaign of p.sharedCampaigns; track $index) {
                <li>{{ whoIsIn(campaign) }}</li>
              }
            </ul>
            <label class="choice">
              <input
                type="radio"
                [name]="group"
                value="LEAVE"
                [checked]="chosen() === 'LEAVE'"
                (change)="chosen.set('LEAVE')"
              />
              <span>
                <strong>Leave them to the group.</strong>
                @if (own()) {
                  Everything in them stays, your maps, pictures and notes too. You can't get them
                  back or delete them later. An admin of this server finds a new owner, or deletes
                  them.
                } @else {
                  They then have no owner, and are listed first under All campaigns.
                }
                @if (withoutGm(); as names) {
                  Until then nobody can run {{ names }}: sessions planned there are called off.
                }
              </span>
            </label>
            <label class="choice">
              <input
                type="radio"
                [name]="group"
                value="DELETE"
                [checked]="chosen() === 'DELETE'"
                (change)="chosen.set('DELETE')"
              />
              <span>
                <strong>Delete them for everybody.</strong>
                At once and for good: they don't go to the trash.
              </span>
            </label>
            @if (own()) {
              <p class="hint">
                Want to leave some and delete others? Delete those first, under Your campaigns. Want
                a copy? Download them there first. Rather give one to somebody yourself? Under
                <strong>People</strong>, offer it to a Game Master, and wait for their yes.
              </p>
            }
          </fieldset>
        }
        <p class="hint">
          The nightly backups keep a copy for about two months (see the
          <a routerLink="/terms">terms of use</a>).
        </p>
        <label>
          <span
            >Type <strong>{{ p.displayName }}</strong> to confirm</span
          >
          <input
            name="confirmName"
            autocomplete="off"
            [value]="typed()"
            (input)="typed.set(valueOf($event))"
          />
        </label>
      } @else if (!error()) {
        <p class="hint" role="status">Finding what goes with it...</p>
      }
      @if (error(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
      @if (unanswered()) {
        <p class="hint unanswered" [id]="group + '-why'">
          Choose first what happens to the campaigns others are in.
        </p>
      }
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">
          {{ preview() ? 'Cancel' : 'Close' }}
        </button>
        @if (preview()) {
          <button
            type="button"
            class="danger"
            [disabled]="busy() || !confirmedName() || unanswered()"
            [attr.aria-describedby]="unanswered() ? group + '-why' : null"
            (click)="confirmed.emit(shared())"
          >
            Delete account
          </button>
        }
      </app-modal-actions>
    </app-modal>
  `,
  styles: `
    ul {
      margin: 0 0 var(--space-sm);
      padding-left: 1.25rem;
    }
    li + li {
      margin-top: var(--space-xs);
    }
    label {
      display: grid;
      gap: var(--space-xs);
    }
    li,
    .choice span {
      overflow-wrap: anywhere;
    }
    .shared {
      margin: var(--space-md) 0;
      padding: var(--space-sm) var(--space-md);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    /* Inside the frame rather than on it, where a question of two lines crosses the border */
    legend {
      float: left;
      width: 100%;
      margin-bottom: var(--space-sm);
      font-weight: 600;
    }
    legend + ul {
      clear: both;
    }
    .choice {
      grid-template-columns: auto 1fr;
      align-items: baseline;
      gap: var(--space-sm);
      margin-top: var(--space-sm);
    }
    .shared .hint {
      margin: var(--space-sm) 0 0;
    }
  `,
})
export class DeleteAccountDialog {
  /** What deleting takes with it; null while it loads. */
  readonly preview = input.required<AccountDeletionPreview | null>();
  /** One's own account (the home page), or another user's (the Users page): how the dialog speaks of it. */
  readonly own = input(true);
  /** While the deletion is under way: Delete waits. */
  readonly busy = input(false);
  /** Why loading the preview or deleting failed. */
  readonly error = input<string | null>(null);

  /** Confirmed, with what becomes of the campaigns others are in; null when there are none. */
  readonly confirmed = output<SharedCampaigns | null>();
  readonly canceled = output<void>();

  protected readonly group = `shared-campaigns-${nextId++}`;
  /** What was chosen for the campaigns others are in: nothing until it is, as either harms somebody. */
  protected readonly chosen = signal<SharedCampaigns | null>(null);
  /** The choice, while there are campaigns to choose for. */
  protected readonly shared = computed(() =>
    this.preview()?.sharedCampaigns.length ? this.chosen() : null,
  );
  protected readonly unanswered = computed(
    () => !!this.preview()?.sharedCampaigns.length && !this.chosen(),
  );
  /** The campaigns that would have no game master left. */
  protected readonly withoutGm = computed(() =>
    listed(
      (this.preview()?.sharedCampaigns ?? [])
        .filter((campaign) => !campaign.gameMasters.length)
        .map((campaign) => campaign.name),
    ),
  );

  /** The name typed to confirm. */
  protected readonly typed = signal('');
  /** Whether the name typed is the account's, as it is shown. */
  protected readonly confirmedName = computed(() => {
    const name = this.preview()?.displayName;
    return !!name && this.typed().trim() === name;
  });
  protected readonly heading = computed(() => {
    const name = this.preview()?.displayName;
    return this.own() ? 'Delete your account?' : `Delete ${name ?? 'this user'}'s account?`;
  });

  protected readonly valueOf = valueOf;

  /** A campaign others are in, with who they are and an offer of it that waits. */
  protected whoIsIn(campaign: SharedCampaign): string {
    const players = campaign.players === 1 ? '1 player' : `${campaign.players} players`;
    const gms = campaign.gameMasters.length
      ? `Game Master ${listed(campaign.gameMasters)}`
      : 'no other Game Master';
    const offer = campaign.offeredTo
      ? `. ${campaign.offeredTo} has not answered ${this.own() ? 'your' : 'the'} offer of it yet`
      : '';
    return `${campaign.name}: ${players}, ${gms}${offer}`;
  }
}
