import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { ConnectionState } from '../core/board-socket.service';
import { Icon } from '../ui/icon';
import { ToolDisplay } from './board-toolbar';
import { solidColor } from './color-box';
import { ConfirmDialog } from './confirm-dialog';

/**
 * Top bar: campaign (the GM renames it with a double-click), who you are, the invite code (GM), the tool in hand with its color, the player view switch (GM),
 * connection status (a dot while connected, spelled out while not), leave, the GM's pages, settings and help.
 */
@Component({
  selector: 'app-board-header',
  imports: [Icon, ConfirmDialog],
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
        class="campaign"
        [class.renamable]="isGm()"
        [title]="isGm() ? 'Double-click to rename' : ''"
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
    @if (isGm() && joinCode(); as code) {
      <span class="invite">
        Join code <code>{{ code }}</code>
        <button type="button" class="small" (click)="copyInvite(code)">
          {{ copied() ? 'Copied' : 'Copy invite link' }}
        </button>
        <button
          type="button"
          class="small"
          title="A new join code: the old one, and invite links with it, stop working"
          (click)="confirmingNewCode.set(true)"
        >
          New code
        </button>
      </span>
      <app-confirm-dialog
        [open]="confirmingNewCode()"
        heading="Make a new join code?"
        message="The current join code, and every invite link with it, stops working. Players already in the game stay in it; send the new link to anyone who still has to join."
        confirmLabel="Make a new code"
        (confirmed)="confirmingNewCode.set(false); newJoinCode.emit()"
        (cancelled)="confirmingNewCode.set(false)"
      />
      <span class="separator" aria-hidden="true"></span>
    }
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
    <button type="button" class="small" (click)="leave.emit()">Leave</button>
    @if (isGm()) {
      <button
        type="button"
        class="icon"
        aria-label="Random tables"
        title="Random tables: your table projects and other game masters' public ones"
        (click)="openGenerator.emit()"
      >
        <app-icon name="dice" />
      </button>
      <button
        type="button"
        class="icon"
        aria-label="Game sessions"
        title="Game sessions: your campaigns, their downloads and images"
        (click)="openAdmin.emit()"
      >
        <app-icon name="admin" />
      </button>
    }
    <button
      type="button"
      class="icon"
      aria-label="Settings"
      title="Settings"
      (click)="openSettings.emit()"
    >
      <app-icon name="settings" />
    </button>
    <a
      class="icon help"
      href="#/help"
      target="_blank"
      rel="noopener"
      aria-label="Help"
      title="Help: how everything works (opens in a new tab, so the game stays open here)"
    >
      <app-icon name="help" />
    </a>
  `,
  styles: `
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
      background: var(--gold);
      padding: var(--space-2xs) var(--space-sm);
      border-radius: var(--radius);
      font-weight: 600;
    }
    .invite code {
      background: #000;
      padding: var(--space-2xs) var(--space-sm);
      border-radius: var(--radius);
      letter-spacing: 0.1em;
    }
    .separator {
      align-self: stretch;
      width: 1px;
      margin: 0.15rem 0;
      background: #ffffff26;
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
      border: 1px solid #ffffff59;
    }
    .view-toggle.active {
      background: #c08a1e;
      color: #000;
    }
    /* Help is a link, as it opens in a new tab, drawn like the icon buttons beside it. */
    a.icon {
      background: var(--field);
      border: 1px solid var(--border);
      border-radius: var(--radius);
    }
    a.icon:hover {
      border-color: var(--accent);
    }
    .icon {
      display: inline-flex;
      color: inherit;
      align-items: center;
      justify-content: center;
      padding: var(--space-xs);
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
  readonly connection = input.required<ConnectionState>();
  /** The board tool in hand, shown after the invite; null hides it. */
  readonly tool = input<ToolDisplay | null>(null);
  /** The color the tool puts on the board, or null when it puts none. */
  readonly toolColor = input<string | null>(null);
  protected readonly toolText = computed(() => {
    const tool = this.tool();
    const color = this.toolColor();
    return tool ? `Tool: ${tool.label}${color ? `, color ${color}` : ''}` : '';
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

  protected readonly copied = signal(false);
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

  protected async copyInvite(code: string): Promise<void> {
    const link = `${location.origin}/#/join/${code}`;
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch {
      prompt('Copy this invite link:', link);
    }
  }
}
