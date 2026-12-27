import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { errorText } from '../../core/api-error';
import { NO_SIGNALS, OwnerOffer, Participant, TableSignals } from '../../core/models';
import { BoardActions } from '../../pages/board/board-actions';
import { AcceptCampaignDialog } from '../../ui/accept-campaign-dialog';
import { CopyButton } from '../../ui/copy-button';
import { Icon } from '../../ui/icon';
import { OfferCampaignDialog } from '../../ui/offer-campaign-dialog';
import { AdminMark } from '../admin-mark';
import { DescriptionTip } from '../description-tip';

/**
 * Who is in the game. Everyone sees a connection dot for every other participant (green while connected, gray once
 * disconnected), a moon by those who said they are away, each raised hand with its place in line, and a button that
 * copies their own personal rejoin link and one that says they are away (or back). A click on a hand lowers it: the
 * viewer's own, or (GM) anybody's; the GM can also lower them all.
 * The GM additionally gets a link button for each player, can remove a player who has gone, and can add someone who
 * has signed in by email. The campaign's owner also makes players GMs and back, removes GMs, and can offer the campaign
 * to another GM, who says yes or no on their own row (see AccessControl.md).
 */
@Component({
  selector: 'app-people-panel',
  imports: [Icon, AcceptCampaignDialog, OfferCampaignDialog, CopyButton, AdminMark, DescriptionTip],
  template: `
    <ul class="plain-list">
      @for (p of participants(); track p.id) {
        <li>
          <span class="name">
            {{ p.displayName }}
            @if (handPlace().get(p.id); as place) {
              @if (isGm() || p.id === selfId()) {
                <button
                  type="button"
                  class="small hand"
                  [attr.aria-label]="
                    'Lower the hand of ' + p.displayName + ', number ' + place + ' in line'
                  "
                  [title]="'Hand up, number ' + place + ' in line: click to lower it'"
                  (click)="actions.lowerHand(p.id)"
                >
                  <app-icon name="hand" [size]="14" />{{ place }}
                </button>
              } @else {
                <span
                  class="hand"
                  role="img"
                  [attr.aria-label]="'Hand up, number ' + place + ' in line'"
                  [title]="'Hand up, number ' + place + ' in line'"
                  ><app-icon name="hand" [size]="14" />{{ place }}</span
                >
              }
            }
            @if (away().has(p.id)) {
              <span class="moon" role="img" aria-label="away" title="Away for a moment">
                <app-icon name="moon" [size]="14" />
              </span>
            }
            <span class="badges">
              @if (p.role === 'GM') {
                <span
                  #crown
                  class="badge"
                  role="img"
                  tabindex="0"
                  [class.owner]="p.owner"
                  [attr.aria-label]="gmBadge(p)"
                >
                  <app-icon name="game-master" [size]="14" />
                  <app-description-tip compact [anchor]="crown" [description]="gmBadge(p)" />
                </span>
              }
              @if (p.admin) {
                <app-admin-mark class="badge admin" focusable />
              }
              @if (!p.account && accounts()) {
                <span
                  #guestMark
                  class="badge guest"
                  role="img"
                  tabindex="0"
                  aria-label="Guest: joined without signing in"
                >
                  <app-icon name="guest" [size]="14" />
                  <app-description-tip
                    compact
                    [anchor]="guestMark"
                    description="Guest: joined without signing in"
                  />
                </span>
              }
            </span>
          </span>
          @if (p.id === selfId()) {
            <!-- In the grid's order: the link in the second column, Away in the third, on one line. -->
            @if (linkMakers().get(p.id); as make) {
              <app-copy-button
                class="rejoin"
                [text]="make"
                label="Rejoin link"
                [ariaLabel]="'Rejoin link for ' + p.displayName"
                tooltip="Copy a personal link that brings you back as yourself, with your characters; your earlier links stop working"
                fieldLabel="Your rejoin link"
                failure="Could not make the link."
              />
            }
            <button
              type="button"
              class="small away-toggle"
              [attr.aria-pressed]="away().has(p.id)"
              [title]="
                away().has(p.id)
                  ? 'Say you are back'
                  : 'Say you are away for a moment: a moon shows by your name until you roll, move or end a turn'
              "
              (click)="actions.setAway(!away().has(p.id))"
            >
              <app-icon name="moon" [size]="14" />
              {{ away().has(p.id) ? 'Back' : 'Away' }}
            </button>
          } @else {
            <!-- Only a guest's link, for the owner: someone with an account comes back by signing in. -->
            @if (
              ownerManages() && p.role === 'PLAYER' && !p.account && linkMakers().get(p.id);
              as make
            ) {
              <app-copy-button
                class="rejoin"
                [text]="make"
                label="Rejoin link"
                [ariaLabel]="'Rejoin link for ' + p.displayName"
                tooltip="Copy a personal link that brings this player back as themselves, with their characters; their earlier links stop working"
                [fieldLabel]="'Rejoin link for ' + p.displayName + ': send it to them'"
                failure="Could not make the link."
              />
            }
            <span
              class="dot"
              [class.offline]="p.presence === 'DISCONNECTED'"
              role="img"
              [attr.aria-label]="
                p.displayName + (p.presence === 'CONNECTED' ? ' is connected' : ' is disconnected')
              "
              [title]="p.presence === 'CONNECTED' ? 'Connected' : 'Disconnected'"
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
                (click)="actions.removeParticipant(p)"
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
                      [disabled]="awaitingApproval()"
                      [attr.aria-label]="'Make ' + p.displayName + ' a GM'"
                      title="Make a game master: they can do everything in the campaign"
                      (click)="actions.setParticipantRole(p.id, 'GM')"
                    >
                      Make GM
                    </button>
                  }
                } @else {
                  <button
                    type="button"
                    class="small"
                    [attr.aria-label]="'Make ' + p.displayName + ' a player'"
                    (click)="actions.setParticipantRole(p.id, 'PLAYER')"
                  >
                    Make player
                  </button>
                  @if (offer()?.participantId === p.id) {
                    <span class="waiting">Offered the campaign</span>
                    <button
                      type="button"
                      class="small"
                      [attr.aria-label]="'Take back the offer to ' + p.displayName"
                      (click)="actions.withdrawOffer()"
                    >
                      Take back
                    </button>
                  } @else if (p.account && ownedCampaign() && !offer()) {
                    <button
                      type="button"
                      class="small"
                      [disabled]="awaitingApproval()"
                      [attr.aria-label]="'Offer the campaign to ' + p.displayName"
                      (click)="offering.set(p)"
                    >
                      Offer campaign...
                    </button>
                  }
                }
              </span>
            }
          }
          @if (p.id === selfId() && offer()?.participantId === p.id) {
            <div class="offered">
              <p>
                {{ ownerName() }} offers you this campaign.
                @if (offer()?.needsApproval) {
                  You can accept once an admin has approved your account.
                }
              </p>
              @if (!offer()?.needsApproval) {
                <button
                  type="button"
                  class="small"
                  (click)="acceptError.set(null); accepting.set(true)"
                >
                  Accept...
                </button>
              }
              <button type="button" class="small" [disabled]="answering()" (click)="answer(false)">
                No thanks
              </button>
              @if (!accepting() && acceptError(); as message) {
                <p class="problem" role="alert">{{ message }}</p>
              }
            </div>
          }
        </li>
      }
    </ul>
    @if (isGm() && signals().hands.length) {
      <button type="button" class="small lower-all" (click)="actions.lowerHand(null)">
        Lower all hands
      </button>
    }
    @if (isGm() && accounts()) {
      <form class="add" (submit)="$event.preventDefault(); add(email.value); email.value = ''">
        <input
          #email
          type="email"
          required
          [disabled]="awaitingApproval()"
          aria-label="Email of someone to add"
          placeholder="Add by email"
          title="Add someone who has signed in on this server, by the email they sign in with"
        />
        <button type="submit" class="small" [disabled]="adding() || awaitingApproval()">Add</button>
      </form>
      @if (addError(); as message) {
        <p class="problem" role="alert">{{ message }}</p>
      }
    }
    @if (offering(); as next) {
      <app-offer-campaign-dialog
        [name]="next.displayName"
        (confirmed)="offerTo(next)"
        (canceled)="offering.set(null)"
      />
    }
    @if (accepting()) {
      <app-accept-campaign-dialog
        [campaign]="campaign()"
        [owner]="ownerName()"
        [busy]="answering()"
        [error]="acceptError()"
        (confirmed)="answer(true)"
        (canceled)="accepting.set(false); acceptError.set(null)"
      />
    }
  `,
  styles: `
    ul {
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
    /* The campaign offered to the viewer, under their own name, for as long as it waits. */
    .offered {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs) var(--space-sm);
      margin-bottom: var(--space-sm);
    }
    .offered p {
      flex-basis: 100%;
      margin: 0;
      overflow-wrap: anywhere;
    }
    .waiting {
      align-self: center;
      color: var(--muted);
      font-size: var(--text-sm);
    }
    /* Green while connected, gray once disconnected; a faint ring of the same color around it. */
    .dot {
      grid-column: 3;
      justify-self: center;
      width: 0.7rem;
      height: 0.7rem;
      border-radius: 50%;
      background: var(--success);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--success) 25%, transparent);
    }
    .dot.offline {
      background: var(--muted);
      box-shadow: none;
    }
    .trash {
      grid-column: 4;
    }
    /* Your own Away button stands where the others' dots do. */
    .away-toggle {
      grid-column: 3;
      display: inline-flex;
      align-items: center;
      gap: var(--space-2xs);
    }
    .away-toggle[aria-pressed='true'] {
      color: var(--accent-text);
    }
    /* A raised hand in gold, with its place in line; the moon quiet, as being away is no call to act. */
    .hand {
      display: inline-flex;
      align-items: center;
      gap: 1px;
      margin-left: var(--space-2xs);
      vertical-align: middle;
      color: var(--gold);
      font-variant-numeric: tabular-nums;
    }
    button.hand {
      padding: 0 var(--space-2xs);
    }
    .moon {
      display: inline-flex;
      margin-left: var(--space-2xs);
      vertical-align: middle;
      color: var(--muted);
    }
    .lower-all {
      margin-top: var(--space-sm);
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
  /** Who said they are away, and the hands up in the order they went up. */
  readonly signals = input<TableSignals>(NO_SIGNALS);
  protected readonly away = computed(() => new Set(this.signals().away));
  /** Each raised hand's place in line, from 1. */
  protected readonly handPlace = computed(
    () => new Map(this.signals().hands.map((id, i) => [id, i + 1])),
  );

  /** Makes the rejoin links, removes players (the page confirms first) and changes who is GM and who owns. */
  protected readonly actions = inject(BoardActions);
  /** The campaign's name, for the question whether to become its owner. */
  readonly campaign = input('');
  /** The campaign offered to a GM, when the viewer is its owner or that GM; null for none. */
  readonly offer = input<OwnerOffer | null>(null);
  /**
   * Whether the viewer is the owner and waits for an admin's approval: they add nobody, make nobody a GM and do not
   * offer the campaign.
   */
  readonly awaitingApproval = input(false);
  /** The GM the owner is about to offer the campaign to, while the dialog asks. */
  protected readonly offering = signal<Participant | null>(null);
  /** Whether the dialog asks the viewer to accept the campaign offered to them. */
  protected readonly accepting = linkedSignal<OwnerOffer | null, boolean>({
    source: this.offer,
    computation: () => false, // answered, taken back or another one: there is nothing to accept any more
  });
  protected readonly answering = signal(false);
  protected readonly acceptError = signal<string | null>(null);
  /** The name of the owner, who offers it. */
  protected readonly ownerName = computed(
    () => this.participants().find((p) => p.owner)?.displayName ?? 'The owner',
  );
  protected readonly adding = signal(false);
  protected readonly addError = signal<string | null>(null);

  /**
   * For each participant, what makes their rejoin link when its button is pressed. Kept per participant, so the
   * buttons are not handed a new function at every check.
   */
  protected readonly linkMakers = computed(() => {
    const create = this.actions.rejoinLink;
    return new Map<string, () => Promise<string>>(
      this.participants().map((p) => [p.id, () => create(p)]),
    );
  });
  /** Whether the campaign has an owner: one made by someone signed in. */
  protected readonly ownedCampaign = computed(() => this.participants().some((p) => p.owner));
  /** Whether people here sign in, so someone can be added by email. */
  protected readonly accounts = computed(() => this.participants().some((p) => p.account));

  /** What a GM's crown says: gold for the campaign's owner. */
  protected gmBadge(p: Participant): string {
    return p.owner ? 'Game Master, owner of the campaign' : 'Game Master';
  }
  /**
   * Whether the viewer does what the owner does: the owner, or any GM of a campaign nobody owns (made without
   * signing in).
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
      await this.actions.addMember(email.trim());
    } catch (e) {
      this.addError.set(errorText(e, `Could not add ${email.trim()}.`));
    } finally {
      this.adding.set(false);
    }
  }

  protected offerTo(next: Participant): void {
    this.offering.set(null);
    this.actions.offerOwnership(next.id);
  }

  /** Takes the campaign offered to the viewer, or says no; what changes comes with the board's events. */
  protected async answer(accept: boolean): Promise<void> {
    if (this.answering()) {
      return;
    }
    this.answering.set(true);
    this.acceptError.set(null);
    try {
      await this.actions.answerOffer(accept);
      this.accepting.set(false);
    } catch (e) {
      this.acceptError.set(errorText(e, 'Could not send your answer. Try again.'));
    } finally {
      this.answering.set(false);
    }
  }
}
