import { Component, computed, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AccountDeletionPreview } from '../core/models';
import { Modal, ModalActions } from './modal';
import { valueOf } from './dom-events';

/**
 * Asks to confirm deleting an account (see AccessControl.md), one's own on the home page or a user's on the Users
 * page: says what goes with it (the campaigns owned, the places in others, the table projects) and is confirmed by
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
              <strong>{{ own() ? 'The campaigns you own' : 'The campaigns they own' }}</strong>,
              deleted with everything in them: {{ p.ownedCampaigns.join(', ') }}. Everybody playing
              them loses them; to let a group play on, offer its campaign to another GM first
              (<strong>Offer campaign...</strong> under <strong>People</strong>), and wait for their
              yes.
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
      <app-modal-actions>
        <button type="button" (click)="canceled.emit()">
          {{ preview() ? 'Cancel' : 'Close' }}
        </button>
        @if (preview()) {
          <button
            type="button"
            class="danger"
            [disabled]="busy() || !confirmedName()"
            (click)="confirmed.emit()"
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

  readonly confirmed = output<void>();
  readonly canceled = output<void>();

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
}
