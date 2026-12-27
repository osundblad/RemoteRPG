import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { AppVersionService } from '../core/app-version';
import { HelpTabLink } from '../core/help-tab';
import { ConnectionState } from '../core/board-socket.service';
import { isHexes } from '../core/hexes';
import {
  GameTime,
  GridShape,
  NO_SIGNALS,
  Participant,
  SafetyCardKind,
  Saving,
  SessionSettings,
  OwnerOffer,
  TableSignals,
  TokenSnap,
} from '../core/models';
import { BoardActions } from '../pages/board/board-actions';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icon';
import { ToolDisplay } from './tool-buttons';
import { solidColor } from './color';
import { ConfirmDialog } from './confirm-dialog';
import { inviteLink } from './invite-link';
import { PeoplePanel } from './panels/people-panel';
import { anyModalOpen, Modal } from '../ui/modal';
import { AboutCredits } from '../ui/about-credits';
import { FEEDBACK_TITLE } from '../ui/feedback-link';
import { DiscordAnnounce } from './discord-announce';
import { BoardSchedule } from '../schedule/board-schedule';
import { BoardTime } from './game-time/board-time';
import { NotSaved } from './not-saved';
import { PlayerRules } from './player-rules';
import { menuItemFor } from '../ui/menu-keys';
import { LimitsService } from '../core/limits';

/** How the top bar's tooltip words where tokens land while Move is in hand. */
const SNAP_TEXT: Record<TokenSnap, string> = {
  FREE: 'tokens land anywhere',
  HALF: 'tokens land on half squares',
  GRID: 'tokens land in the middle of squares',
};
/** {@link SNAP_TEXT} on a hex map, where Half lands tokens as Grid does. */
const HEX_SNAP_TEXT: Record<TokenSnap, string> = {
  FREE: 'tokens land anywhere',
  HALF: 'tokens land in the middle of hexes',
  GRID: 'tokens land in the middle of hexes',
};

/** The safety card's choices, in the menu's order, with what each asks for. */
export const SAFETY_CHOICES: readonly { kind: SafetyCardKind; label: string; sub: string }[] = [
  { kind: 'SKIP', label: 'Skip this', sub: "Move past what's happening" },
  { kind: 'PAUSE', label: 'Pause', sub: 'A short break' },
  { kind: 'REWIND', label: 'Rewind', sub: 'Take back what just happened' },
];

/**
 * Top bar: campaign (the GM renames it with a double-click), People (how many are connected, and a gold hand while
 * hands are up; a box with who is in the game, and for the GM the invite link and join code above them), a player's
 * hand to raise, the safety card (a menu of what to ask for), the in-game time while the GM keeps it, the tool in hand with its color (with Move, a grid
 * while tokens snap), the player view switch (GM), the connection when it is lost (while connected only screen readers
 * hear of it), the GM's random tables and Campaign page and everybody's help (icons, with words where there is room),
 * and last who you are: a menu with what is seldom needed during play (Away, All campaigns, Settings, About, Feedback,
 * and Leave).
 */
@Component({
  selector: 'app-board-header',
  imports: [
    Icon,
    HelpTabLink,
    ConfirmDialog,
    CopyButton,
    PeoplePanel,
    Modal,
    AboutCredits,
    DiscordAnnounce,
    BoardSchedule,
    BoardTime,
    NotSaved,
    PlayerRules,
  ],
  template: `
    @if (renaming()) {
      <input
        #rename
        class="rename"
        type="text"
        [attr.maxlength]="limits().campaignNameLength"
        aria-label="Campaign name"
        [value]="sessionName()"
        (keydown.enter)="commitRename(rename.value)"
        (keydown.escape)="renaming.set(false)"
        (blur)="commitRename(rename.value)"
      />
    } @else {
      <strong
        class="campaign ellipsis"
        [class.renamable]="isGm()"
        [title]="isGm() ? sessionName() + ' — double-click to rename' : sessionName()"
        (dblclick)="startRename()"
        >{{ sessionName() }}</strong
      >
    }
    <span class="people">
      <button
        type="button"
        class="small labelled"
        [attr.aria-label]="offeredToMe() ? 'People: this campaign is offered to you' : 'People'"
        aria-haspopup="dialog"
        [attr.aria-expanded]="peopleOpen()"
        [title]="peopleTitle()"
        [class.pointed]="pointed() && peopleOpen()"
        (click)="
          menuOpen.set(false);
          cardOpen.set(false);
          pointed.set(false);
          peopleOpen.set(!peopleOpen())
        "
      >
        <app-icon name="people" [size]="14" />
        <span class="word">People</span>
        <span class="count">{{ connectedCount() }}/{{ participants().length }}</span>
        @if (signals().hands.length) {
          <app-icon class="hands-up" name="hand" [size]="14" />
        }
        @if (offeredToMe()) {
          <app-icon class="offered" name="game-master" [size]="14" />
        }
      </button>
      @if (peopleOpen()) {
        <div class="people-box floating" role="dialog" aria-label="People">
          <app-board-schedule />
          @if (isGm() && joinCode(); as code) {
            <section class="invite" aria-label="Invite players">
              <h3>Invite</h3>
              <p>
                Send the players the link. They can also type the invitation code on the front page.
              </p>
              <p class="code-row">
                Invitation code <code>{{ code }}</code>
              </p>
              <div class="buttons">
                <app-copy-button
                  [text]="inviteLink(code)"
                  label="Copy invite link"
                  primary
                  fieldLabel="Invite link"
                />
                <button
                  type="button"
                  class="small"
                  [disabled]="awaitingApproval()"
                  title="A new invitation code: the old one, and invite links with it, stop working"
                  (click)="confirmingNewCode.set(true)"
                >
                  New code
                </button>
              </div>
              @if (awaitingApproval()) {
                <p>
                  You can make a new code, add people by email, make GMs and offer the campaign once
                  an admin has approved your account.
                </p>
              }
            </section>
            <app-discord-announce />
            <h3>In the game</h3>
          }
          <app-people-panel
            [participants]="participants()"
            [selfId]="selfId()"
            [isGm]="isGm() && !viewAsPlayers()"
            [signals]="signals()"
            [offer]="viewAsPlayers() ? null : offer()"
            [campaign]="sessionName()"
            [awaitingApproval]="awaitingApproval()"
          />
        </div>
      }
    </span>
    @if (settings(); as s) {
      <app-player-rules
        [settings]="s"
        [canChange]="isGm() && !viewAsPlayers()"
        [isGm]="isGm()"
        [gmAway]="gmAway()"
      />
    }
    @if (!isGm()) {
      <button
        type="button"
        class="small raise-hand"
        [class.up]="handUp()"
        [attr.aria-pressed]="handUp()"
        aria-label="Raise hand"
        [title]="
          handUp()
            ? 'Lower your hand'
            : 'Raise your hand: the GM sees you have something to say, in turn'
        "
        (click)="actions.raiseHand(!handUp())"
      >
        <app-icon name="hand" [size]="16" />
      </button>
    }
    @if (safetyCard()) {
      <span class="card">
        <button
          #cardButton
          type="button"
          class="small"
          aria-label="Safety card"
          aria-haspopup="menu"
          [attr.aria-expanded]="cardOpen()"
          title="Safety card: ask to skip, pause or rewind. Nobody sees who."
          (click)="toggleCard()"
          (keydown.arrowdown)="$event.preventDefault(); openCard()"
        >
          <app-icon name="safety-card" [size]="16" />
        </button>
        @if (cardOpen()) {
          <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
          <div
            class="card-menu floating"
            role="menu"
            aria-label="Safety card"
            (keydown)="cardKey($event)"
          >
            <p class="card-lead">Everyone sees it at once. Nobody sees who sent it.</p>
            @if (noGm()) {
              <p class="card-lead no-gm">No GM is on the board right now.</p>
            }
            @for (choice of safetyChoices; track choice.kind) {
              <button #cardItem type="button" role="menuitem" (click)="playCard(choice.kind)">
                <span class="choice">
                  <strong>{{ choice.label }}</strong>
                  <span class="sub">{{ choice.sub }}</span>
                </span>
              </button>
            }
            <div class="menu-divider" role="separator"></div>
            <a
              #cardItem
              role="menuitem"
              href="#/help#safety-tools"
              appHelpTab
              (click)="cardOpen.set(false)"
            >
              <app-icon name="help" [size]="16" /> How the safety card works
            </a>
          </div>
        }
      </span>
    }
    <app-board-time [time]="time()" [isGm]="isGm()" />
    @if (isGm() && joinCode()) {
      <app-confirm-dialog
        [open]="confirmingNewCode()"
        heading="Make a new invitation code?"
        message="The current invitation code, and every invite link with it, stops working. Players already in the game stay in it; send the new link to anyone who still has to join."
        confirmLabel="Make a new code"
        (confirmed)="confirmingNewCode.set(false); newJoinCode.emit()"
        (canceled)="confirmingNewCode.set(false)"
      />
    }
    <span class="separator" aria-hidden="true"></span>
    @if (asPlayer()) {
      <button
        type="button"
        class="small"
        title="You entered as a player and have only a player's rights; go back to running the game"
        (click)="backToGm.emit()"
      >
        Back to GM
      </button>
    }
    @if (tool(); as t) {
      <span class="tool" role="status" [attr.aria-label]="toolText()" [title]="toolText()">
        <app-icon [name]="t.icon" [size]="16" />
        @if (toolSnap()) {
          <app-icon class="tool-snap" [name]="hexes() ? 'hex-grid' : 'grid'" [size]="16" />
        }
        @if (toolColor(); as color) {
          <span
            class="tool-color color-box"
            [style.--color]="color"
            [style.--color-solid]="solidColor(color)"
          ></span>
        }
      </span>
    }
    <span class="spacer"></span>
    @if (isGm()) {
      <!-- First after the space, which it grows into, so that no button moves when it comes. -->
      <app-not-saved [saving]="saving()" [connected]="connection() === 'connected'" />
      <button
        type="button"
        class="small view-toggle"
        [class.active]="viewAsPlayers()"
        [attr.aria-pressed]="viewAsPlayers()"
        (click)="viewAsPlayersChange.emit(!viewAsPlayers())"
        [title]="
          viewAsPlayers()
            ? 'Back to the GM view, with everything and all GM tools'
            : 'See the board exactly as the players see it, with their controls'
        "
      >
        {{ viewAsPlayers() ? 'Back to GM view' : 'Player view' }}
      </button>
    }
    <!--
      Connected is the normal state: said only to screen readers; losing the connection is spelled out. Where it was,
      Reload for new version comes once a deploy has brought one (see AppVersionService).
    -->
    @if (connection() === 'connected') {
      <span class="conn ok sr-only" role="status" aria-label="Connected"></span>
      @if (version.available()) {
        <button
          type="button"
          class="small labelled page new-version"
          aria-label="Reload for new version"
          title="Reload to get the new version. The game is kept; open windows close."
          (click)="version.reload()"
        >
          <app-icon name="reload" [size]="16" />
          <span class="word">Reload for new version</span>
        </button>
      }
    } @else {
      <span class="conn lost" role="status">Reconnecting...</span>
    }
    @if (isGm()) {
      <button
        type="button"
        class="small labelled page"
        aria-label="Random tables"
        title="Random tables: your table projects and other game masters' public ones"
        (click)="openGenerator.emit()"
      >
        <app-icon name="random-tables" [size]="16" />
        <span class="word">Tables</span>
      </button>
      <button
        type="button"
        class="small labelled page"
        aria-label="Campaign"
        title="Campaign: its name, picture, files, Discord channel and Game System (stats, skills, hit points, gear...)"
        (click)="openCampaign.emit()"
      >
        <app-icon name="rules" [size]="16" />
        <span class="word">Campaign</span>
      </button>
    }
    <a
      class="small labelled page help"
      href="#/help"
      appHelpTab
      aria-label="Help"
      title="Help: how everything works (opens in a tab of its own, so the game stays open here)"
    >
      <app-icon name="help" [size]="16" />
      <span class="word">Help</span>
    </a>
    <!-- Over the board, so the game stays as it is; its link opens the help tab for the same reason. -->
    @if (aboutOpen()) {
      <app-modal heading="About RemoteRPG" width="40rem" (canceled)="closeAbout()">
        <app-about-credits class="two-columns" [headingLevel]="3">
          <a href="#/help" appHelpTab>The help</a> tells how everything works.
        </app-about-credits>
        <div class="about-buttons">
          <button type="button" (click)="closeAbout()">Close</button>
        </div>
      </app-modal>
    }
    <span class="me-separator" aria-hidden="true"></span>
    <span class="me">
      <button
        #meButton
        type="button"
        class="small who"
        aria-haspopup="menu"
        [attr.aria-expanded]="menuOpen()"
        [title]="meTitle()"
        (click)="toggleMenu()"
        (keydown.arrowdown)="$event.preventDefault(); openMenu()"
      >
        {{ displayName() }}
        <span
          class="role"
          [class.gm]="isGm()"
          role="img"
          [attr.aria-label]="isGm() ? 'Game Master' : 'Player'"
        >
          <app-icon [name]="isGm() ? 'game-master' : 'player'" [size]="16" />
        </span>
        <app-icon class="chevron" name="chevron-down" [size]="14" />
      </button>
      @if (menuOpen()) {
        <!-- eslint-disable-next-line @angular-eslint/template/interactive-supports-focus -- the keys come from its items, which take the focus -->
        <div
          class="me-menu floating"
          role="menu"
          [attr.aria-label]="displayName()"
          (keydown)="menuKey($event)"
        >
          @if (awayAndPaused()) {
            <button
              #menuItem
              type="button"
              role="menuitem"
              title="Say you are back, and end the pause: the players move their PCs again"
              (click)="menuOpen.set(false); actions.comeBack(true)"
            >
              <app-icon name="moon" [size]="16" /> I'm back, let the players move
            </button>
          }
          <button
            #menuItem
            type="button"
            role="menuitem"
            [title]="
              awayAndPaused()
                ? 'Say you are back; the pause stays until you let the players move'
                : away()
                  ? 'Say you are back'
                  : 'Say you are away: a moon shows by your name in People and the fight list until you roll, move or end a turn'
            "
            (click)="menuOpen.set(false); toggleAway()"
          >
            <app-icon name="moon" [size]="16" /> {{ away() ? "I'm back" : 'Away for a moment' }}
          </button>
          @if (mayGoAwayPausing()) {
            <button
              #menuItem
              type="button"
              role="menuitem"
              title="Players can't move PCs until you let them. Sheets still work."
              (click)="menuOpen.set(false); actions.goAwayPausing()"
            >
              <app-icon name="moon" [size]="16" /> Away, and pause the players
            </button>
          }
          @if (seesAllCampaigns()) {
            <button
              #menuItem
              type="button"
              role="menuitem"
              title="All campaigns: every campaign on this server, for its admins"
              (click)="choose(openAdmin)"
            >
              <app-icon name="admin" [size]="16" /> All campaigns
            </button>
          }
          <button
            #menuItem
            type="button"
            role="menuitem"
            title="Settings: your own preferences in this browser (shortcuts, palettes, ...)"
            (click)="choose(openSettings)"
          >
            <app-icon name="settings" [size]="16" /> Settings
          </button>
          <button
            #menuItem
            type="button"
            role="menuitem"
            title="About RemoteRPG: who made it, and the open source it is made with"
            (click)="menuOpen.set(false); aboutOpen.set(true)"
          >
            <app-icon name="info" [size]="16" /> About
          </button>
          <a
            #menuItem
            role="menuitem"
            href="#/feedback"
            appHelpTab
            [title]="feedbackTitle"
            (click)="menuOpen.set(false)"
          >
            <app-icon name="feedback" [size]="16" /> Feedback
          </a>
          <div class="menu-divider" role="separator"></div>
          <!-- Off the board: last, apart from the pages. -->
          @if (guest()) {
            <button
              #menuItem
              type="button"
              role="menuitem"
              title="For a shared computer: the next person here can't come back as you"
              (click)="choose(forgetMe)"
            >
              <app-icon name="guest" [size]="16" /> Forget me on this computer...
            </button>
          }
          <button
            #menuItem
            type="button"
            role="menuitem"
            title="To your campaigns; you stay in this one"
            (click)="choose(goHome)"
          >
            <app-icon name="leave" [size]="16" /> Back to home
          </button>
        </div>
      }
    </span>
  `,
  styles: `
    /* A long name (up to 100 characters) is cut short rather than wrapping the bar; the tooltip has all of it. */
    .campaign {
      max-width: 20rem;
    }
    .campaign.renamable {
      cursor: text;
    }
    .rename {
      padding: var(--space-2xs) var(--space-xs);
      width: 14rem;
      font-weight: 600;
    }
    :host {
      display: flex;
      align-items: center;
      gap: var(--space-lg);
      padding: var(--space-sm) var(--space-lg);
      background: var(--panel);
      flex-wrap: wrap;
    }
    .conn {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    /* Who you are, at the end of the bar as an account menu is: quiet, as it is seldom needed during play. */
    .who {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      border-color: transparent;
      background: none;
      color: var(--muted);
    }
    .who[aria-expanded='true'] {
      background: var(--tint-hover);
      color: var(--text);
    }
    .chevron {
      opacity: 0.8;
    }
    .me {
      position: relative;
    }
    .me-menu {
      position: absolute;
      top: calc(100% + var(--space-xs));
      right: 0;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      min-width: 12rem;
      padding: var(--space-xs);
    }
    .me-menu [role='menuitem'] {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border: none;
      border-radius: var(--radius);
      background: none;
      color: inherit;
      font-size: var(--text-sm);
      text-align: left;
      text-decoration: none;
      white-space: nowrap;
    }
    .me-menu [role='menuitem']:hover,
    .me-menu [role='menuitem']:focus-visible,
    .card-menu [role='menuitem']:hover,
    .card-menu [role='menuitem']:focus-visible {
      background: var(--tint);
    }
    /*
     * Raised hands in gold: on People while any is up, and on a player's own button while theirs is. So is the crown on
     * People while the campaign is offered to the viewer.
     */
    .hands-up,
    .offered,
    .raise-hand.up {
      color: var(--gold);
    }
    .raise-hand,
    .card > button {
      display: inline-flex;
    }
    .card {
      position: relative;
    }
    .card-menu {
      position: absolute;
      top: calc(100% + var(--space-xs));
      left: 0;
      z-index: var(--z-header);
      display: flex;
      flex-direction: column;
      width: 19rem;
      padding: var(--space-xs);
    }
    .card-lead {
      margin: var(--space-xs) var(--space-md) var(--space-sm);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .card-lead.no-gm {
      color: var(--text);
    }
    .card-menu [role='menuitem'] {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      padding: var(--space-sm) var(--space-md);
      border: none;
      border-radius: var(--radius);
      background: none;
      color: inherit;
      font-size: var(--text-sm);
      text-align: left;
      text-decoration: none;
    }
    .choice {
      display: flex;
      flex-direction: column;
    }
    .choice .sub {
      color: var(--muted);
    }
    .menu-divider {
      height: 1px;
      margin: var(--space-xs) 0;
      background: var(--border);
    }
    .role {
      display: inline-flex;
    }
    .role.gm {
      color: var(--gold);
    }
    .conn.lost {
      color: #000;
      background: var(--warning);
      padding: var(--space-2xs) var(--space-sm);
      border-radius: var(--radius);
      font-weight: 600;
    }
    .invite code {
      background: var(--inset);
      padding: var(--space-2xs) var(--space-sm);
      border-radius: var(--radius);
      letter-spacing: 0.1em;
    }
    .separator,
    .me-separator {
      align-self: stretch;
      width: 1px;
      margin: 0.15rem 0;
      background: var(--border);
    }
    .tool {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
      color: var(--muted);
    }
    .tool-color {
      width: 14px;
      height: 14px;
      border-radius: var(--radius-sm);
      /* As strong as a field's edge, so the box of a dark color still shows on the bar. */
      border: 1px solid var(--field-border);
    }
    /* Amber, not the accent of a pressed button: a mode the GM must not forget they are in (seeing what players see). */
    .view-toggle.active {
      background: var(--warning);
      color: #000;
    }
    /* Help is a link, as it opens in a new tab, drawn like the buttons beside it. */
    a.help {
      padding: var(--space-xs) var(--space-sm);
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      font-size: var(--text-sm);
      text-decoration: none;
      color: inherit;
    }
    a.help:hover {
      border-color: var(--accent);
    }
    .labelled {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .new-version app-icon {
      color: var(--accent-text);
    }
    /*
     * Where the bar would run out of room with the longest campaign name (and "Back to GM view"), the page buttons keep
     * only their icons; their names stay in the tooltips and for screen readers. On a phone People does too.
     */
    @media (max-width: 1100px) {
      .page .word {
        display: none;
      }
    }
    /* On a phone People keeps only its icon too. */
    @media (max-width: 640px) {
      :host {
        gap: var(--space-sm);
        padding: var(--space-xs) var(--space-sm);
      }
      .labelled .word {
        display: none;
      }
    }
    .people {
      position: relative;
    }
    /* Opened from the getting-started card: the button that opens the box, marked while it is open. */
    .people > button.pointed {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
      animation: pointed 0.5s ease-in-out 4 alternate;
    }
    @keyframes pointed {
      to {
        outline-offset: 5px;
      }
    }
    .people .count {
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .people-box {
      position: absolute;
      top: calc(100% + var(--space-xs));
      left: 0;
      z-index: var(--z-header);
      width: 22rem;
      max-height: calc(100vh - 5rem);
      overflow-y: auto;
      padding: var(--space-md);
    }
    .people-box h3 {
      margin: 0 0 var(--space-sm);
      font-size: var(--text-sm);
    }
    .invite {
      margin-bottom: var(--space-md);
      padding-bottom: var(--space-md);
      border-bottom: 1px solid var(--border);
    }
    .invite p {
      margin: 0 0 var(--space-sm);
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .invite .code-row {
      color: var(--text);
    }
    .about-buttons {
      display: flex;
      justify-content: flex-end;
    }
    .invite .buttons {
      display: flex;
      gap: var(--space-xs);
    }
  `,
})
export class BoardHeader {
  protected readonly limits = inject(LimitsService).limits;
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;
  /** Whether a new version of the app is out, and Reload for it. */
  protected readonly version = inject(AppVersionService);

  readonly sessionName = input.required<string>();
  readonly displayName = input.required<string>();
  readonly isGm = input.required<boolean>();
  readonly joinCode = input<string | null>(null);
  /** Everybody in the game, for the People button and its box. */
  readonly participants = input<readonly Participant[]>([]);
  /** The viewer's own participant, whose rejoin link the box offers. */
  readonly selfId = input<string | null>(null);
  /** Who said they are away, and the hands up in the order they went up. */
  readonly signals = input<TableSignals>(NO_SIGNALS);
  /** The campaign offered to a GM, when the viewer is its owner or that GM; null for none. */
  readonly offer = input<OwnerOffer | null>(null);
  /** Whether it is offered to the viewer, whom the People button tells for as long as it waits. */
  protected readonly offeredToMe = computed(() => {
    const offer = this.offer();
    return offer !== null && offer.participantId === this.selfId() && !this.viewAsPlayers();
  });
  /** Whether the campaign has the safety card on (the GM's switch on the Campaign page). */
  readonly safetyCard = input(true);
  /** The campaign's in-game time, shown after the safety card while the GM keeps it. */
  readonly time = input<GameTime | null>(null);
  /** The campaign's settings, for what players may do (see PlayerRules); null before the board has come. */
  readonly settings = input<SessionSettings | null>(null);
  /** Raises hands, says the viewer is away, and plays the safety card. */
  protected readonly actions = inject(BoardActions);
  protected readonly safetyChoices = SAFETY_CHOICES;
  /** Whether the viewer's own hand is up. */
  protected readonly handUp = computed(() => this.signals().hands.includes(this.selfId() ?? ''));
  /** Whether the viewer said they are away. */
  protected readonly away = computed(() => this.signals().away.includes(this.selfId() ?? ''));
  /** Whether the viewer may pause the players' moves here: a GM, but not in the player view. */
  private readonly changesRules = computed(
    () => this.isGm() && !this.viewAsPlayers() && !!this.settings(),
  );
  /** Whether the menu offers to pause the players' moves on going away: not while they are paused already. */
  protected readonly mayGoAwayPausing = computed(
    () => this.changesRules() && !this.away() && !this.settings()?.playersFrozen,
  );
  /** Whether the viewer is a GM away with the moves paused, who says on coming back whether the players move again. */
  protected readonly awayAndPaused = computed(
    () => this.changesRules() && this.away() && !!this.settings()?.playersFrozen,
  );
  /** Whether every GM on the board said they are away (not when none is there). */
  protected readonly gmAway = computed(() => {
    const gms = this.participants().filter((p) => p.role === 'GM' && p.presence === 'CONNECTED');
    return gms.length > 0 && gms.every((p) => this.signals().away.includes(p.id));
  });
  /** For a player, whether no GM is on the board to see a card now (it is sent all the same, and kept for them). */
  protected readonly noGm = computed(
    () =>
      !this.isGm() &&
      !this.participants().some((p) => p.role === 'GM' && p.presence === 'CONNECTED'),
  );
  /** How many are connected now, the viewer included. */
  protected readonly connectedCount = computed(
    () => this.participants().filter((p) => p.presence === 'CONNECTED').length,
  );
  protected readonly peopleTitle = computed(() => {
    const total = this.participants().length;
    const here = `${this.connectedCount()} of ${total} connected`;
    const people = this.isGm() ? `People: ${here}, and the invite link` : `People: ${here}`;
    const names = this.signals()
      .hands.map((id) => this.participants().find((p) => p.id === id)?.displayName)
      .filter((name) => name !== undefined);
    const offered = this.offeredToMe() ? `${people}. This campaign is offered to you` : people;
    return names.length ? `${offered}. Hands up: ${names.join(', then ')}` : offered;
  });
  readonly connection = input.required<ConnectionState>();
  /** GM: whether the game is saved. */
  readonly saving = input<Saving>({ unsavedSince: null, savedAgainAt: null });
  /** The board tool in hand, shown after the invite; null hides it. */
  readonly tool = input<ToolDisplay | null>(null);
  /** The color the tool puts on the board, or null when it puts none. */
  readonly toolColor = input<string | null>(null);
  /** Where tokens snap while Move is in hand, shown as a grid after its icon; null when they go anywhere. */
  readonly toolSnap = input<TokenSnap | null>(null);
  /** Whether the shown map's grid is squares or hexes, for the snap shown beside the tool. */
  readonly gridShape = input<GridShape>('SQUARES');
  protected readonly hexes = computed(() => isHexes(this.gridShape()));
  protected readonly toolText = computed(() => {
    const tool = this.tool();
    const color = this.toolColor();
    const snap = this.toolSnap();
    if (!tool) {
      return '';
    }
    const words = this.hexes() ? HEX_SNAP_TEXT : SNAP_TEXT;
    return `Tool: ${tool.label}${snap ? `, ${words[snap]}` : ''}${color ? `, color ${color}` : ''}`;
  });
  /** GM only: the board is shown as the players see it. */
  readonly viewAsPlayers = input(false);
  readonly viewAsPlayersChange = output<boolean>();
  /** GM: the campaign's new name, trimmed and different from the current one. */
  readonly renamed = output<string>();
  /** Whether the viewer's account has an admin's approval; always where nobody signs in. */
  readonly approved = input(true);
  /**
   * Whether the viewer owns the campaign and waits for approval: they invite nobody, make no GMs and do not offer it
   * until then.
   */
  protected readonly awaitingApproval = computed(
    () => !this.approved() && this.participants().some((p) => p.id === this.selfId() && p.owner),
  );
  /** GM: asks for a new join code, after confirming it. */
  readonly newJoinCode = output<void>();
  /** Whether the GM pressed New code and has yet to confirm it, as a new code shuts out the old invite links. */
  protected readonly confirmingNewCode = signal(false);
  /** Whether a GM entered as a player (see AccessControl.md), who can go back to being GM. */
  readonly asPlayer = input(false);
  readonly backToGm = output<void>();
  /** Whether the viewer is a guest, whom only this browser knows: they may make it forget them. */
  readonly guest = input(false);
  readonly goHome = output<void>();
  readonly forgetMe = output<void>();
  readonly openAdmin = output<void>();
  /** Whether the viewer is an admin of the server. */
  readonly serverAdmin = input(false);
  readonly openGenerator = output<void>();
  readonly openSettings = output<void>();
  /** GM: the Campaign page, with what the campaign shares with everybody in it. */
  readonly openCampaign = output<void>();

  protected readonly inviteLink = inviteLink;
  /** Whether the People box is open; Escape or a click elsewhere closes it, unless a dialog is open over it. */
  protected readonly peopleOpen = signal(false);
  /** Whether the People box is open, for the getting-started card's Open People button. */
  readonly peopleShown = this.peopleOpen.asReadonly();
  /** Whether the box was opened from elsewhere (the getting-started card): the People button is marked meanwhile. */
  protected readonly pointed = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Only an open box or menu listens to the page.
    effect((onCleanup) => {
      if (!this.peopleOpen() && !this.menuOpen() && !this.cardOpen()) {
        return;
      }
      const onKeydown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          this.closePeopleOnEscape();
        }
      };
      const onClick = (event: MouseEvent) => this.closePeopleOutside(event);
      document.addEventListener('keydown', onKeydown);
      document.addEventListener('click', onClick);
      onCleanup(() => {
        document.removeEventListener('keydown', onKeydown);
        document.removeEventListener('click', onClick);
      });
    });
  }

  /**
   * Opens the People box from elsewhere (the getting-started card), marking the People button so it shows where the
   * box lives, or closes it when it is open.
   */
  togglePeopleFromCard(): void {
    this.menuOpen.set(false);
    this.cardOpen.set(false);
    this.pointed.set(!this.peopleOpen());
    this.peopleOpen.set(!this.peopleOpen());
  }

  /** A dialog over the box (New code, or one the people list opened) takes Escape and clicks first. */
  private dialogOpen(): boolean {
    return this.confirmingNewCode() || anyModalOpen();
  }

  private closePeopleOnEscape(): void {
    if (this.cardOpen()) {
      this.closeCard();
    } else if (this.menuOpen()) {
      this.closeMenu();
    } else if (!this.dialogOpen()) {
      this.peopleOpen.set(false);
    }
  }

  /** A click outside the open box or menu closes it. */
  private closePeopleOutside(event: MouseEvent): void {
    const target = event.target as Node;
    const people = this.host.nativeElement.querySelector('.people');
    if (this.peopleOpen() && !this.dialogOpen() && !people?.contains(target)) {
      this.peopleOpen.set(false);
    }
    const me = this.host.nativeElement.querySelector('.me');
    if (this.menuOpen() && !me?.contains(target)) {
      this.menuOpen.set(false);
    }
    const card = this.host.nativeElement.querySelector('.card');
    if (this.cardOpen() && !card?.contains(target)) {
      this.cardOpen.set(false);
    }
  }

  /** Whether the safety card's menu is open. */
  protected readonly cardOpen = signal(false);
  private readonly cardButton = viewChild<ElementRef<HTMLButtonElement>>('cardButton');
  private readonly cardItems = viewChildren<ElementRef<HTMLElement>>('cardItem');

  protected toggleCard(): void {
    if (this.cardOpen()) {
      this.cardOpen.set(false);
    } else {
      this.openCard();
    }
  }

  /** Opens the safety card's menu with its first choice in focus. */
  protected openCard(): void {
    this.peopleOpen.set(false);
    this.menuOpen.set(false);
    this.cardOpen.set(true);
    // The items only exist after the next render.
    setTimeout(() => this.cardItems()[0]?.nativeElement.focus());
  }

  private closeCard(): void {
    this.cardOpen.set(false);
    this.cardButton()?.nativeElement.focus();
  }

  /**
   * Plays the card. Nothing here marks that it was this screen: the card shows when the server sends it to everybody,
   * as it does on theirs.
   */
  protected playCard(kind: SafetyCardKind): void {
    this.closeCard();
    this.actions.playSafetyCard(kind);
  }

  /** Up and Down go round the choices, Home and End to the first and the last; Tab leaves the menu, closing it. */
  protected cardKey(event: KeyboardEvent): void {
    const to = menuItemFor(
      event.key,
      this.cardItems().map((i) => i.nativeElement),
    );
    if (to) {
      event.preventDefault();
      to.focus();
    } else if (event.key === 'Tab') {
      this.cardOpen.set(false);
    }
  }
  /** Whether the menu under the viewer's name is open: All campaigns (admins), Settings, About, Feedback and Back to home. */
  protected readonly menuOpen = signal(false);
  /** A GM who is an admin of the server too: the All campaigns page is for admins. */
  protected readonly seesAllCampaigns = computed(() => this.isGm() && this.serverAdmin());
  protected readonly feedbackTitle = FEEDBACK_TITLE;
  protected readonly meTitle = computed(
    () =>
      `${this.displayName()}, ${this.isGm() ? 'Game Master' : 'Player'}: ` +
      (this.seesAllCampaigns()
        ? 'Away, All campaigns, Settings, About, Feedback and Back to home'
        : 'Away, Settings, About, Feedback and Back to home'),
  );
  private readonly meButton = viewChild<ElementRef<HTMLButtonElement>>('meButton');
  private readonly menuItems = viewChildren<ElementRef<HTMLElement>>('menuItem');

  protected toggleMenu(): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
    } else {
      this.openMenu();
    }
  }

  /** Says the viewer is away, or back; a GM back while the moves are paused leaves them so. */
  protected toggleAway(): void {
    if (this.awayAndPaused()) {
      this.actions.comeBack(false);
    } else {
      this.actions.setAway(!this.away());
    }
  }

  /** Opens the menu with its first item in focus, so the arrow keys go on from there. */
  protected openMenu(): void {
    this.peopleOpen.set(false);
    this.cardOpen.set(false);
    this.menuOpen.set(true);
    // The items only exist after the next render.
    setTimeout(() => this.menuItems()[0]?.nativeElement.focus());
  }

  /** Closes the menu and gives the focus back to the button that opened it. */
  private closeMenu(): void {
    this.menuOpen.set(false);
    this.meButton()?.nativeElement.focus();
  }

  /** Whether the About dialog is open, from the menu. */
  protected readonly aboutOpen = signal(false);

  /** Closes About and gives the focus back to the button whose menu opened it. */
  protected closeAbout(): void {
    this.aboutOpen.set(false);
    this.meButton()?.nativeElement.focus();
  }

  protected choose(chosen: { emit(): void }): void {
    this.menuOpen.set(false);
    chosen.emit();
  }

  /** Up and Down go round the items, Home and End to the first and the last; Tab leaves the menu, closing it. */
  protected menuKey(event: KeyboardEvent): void {
    const to = menuItemFor(
      event.key,
      this.menuItems().map((i) => i.nativeElement),
    );
    if (to) {
      event.preventDefault();
      to.focus();
    } else if (event.key === 'Tab') {
      this.menuOpen.set(false);
    }
  }

  /** Whether the GM is editing the campaign's name. */
  protected readonly renaming = signal(false);
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('rename');

  protected startRename(): void {
    if (!this.isGm()) {
      return;
    }
    this.renaming.set(true);
    // The input only exists after the next render.
    setTimeout(() => {
      const input = this.renameInput()?.nativeElement;
      input?.focus();
      input?.select();
    });
  }

  protected commitRename(value: string): void {
    if (!this.renaming()) {
      return; // Enter already committed; the blur that follows removing the input is ignored
    }
    this.renaming.set(false);
    const name = value.trim();
    if (name && name !== this.sessionName()) {
      this.renamed.emit(name);
    }
  }
}
