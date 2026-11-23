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
} from '@angular/core';
import { ConnectionState } from '../core/board-socket.service';
import { Participant, TokenSnap } from '../core/models';
import { CopyButton } from '../ui/copy-button';
import { Icon } from '../ui/icon';
import { ToolDisplay } from './board-toolbar';
import { solidColor } from './color-box';
import { ConfirmDialog } from './confirm-dialog';
import { inviteLink } from './invite-link';
import { PeoplePanel } from './panels/people-panel';
import { anyModalOpen } from '../ui/modal';

/** How the top bar's tooltip words where tokens snap while Move is in hand. */
const SNAP_TEXT: Record<TokenSnap, string> = {
  FREE: 'tokens go anywhere',
  HALF: 'tokens snap to half squares',
  GRID: 'tokens snap to the middle of squares',
};

/**
 * Top bar: campaign (the GM renames it with a double-click), who you are, People (how many are connected; a box with
 * who is in the game, and for the GM the invite link and join code above them), the tool in hand with its color (with Move, a grid while tokens snap), the player view switch (GM), connection status (a dot while connected,
 * spelled out while not), leave, and the GM's pages, settings and help, each with an icon and a word.
 */
@Component({
  selector: 'app-board-header',
  imports: [Icon, ConfirmDialog, CopyButton, PeoplePanel],
  template: `
    @if (renaming()) {
      <input
        #rename
        class="rename"
        type="text"
        maxlength="100"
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
    <span class="who">
      {{ displayName() }}
      <span
        class="role"
        [class.gm]="isGm()"
        role="img"
        [attr.aria-label]="isGm() ? 'Game Master' : 'Player'"
        [title]="isGm() ? 'Game Master' : 'Player'"
      >
        <app-icon [name]="isGm() ? 'game-master' : 'player'" [size]="16" />
      </span>
    </span>
    <span class="people">
      <button
        type="button"
        class="small labelled"
        aria-label="People"
        aria-haspopup="dialog"
        [attr.aria-expanded]="peopleOpen()"
        [title]="peopleTitle()"
        (click)="peopleOpen.set(!peopleOpen())"
      >
        <app-icon name="people" [size]="14" />
        <span class="word">People</span>
        <span class="count">{{ connectedCount() }}/{{ participants().length }}</span>
      </button>
      @if (peopleOpen()) {
        <div class="people-box floating" role="dialog" aria-label="People">
          @if (isGm() && joinCode(); as code) {
            <section class="invite" aria-label="Invite players">
              <h3>Invite</h3>
              <p>Send the players the link. They can also type the join code on the front page.</p>
              <p class="code-row">
                Join code <code>{{ code }}</code>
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
                  title="A new join code: the old one, and invite links with it, stop working"
                  (click)="confirmingNewCode.set(true)"
                >
                  New code
                </button>
              </div>
            </section>
            <h3>In the game</h3>
          }
          <app-people-panel
            [participants]="participants()"
            [selfId]="selfId()"
            [isGm]="isGm() && !viewAsPlayers()"
          />
        </div>
      }
    </span>
    @if (isGm() && joinCode()) {
      <app-confirm-dialog
        [open]="confirmingNewCode()"
        heading="Make a new join code?"
        message="The current join code, and every invite link with it, stops working. Players already in the game stay in it; send the new link to anyone who still has to join."
        confirmLabel="Make a new code"
        (confirmed)="confirmingNewCode.set(false); newJoinCode.emit()"
        (cancelled)="confirmingNewCode.set(false)"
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
          <app-icon class="tool-snap" name="grid" [size]="16" />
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
    @if (connection() === 'connected') {
      <span class="conn ok" role="status" aria-label="Connected" title="Connected"></span>
    } @else {
      <span class="conn lost" role="status">Reconnecting...</span>
    }
    @if (isGm()) {
      <button
        type="button"
        class="small labelled"
        aria-label="Random tables"
        title="Random tables: your table projects and other game masters' public ones"
        (click)="openGenerator.emit()"
      >
        <app-icon name="random-tables" [size]="16" />
        <span class="word">Tables</span>
      </button>
      <button
        type="button"
        class="small labelled"
        aria-label="Campaign"
        title="Campaign: its name and rules, shared with everybody in it (stats, skills, hit points, gear...)"
        (click)="openCampaign.emit()"
      >
        <app-icon name="rules" [size]="16" />
        <span class="word">Campaign</span>
      </button>
      <button
        type="button"
        class="small labelled"
        aria-label="Game sessions"
        title="Game sessions: your campaigns and their pictures"
        (click)="openAdmin.emit()"
      >
        <app-icon name="admin" [size]="16" />
        <span class="word">Game sessions</span>
      </button>
    }
    <button
      type="button"
      class="small labelled"
      aria-label="Settings"
      title="Settings: your own preferences in this browser (shortcuts, palettes, ...)"
      (click)="openSettings.emit()"
    >
      <app-icon name="settings" [size]="16" />
      <span class="word">Settings</span>
    </button>
    <a
      class="small labelled help"
      href="#/help"
      target="_blank"
      rel="noopener"
      aria-label="Help"
      title="Help: how everything works (opens in a new tab, so the game stays open here)"
    >
      <app-icon name="help" [size]="16" />
      <span class="word">Help</span>
    </a>
    <!-- Leaving ends the session in this tab: at the end, apart from the pages. -->
    <span class="leave-separator" aria-hidden="true"></span>
    <button type="button" class="small" (click)="leave.emit()">Leave</button>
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
    .who,
    .conn {
      color: var(--muted);
      font-size: var(--text-sm);
    }
    .who {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs);
    }
    .role {
      display: inline-flex;
    }
    .role.gm {
      color: var(--gold);
    }
    /* Connected is the normal state, so it is only a small dot; losing the connection is spelled out. */
    .conn.ok {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--success);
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
    .leave-separator {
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
    /* On a phone the page buttons keep only their icons (their names stay in the tooltips and for screen readers). */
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
    .invite .buttons {
      display: flex;
      gap: var(--space-xs);
    }
  `,
})
export class BoardHeader {
  /** For see-through colors in color boxes. */
  protected readonly solidColor = solidColor;

  readonly sessionName = input.required<string>();
  readonly displayName = input.required<string>();
  readonly isGm = input.required<boolean>();
  readonly joinCode = input<string | null>(null);
  /** Everybody in the game, for the People button and its box. */
  readonly participants = input<readonly Participant[]>([]);
  /** The viewer's own participant, whose rejoin link the box offers. */
  readonly selfId = input<string | null>(null);
  /** How many are connected now, the viewer included. */
  protected readonly connectedCount = computed(
    () => this.participants().filter((p) => p.presence === 'CONNECTED').length,
  );
  protected readonly peopleTitle = computed(() => {
    const total = this.participants().length;
    const here = `${this.connectedCount()} of ${total} connected`;
    return this.isGm() ? `People: ${here}, and the invite link` : `People: ${here}`;
  });
  readonly connection = input.required<ConnectionState>();
  /** The board tool in hand, shown after the invite; null hides it. */
  readonly tool = input<ToolDisplay | null>(null);
  /** The color the tool puts on the board, or null when it puts none. */
  readonly toolColor = input<string | null>(null);
  /** Where tokens snap while Move is in hand, shown as a grid after its icon; null when they go anywhere. */
  readonly toolSnap = input<TokenSnap | null>(null);
  protected readonly toolText = computed(() => {
    const tool = this.tool();
    const color = this.toolColor();
    const snap = this.toolSnap();
    if (!tool) {
      return '';
    }
    return `Tool: ${tool.label}${snap ? `, ${SNAP_TEXT[snap]}` : ''}${color ? `, color ${color}` : ''}`;
  });
  /** GM only: the board is shown as the players see it. */
  readonly viewAsPlayers = input(false);
  readonly viewAsPlayersChange = output<boolean>();
  /** GM: the campaign's new name, trimmed and different from the current one. */
  readonly renamed = output<string>();
  /** GM: asks for a new join code, after confirming it. */
  readonly newJoinCode = output<void>();
  /** Whether the GM pressed New code and has yet to confirm it, as a new code shuts out the old invite links. */
  protected readonly confirmingNewCode = signal(false);
  /** Whether a GM entered as a player (see AccessControl.md), who can go back to being GM. */
  readonly asPlayer = input(false);
  readonly backToGm = output<void>();
  readonly leave = output<void>();
  readonly openAdmin = output<void>();
  readonly openGenerator = output<void>();
  readonly openSettings = output<void>();
  /** GM: the Campaign page, with what the campaign shares with everybody in it. */
  readonly openCampaign = output<void>();

  protected readonly inviteLink = inviteLink;
  /** Whether the People box is open; Escape or a click elsewhere closes it, unless a dialog is open over it. */
  protected readonly peopleOpen = signal(false);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Only the open box listens to the page.
    effect((onCleanup) => {
      if (!this.peopleOpen()) {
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

  /** A dialog over the box (New code, or one the people list opened) takes Escape and clicks first. */
  private dialogOpen(): boolean {
    return this.confirmingNewCode() || anyModalOpen();
  }

  private closePeopleOnEscape(): void {
    if (!this.dialogOpen()) {
      this.peopleOpen.set(false);
    }
  }

  private closePeopleOutside(event: MouseEvent): void {
    const people = this.host.nativeElement.querySelector('.people');
    if (this.peopleOpen() && !this.dialogOpen() && !people?.contains(event.target as Node)) {
      this.peopleOpen.set(false);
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
