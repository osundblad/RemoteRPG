import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { BoardCanvas, StrokeDraft, TokenMove } from '../board/board-canvas';
import { BoardHeader } from '../board/board-header';
import { BoardToolbar } from '../board/board-toolbar';
import { ConfirmDialog } from '../board/confirm-dialog';
import { ErrorBanner } from '../board/error-banner';
import { MapTabs } from '../board/map-tabs';
import { Tool } from '../board/pixi-board';
import { SidePanel } from '../board/panels/side-panel';
import { BoardStore } from '../core/board.store';
import { ImportableToken, MapInfo, NewToken, Participant, Token } from '../core/models';

/** Columns a copied or multi-added token is nudged by, so several do not land exactly on top of each other. */
const SPREAD = 80;

/** The game screen. Wires the board components to the store; contains no markup of its own beyond the layout. */
@Component({
  selector: 'app-board-page',
  imports: [BoardHeader, ErrorBanner, MapTabs, BoardToolbar, BoardCanvas, SidePanel, ConfirmDialog],
  template: `
    <app-board-header
      [sessionName]="store.board()?.sessionName ?? store.me()?.sessionName ?? ''"
      [displayName]="store.me()?.displayName ?? ''"
      [isGm]="store.isGm()"
      [joinCode]="store.board()?.joinCode ?? null"
      [connection]="store.connection()"
      (leave)="leave()"
    />

    @if (store.lastError(); as message) {
      <app-error-banner [message]="message" (dismissed)="store.dismissError()" />
    }

    @if (store.isGm() || (store.board()?.maps?.length ?? 0) > 1) {
      <app-map-tabs
        [maps]="store.board()?.maps ?? []"
        [activeId]="store.activeMap()?.id ?? null"
        [isGm]="store.isGm()"
        (selected)="store.selectMap($event)"
        (revealedChange)="store.setMapRevealed($event.id, $event.revealed)"
        (added)="addMap()"
        (renamed)="store.renameMap($event.id, $event.name)"
        (removeRequested)="mapToDelete.set($event)"
      />
    }

    <div class="body">
      <app-board-toolbar
        [isGm]="store.isGm()"
        [canDraw]="canDraw()"
        [fogEnabled]="store.activeMap()?.fogEnabled ?? false"
        (recalculateFog)="store.recalculateFog()"
        [(tool)]="tool"
        [(penColor)]="penColor"
        [(penWidth)]="penWidth"
        [hasDrawings]="hasDrawings()"
        [hasPlayerDrawings]="hasPlayerDrawings()"
        (clearPlayerDrawings)="confirmClear.set('players')"
        (clearAllDrawings)="confirmClear.set('all')"
        (fitView)="canvas().resetView()"
      />

      <app-board-canvas
        [map]="store.activeMap()"
        [settings]="store.board()?.settings ?? null"
        [me]="store.me()"
        [imageUrl]="imageUrl"
        [tool]="tool()"
        [penColor]="penColor()"
        [penWidth]="penWidth()"
        [selectedTokenId]="selectedId()"
        (tokenSelected)="selectedId.set($event)"
        (tokenMoved)="moveToken($event)"
        (strokeDrawn)="addStroke($event)"
        (strokeErased)="store.eraseStroke($event)"
        (wallDrawn)="store.addWall($event.kind, $event.x1, $event.y1, $event.x2, $event.y2)"
        (doorToggled)="store.toggleDoor($event)"
        (secretRevealed)="store.revealSecretDoor($event)"
        (wallErased)="store.removeWall($event)"
      />

      <app-side-panel
        [board]="store.board()"
        [map]="store.activeMap()"
        [me]="store.me()"
        [rejoinLink]="rejoinLink"
        [selectedToken]="selectedToken()"
        [importable]="importableTokens()"
        (settingsChange)="store.updateSettings($event)"
        (fogSettingsChange)="store.updateFogSettings($event.fogEnabled, $event.autoRecalculateFog)"
        (visionChange)="store.setVision($event.tokenId, $event.visionRadius)"
        (mapChosen)="uploadMap($event)"
        (gridChange)="store.setGridVisible($event)"
        (gridColorChange)="store.setGridColor($event)"
        (gridOpacityChange)="store.setGridOpacity($event)"
        (imageScaleChange)="store.setImageScale($event)"
        (imageOffsetChange)="store.setImageOffset($event.x, $event.y)"
        (mapResize)="store.resizeMap($event.width, $event.height)"
        (tokenAdded)="addToken($event)"
        (tokensImported)="importTokens($event)"
        (ownerChange)="store.assignOwner($event.tokenId, $event.ownerParticipantId)"
        (tokenColorChange)="setTokenColor($event.tokenId, $event.color)"
        (tokenEdited)="editToken($event.tokenId, $event.label, $event.description)"
        (tokenPictureChosen)="setTokenPicture($event.tokenId, $event.file)"
        (tokenPictureCleared)="clearTokenPicture($event)"
        (tokenRemoved)="removeToken($event)"
      />
    </div>

    <app-confirm-dialog
      [open]="confirmClear() !== null"
      [heading]="clearTexts().heading"
      [message]="clearTexts().message"
      [confirmLabel]="clearTexts().confirm"
      (confirmed)="clearDrawings()"
      (cancelled)="confirmClear.set(null)"
    />

    <app-confirm-dialog
      [open]="mapToDelete() !== null"
      heading="Delete map?"
      [message]="
        'Map ' +
        (mapToDelete()?.name ?? '') +
        ' and everything on it will be deleted. This cannot be undone.'
      "
      confirmLabel="Delete map"
      (confirmed)="deleteMap()"
      (cancelled)="mapToDelete.set(null)"
    />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .body {
      display: flex;
      flex: 1;
      min-height: 0;
    }
  `,
})
export class BoardPage {
  protected readonly store = inject(BoardStore);
  private readonly router = inject(Router);
  protected readonly canvas = viewChild.required(BoardCanvas);

  protected readonly tool = signal<Tool>('select');
  protected readonly penColor = signal('#ff3b30');
  protected readonly penWidth = signal(4);
  protected readonly selectedId = signal<string | null>(null);

  protected readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.activeMap()?.tokens.find((t) => t.id === id) ?? null;
  });

  /** The map waiting for the user to confirm its deletion. */
  protected readonly mapToDelete = signal<MapInfo | null>(null);

  constructor() {
    // What is selected on one map means nothing on another.
    effect(() => {
      this.store.activeMapId();
      untracked(() => this.selectedId.set(null));
    });

    // A player who is sitting on the pen when the GM switches drawing off goes back to moving tokens.
    effect(() => {
      if (!this.canDraw() && this.tool() === 'pen') {
        this.tool.set('select');
      }
    });
  }

  protected readonly rejoinLink = (participant: Participant): Promise<string> =>
    this.store.rejoinLink(participant);

  protected readonly imageUrl = (imageId: string): string => this.store.imageUrl(imageId);

  protected moveToken(move: TokenMove): void {
    this.store.moveToken(move.tokenId, move.x, move.y, move.done);
  }

  protected addStroke(draft: StrokeDraft): void {
    this.store.addStroke(draft.color, draft.width, draft.points);
  }

  protected readonly canDraw = computed(
    () => this.store.isGm() || (this.store.board()?.settings.playersDraw ?? false),
  );

  protected readonly hasDrawings = computed(
    () => (this.store.activeMap()?.strokes.length ?? 0) > 0,
  );
  protected readonly hasPlayerDrawings = computed(
    () => this.store.activeMap()?.strokes.some((s) => s.playerDrawn) ?? false,
  );

  /** Which clear action is waiting for the user's confirmation. */
  protected readonly confirmClear = signal<'players' | 'all' | null>(null);

  protected readonly clearTexts = computed(() =>
    this.confirmClear() === 'all'
      ? {
          heading: 'Clear all drawings?',
          message:
            'Every drawing on the board, including the ones made by players, will be removed. This cannot be undone.',
          confirm: 'Clear all',
        }
      : {
          heading: 'Clear player drawings?',
          message: 'Everything the players have drawn will be removed. This cannot be undone.',
          confirm: 'Clear player drawings',
        },
  );

  protected clearDrawings(): void {
    if (this.confirmClear() === 'all') {
      this.store.clearStrokes();
    } else {
      this.store.clearPlayerStrokes();
    }
    this.confirmClear.set(null);
  }

  protected addMap(): void {
    this.store.addMap();
  }

  protected deleteMap(): void {
    const map = this.mapToDelete();
    if (map) {
      this.store.removeMap(map.id);
    }
    this.mapToDelete.set(null);
  }

  protected async uploadMap(file: File): Promise<void> {
    try {
      await this.store.setMapImage(file);
    } catch {
      this.store.lastError.set(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 10 MB.',
      );
    }
  }

  protected async addToken(token: NewToken): Promise<void> {
    let imageId: string | null = null;
    if (token.image) {
      try {
        imageId = await this.store.uploadImage(token.image);
      } catch {
        this.store.lastError.set('Could not upload the token picture.');
        return;
      }
    }
    const center = this.canvas().viewCenter();
    // A GM naming an NPC "Orc [2-5]" adds one token per number in the range.
    const labels = token.type === 'NPC' ? expandRange(token.label) : [token.label];
    labels.forEach((label, i) => {
      this.store.addToken({
        type: token.type,
        label,
        description: null,
        x: center.x + i * SPREAD,
        y: center.y,
        color: token.color,
        // The server assigns players' own tokens to them whatever is sent here.
        ownerParticipantId: token.ownerParticipantId,
        imageId,
      });
    });
  }

  /** Copies the chosen tokens from other maps onto the shown one, keeping their look, owner and description. */
  protected importTokens(ids: string[]): void {
    const sources = this.allTokens().filter((t) => ids.includes(t.id));
    const center = this.canvas().viewCenter();
    sources.forEach((t, i) => {
      this.store.addToken({
        type: t.type,
        label: t.label,
        description: t.description,
        x: center.x + i * SPREAD,
        y: center.y,
        color: t.color,
        ownerParticipantId: t.ownerParticipantId,
        imageId: t.imageId,
      });
    });
  }

  protected editToken(tokenId: string, label: string, description: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label,
        description,
        color: token.color,
        imageId: token.imageId,
      });
    }
  }

  protected setTokenColor(tokenId: string, color: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label: token.label,
        description: token.description ?? '',
        color,
        imageId: token.imageId,
      });
    }
  }

  protected async setTokenPicture(tokenId: string, file: File): Promise<void> {
    const token = this.selectedToken();
    if (!token) {
      return;
    }
    try {
      const imageId = await this.store.uploadImage(file);
      this.store.updateToken({
        tokenId,
        label: token.label,
        description: token.description ?? '',
        color: token.color,
        imageId,
      });
    } catch {
      this.store.lastError.set('Could not upload the token picture.');
    }
  }

  protected clearTokenPicture(tokenId: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label: token.label,
        description: token.description ?? '',
        color: token.color,
        imageId: null,
      });
    }
  }

  protected removeToken(tokenId: string): void {
    this.store.removeToken(tokenId);
    this.selectedId.set(null);
  }

  /** Every token on every map the caller has (the GM has them all). */
  private allTokens(): Token[] {
    return (this.store.board()?.maps ?? []).flatMap((m) => m.tokens);
  }

  /** Tokens on other maps that are not already on the shown one; NPCs matched by name, PCs by owner (or name). */
  protected readonly importableTokens = computed<ImportableToken[]>(() => {
    const active = this.store.activeMap();
    if (!active || !this.store.isGm()) {
      return [];
    }
    const here = new Set(active.tokens.map(tokenKey));
    const seen = new Set<string>();
    const result: ImportableToken[] = [];
    for (const map of this.store.board()?.maps ?? []) {
      if (map.id === active.id) {
        continue;
      }
      for (const token of map.tokens) {
        const key = tokenKey(token);
        if (here.has(key) || seen.has(key)) {
          continue;
        }
        seen.add(key);
        result.push({ id: token.id, label: token.label, type: token.type, mapName: map.name });
      }
    }
    return result;
  });

  protected async leave(): Promise<void> {
    await this.store.leave();
    await this.router.navigate(['/']);
  }
}

/** The key used to decide if a token is "already" on a map: NPCs by name, PCs by owner (or name if unowned). */
export function tokenKey(token: Token): string {
  if (token.type === 'PC' && token.ownerParticipantId) {
    return `PC:owner:${token.ownerParticipantId}`;
  }
  return `${token.type}:name:${token.label.trim().toLowerCase()}`;
}

/**
 * Expands a name like "Orc [2-5]" into ["Orc 2", "Orc 3", "Orc 4", "Orc 5"]. Returns the original label (trimmed)
 * when there is no valid ascending range. The count is capped so a huge range cannot flood the board.
 */
export function expandRange(label: string): string[] {
  const match = label.match(/^(.*?)\[(\d+)-(\d+)\](.*)$/);
  if (!match) {
    return [label.trim()];
  }
  const [, before, fromText, toText, after] = match;
  const from = Number(fromText);
  const to = Number(toText);
  if (to < from || to - from > 50) {
    return [label.trim()];
  }
  const names: string[] = [];
  for (let n = from; n <= to; n++) {
    names.push(`${before}${n}${after}`.trim());
  }
  return names;
}
