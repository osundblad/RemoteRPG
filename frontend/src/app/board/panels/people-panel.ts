import { Component, computed, inject, input, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { BoardStore } from '../../core/board.store';
import { Participant, Presence } from '../../core/models';
import { CopyButton } from '../../ui/copy-button';
import { Icon } from '../../ui/icon';
import { ConfirmDialog } from '../confirm-dialog';

/**
 * Who is in the game. Everyone sees a connection dot for every other participant (green while connected, yellow when
 * the heartbeat has gone quiet, grey once disconnected) and a button that copies their own personal rejoin link.
 * The GM additionally gets a link button for each player, can remove a player who has gone, and can add someone who
 * has signed in by email. The campaign's owner also makes players GMs and back, removes GMs, and can hand the campaign
 * to another GM (see AccessControl.md).
 */
@Component({
  selector: 'app-people-panel',
  imports: [Icon, ConfirmDialog, CopyButton],
  template: `
    <ul>
      @for (p of participants(); track p.id) {
        <li>
          <span class="name">
            {{ p.displayName }}
            <span class="badges">
              @if (p.role === 'GM') {
                <span
                  class="badge"
                  [class.owner]="p.owner"
                  [title]="p.owner ? 'Game Master, owner of the campaign' : 'Game Master'"
                >
                  <app-icon name="game-master" [size]="14" />
                  <span class="sr-only">{{
                    p.owner ? '(Game Master, owner)' : '(Game Master)'
                  }}</span>
                </span>
              }
              @if (p.admin) {
                <span class="badge admin" title="Admin of the server">
                  <app-icon name="shield" [size]="14" />
                  <span class="sr-only">(admin)</span>
                </span>
              }
              @if (!p.account && accounts()) {
                <span class="badge guest" title="Guest: joined without signing in">
                  <app-icon name="guest" [size]="14" />
                  <span class="sr-only">(guest)</span>
                </span>
              }
            </span>
          </span>
          @if (p.id === selfId()) {
            @if (linkMakers().get(p.id); as make) {
              <app-copy-button
                class="rejoin"
                [text]="make"
                label="Rejoin link"
                [ariaLabel]="'Rejoin link for ' + p.displayName"
                tooltip="Copy a personal link that brings you back as yourself, with your characters"
                fieldLabel="Your rejoin link"
                failure="Could not make the link."
              />
            }
          } @else {
            <!-- Only a guest's link: someone with an account comes back by signing in. -->
            @if (isGm() && p.role === 'PLAYER' && !p.account && linkMakers().get(p.id); as make) {
              <app-copy-button
                class="rejoin"
                [text]="make"
                label="Rejoin link"
                [ariaLabel]="'Rejoin link for ' + p.displayName"
                tooltip="Copy a personal link that brings this player back as themselves, with their characters"
                [fieldLabel]="'Rejoin link for ' + p.displayName + ': send it to them'"
                failure="Could not make the link."
              />
            }
            <span
              class="dot"
              [class.away]="p.presence === 'AWAY'"
              [class.offline]="p.presence === 'DISCONNECTED'"
              role="img"
              [attr.aria-label]="p.displayName + ' is ' + presenceLabel(p.presence)"
              [title]="presenceTitle(p.presence)"
            ></span>
            @if (
              isGm() &&
              p.presence === 'DISCONNECTED' &&
              (p.role === 'PLAYER' || (ownerManages() && !p.owner))
            ) {
              <button
                type="button"
                class="trash"
                [attr.aria-label]="'remove ' + p.displayName"
                title="Remove this player; their tokens become GM tokens"
                (click)="remove.emit(p)"
              >
                <app-icon name="trash" [size]="16" />
              </button>
            }
            @if (ownerManages() && !p.owner) {
              <span class="manage">
                @if (p.role === 'PLAYER') {
                  @if (p.account || !ownedCampaign()) {
                    <button
                      type="button"
                      class="small"
                      [attr.aria-label]="'Make ' + p.displayName + ' a GM'"
                      title="Make a game master: they can do everything in the campaign"
                      (click)="store.setParticipantRole(p.id, 'GM')"
                    >
                      Make GM
                    </button>
                  }
                } @else {
                  <button
                    type="button"
                    class="small"
                    [attr.aria-label]="'Make ' + p.displayName + ' a player'"
                    (click)="store.setParticipantRole(p.id, 'PLAYER')"
                  >
                    Make player
                  </button>
                  @if (p.account && ownedCampaign()) {
                    <button
                      type="button"
                      class="small"
                      [attr.aria-label]="'Give the campaign to ' + p.displayName"
                      (click)="handOver.set(p)"
                    >
                      Make owner
                    </button>
                  }
                }
              </span>
            }
          }
        </li>
      }
    </ul>
    @if (isGm() && accounts()) {
      <form class="add" (submit)="$event.preventDefault(); add(email.value); email.value = ''">
        <input
          #email
          type="email"
          required
          aria-label="Email of someone to add"
          placeholder="Add by email"
          title="Add someone who has signed in on this server, by the email they sign in with"
        />
        <button type="submit" class="small" [disabled]="adding()">Add</button>
      </form>
      @if (addError(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
    }
    <app-confirm-dialog
      [open]="handOver() !== null"
      heading="Give the campaign away?"
      [message]="
        (handOver()?.displayName ?? '') +
        ' becomes the owner: they can delete the campaign, make GMs and remove them, you included.'
      "
      confirmLabel="Give it away"
      (confirmed)="confirmHandOver()"
      (cancelled)="handOver.set(null)"
    />
  `,
  styles: `
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
      display: grid;
      grid-template-columns: 1fr auto auto auto;
      column-gap: var(--space-sm);
      row-gap: var(--space-xs);
    }
    li {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      align-items: center;
    }
    .name {
      grid-column: 1;
      overflow-wrap: anywhere;
    }
    /* The rejoin link's copy button (a small button, not the global button.link, which reads as a link). */
    .rejoin {
      grid-column: 2;
    }
    /* Green while connected, gold when away, grey once disconnected; a faint ring of the same colour around it. */
    .dot {
      grid-column: 3;
      justify-self: center;
      width: 0.7rem;
      height: 0.7rem;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 25%, transparent);
    }
    .dot.away {
      background: var(--gold);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--gold) 25%, transparent);
    }
    .dot.offline {
      background: var(--muted);
      box-shadow: none;
    }
    .trash {
      grid-column: 4;
    }
    .badges {
      display: inline-flex;
      gap: var(--space-2xs);
      vertical-align: middle;
      color: var(--muted);
    }
    .badge {
      display: inline-flex;
    }
    .badge.owner {
      color: var(--gold);
    }
    .badge.admin {
      color: var(--accent);
    }
    .manage {
      grid-column: 1 / -1;
      display: flex;
      gap: var(--space-xs);
    }
    .add {
      display: flex;
      gap: var(--space-xs);
      margin-top: var(--space-sm);
    }
    .add input {
      flex: 1;
      min-width: 0;
    }
    .problem {
      margin: var(--space-xs) 0 0;
    }
  `,
})
export class PeoplePanel {
  readonly participants = input.required<readonly Participant[]>();
  /** The viewer's own participant id, so their row shows a self link instead of a connection dot. */
  readonly selfId = input<string | null>(null);
  /** Whether the viewer is the game master, who also gets per-player link and remove controls. */
  readonly isGm = input<boolean>(false);
  /** Creates a personal rejoin link for a participant (the viewer's own, or a guest player's for the GM). */
  readonly rejoinLink = input<((participant: Participant) => Promise<string>) | null>(null);
  /** GM only: asks to remove a player (the page confirms first). */
  readonly remove = output<Participant>();

  protected readonly store = inject(BoardStore);
  /** The GM the owner is about to give the campaign to, while the dialog asks. */
  protected readonly handOver = signal<Participant | null>(null);
  protected readonly adding = signal(false);
  protected readonly addError = signal<string | null>(null);

  /** Whether the campaign has an owner: one made by someone signed in with Google. */
  /**
   * For each participant, what makes their rejoin link when its button is pressed; none without {@link rejoinLink}.
   * Kept per participant, so the buttons are not handed a new function at every check.
   */
  protected readonly linkMakers = computed(() => {
    const create = this.rejoinLink();
    return new Map<string, () => Promise<string>>(
      create ? this.participants().map((p) => [p.id, () => create(p)]) : [],
    );
  });
  protected readonly ownedCampaign = computed(() => this.participants().some((p) => p.owner));
  /** Whether people here sign in with Google, so someone can be added by email. */
  protected readonly accounts = computed(() => this.participants().some((p) => p.account));
  /**
   * Whether the viewer does what the owner does: the owner, or any GM of a campaign nobody owns (made without
   * Google sign-in).
   */
  protected readonly ownerManages = computed(
    () =>
      this.isGm() &&
      (!this.ownedCampaign() || this.participants().some((p) => p.id === this.selfId() && p.owner)),
  );

  protected async add(email: string): Promise<void> {
    if (!email.trim()) {
      return;
    }
    this.adding.set(true);
    this.addError.set(null);
    try {
      await this.store.addMember(email.trim());
    } catch (e) {
      this.addError.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : `Could not add ${email.trim()}.`,
      );
    } finally {
      this.adding.set(false);
    }
  }

  protected confirmHandOver(): void {
    const next = this.handOver();
    this.handOver.set(null);
    if (next) {
      this.store.transferOwnership(next.id);
    }
  }

  protected presenceLabel(presence: Presence): string {
    return presence === 'CONNECTED' ? 'connected' : presence === 'AWAY' ? 'away' : 'disconnected';
  }

  protected presenceTitle(presence: Presence): string {
    return presence === 'CONNECTED'
      ? 'Connected'
      : presence === 'AWAY'
        ? 'No heartbeat for a while'
        : 'Disconnected';
  }
}
