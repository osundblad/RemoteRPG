import {
  Component,
  computed,
  effect,
  HostListener,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {Router} from '@angular/router';
import {BoardCanvas, NoteHover, NoteMove, StrokeDraft, TokenMove} from '../board/board-canvas';
import {Bounds} from '../board/board-growth';
import {BoardHeader} from '../board/board-header';
import {BoardToolbar} from '../board/board-toolbar';
import {ConfirmDialog} from '../board/confirm-dialog';
import {ErrorBanner} from '../board/error-banner';
import {MapTabs} from '../board/map-tabs';
import {NoteEdit, NoteWindow} from '../board/note-window';
import {Tool} from '../board/pixi-board';
import {SettingsDialog} from '../board/settings-dialog';
import {SidePanel} from '../board/panels/side-panel';
import {BoardStore} from '../core/board.store';
import {ImageInfo, ImportableToken, MapInfo, NewToken, Note, Participant, Token} from '../core/models';
import {ActionId, SettingsService} from '../core/settings.service';

/** Columns a copied or multi-added token is nudged by, so several do not land exactly on top of each other. */
const SPREAD = 80;

/** A saturated, mid-lightness random color so each player starts drawing in their own hue (never a dull near-black). */
function randomDrawColor(): string {
  const hue = Math.floor(Math.random() * 360);
  const saturation = 0.7;
  const lightness = 0.5;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60 ? [chroma, x, 0]
    : hue < 120 ? [x, chroma, 0]
    : hue < 180 ? [0, chroma, x]
    : hue < 240 ? [0, x, chroma]
    : hue < 300 ? [x, 0, chroma]
    : [chroma, 0, x];
  const toHex = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** The game screen. Wires the board components to the store; contains no markup of its own beyond the layout. */
@Component({
  selector: 'app-board-page',
  imports: [
    BoardHeader,
    ErrorBanner,
    MapTabs,
    BoardToolbar,
    BoardCanvas,
    SidePanel,
    ConfirmDialog,
    SettingsDialog,
    NoteWindow,
  ],
  template: `
    <app-board-header
      [sessionName]="store.board()?.sessionName ?? store.me()?.sessionName ?? ''"
      [displayName]="store.me()?.displayName ?? ''"
      [isGm]="store.isGm()"
      [joinCode]="store.board()?.joinCode ?? null"
      [connection]="store.connection()"
      (leave)="leave()"
      (openAdmin)="router.navigate(['/admin'])"
      (openSettings)="settingsOpen.set(true)"
    />

    @if (store.lastError(); as message) {
      <app-error-banner [message]="message" (dismissed)="store.dismissError()"/>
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
        (resetExploration)="store.resetExploration()"
        [(tool)]="tool"
        [(penColor)]="penColor"
        [(penWidth)]="penWidth"
        [maxPenWidth]="settings.maxPenWidth()"
        [presetColors]="settings.paletteColors()"
        [(wallColor)]="wallColor"
        [wallPresetColors]="settings.wallPaletteColors()"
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
        [wallColor]="wallColor()"
        [selectedTokenId]="selectedId()"
        (tokenSelected)="selectedId.set($event)"
        (tokenMoved)="moveToken($event)"
        (strokeDrawn)="addStroke($event)"
        (strokeErased)="store.eraseStroke($event)"
        (wallDrawn)="store.addWall($event.kind, $event.x1, $event.y1, $event.x2, $event.y2, wallColor())"
        (doorToggled)="store.toggleDoor($event)"
        (secretRevealed)="store.revealSecretDoor($event)"
        (wallErased)="store.removeWall($event)"
        (notePlaced)="placeNote($event)"
        (noteMoved)="moveNote($event)"
        (noteOpened)="openNote($event)"
        (noteHovered)="hoverNote($event)"
      />

      <app-side-panel
        [board]="store.board()"
        [map]="store.activeMap()"
        [me]="store.me()"
        [rejoinLink]="rejoinLink"
        [selectedToken]="selectedToken()"
        [importable]="importableTokens()"
        [loadBackgrounds]="loadBackgrounds"
        [loadTokenImages]="loadTokenImages"
        [imageUrl]="imageUrl"
        [contentBounds]="contentBounds"
        (settingsChange)="store.updateSettings($event)"
        (fogSettingsChange)="store.updateFogSettings($event.fogEnabled, $event.autoRecalculateFog)"
        (visionChange)="store.setVision($event.tokenId, $event.visionRadius)"
        (mapChosen)="uploadMap($event)"
        (backgroundChosen)="chooseBackground($event)"
        (backgroundCleared)="clearBackground()"
        (gridChange)="store.setGridVisible($event)"
        (gridColorChange)="store.setGridColor($event)"
        (gridOpacityChange)="store.setGridOpacity($event)"
        (imageScaleChange)="store.setImageScale($event)"
        (imageOffsetChange)="store.setImageOffset($event.x, $event.y)"
        (mapGrow)="store.growMap($event)"
        (tokenAdded)="addToken($event)"
        (tokensImported)="importTokens($event)"
        (ownerChange)="store.assignOwner($event.tokenId, $event.ownerParticipantId)"
        (tokenColorChange)="setTokenColor($event.tokenId, $event.color)"
        (tokenEdited)="editToken($event.tokenId, $event.label, $event.description)"
        (tokenPictureChosen)="setTokenPicture($event.tokenId, $event.file)"
        (tokenPictureImageChosen)="setTokenImage($event.tokenId, $event.imageId)"
        (tokenPictureCleared)="clearTokenPicture($event)"
        (tokenRemoved)="removeToken($event)"
        (removeParticipant)="participantToRemove.set($event)"
      />
    </div>

    @for (note of openNotes(); track note.id) {
      <app-note-window
        [note]="note"
        [isGm]="store.isGm()"
        [startX]="windowStart(note.id).x"
        [startY]="windowStart(note.id).y"
        [focusTitle]="note.id === placedNoteId()"
        (changed)="saveNote(note.id, $event)"
        (deleteRequested)="deleteNote(note.id)"
        (closed)="closeNote(note.id)"
      />
    }

    @if (noteTooltip(); as tip) {
      <div class="note-tooltip" [style.left.px]="tip.x + 14" [style.top.px]="tip.y + 14">
        {{ tip.title }}
      </div>
    }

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

    <app-confirm-dialog
      [open]="participantToRemove() !== null"
      heading="Remove player?"
      [message]="
        (participantToRemove()?.displayName ?? '') +
        ' will be removed from the game. Their tokens become GM tokens. This cannot be undone.'
      "
      confirmLabel="Remove player"
      (confirmed)="removeParticipant()"
      (cancelled)="participantToRemove.set(null)"
    />

    <app-confirm-dialog
      [open]="tokenToRemove() !== null"
      heading="Remove token?"
      [message]="
        (tokenToRemove()?.label ?? '') + ' will be removed from the board. This cannot be undone.'
      "
      confirmLabel="Remove from board"
      (confirmed)="confirmRemoveToken()"
      (cancelled)="tokenToRemove.set(null)"
    />

    <app-settings-dialog
      [open]="settingsOpen()"
      [isGm]="store.isGm()"
      [shortcuts]="settings.shortcuts()"
      [paletteColors]="settings.paletteColors()"
      [wallPaletteColors]="settings.wallPaletteColors()"
      [maxPenWidth]="settings.maxPenWidth()"
      [doorThickness]="store.board()?.settings?.doorThickness ?? 16"
      (shortcutChange)="settings.setShortcut($event.action, $event.key)"
      (paletteColorChange)="settings.setPaletteColor($event.index, $event.color)"
      (wallPaletteColorChange)="settings.setWallPaletteColor($event.index, $event.color)"
      (paletteReset)="settings.resetPalette()"
      (wallPaletteReset)="settings.resetWallPalette()"
      (maxPenWidthChange)="settings.setMaxPenWidth($event)"
      (doorThicknessChange)="setDoorThickness($event)"
      (close)="settingsOpen.set(false)"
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

    .note-tooltip {
      position: fixed;
      z-index: 60;
      max-width: 260px;
      padding: 0.25rem 0.5rem;
      background: rgba(0, 0, 0, 0.85);
      color: #fff;
      border-radius: 4px;
      font-size: 0.85rem;
      pointer-events: none;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `,
})
export class BoardPage {
  protected readonly store = inject(BoardStore);
  protected readonly settings = inject(SettingsService);
  protected readonly router = inject(Router);
  protected readonly canvas = viewChild.required(BoardCanvas);

  protected readonly tool = signal<Tool>('select');
  protected readonly penColor = signal(randomDrawColor());
  protected readonly penWidth = signal(4);
  /** GM only: the color new walls, doors and secret doors are drawn in. */
  protected readonly wallColor = signal(this.settings.wallPaletteColors()[0]);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly settingsOpen = signal(false);

  /** GM changed the door thickness: keep the rest of the campaign rules and broadcast the new value. */
  protected setDoorThickness(doorThickness: number): void {
    const settings = this.store.board()?.settings;
    if (settings) {
      this.store.updateSettings({ ...settings, doorThickness });
    }
  }

  /** Ids of the notes whose windows are open, oldest first (used for staggering their start position). */
  protected readonly openNoteIds = signal<readonly string[]>([]);
  /** The note placed last, whose window opens with the cursor in the title. */
  protected readonly placedNoteId = signal<string | null>(null);
  /** The note title shown while the pointer rests on a booklet, with the pointer position. */
  protected readonly noteTooltip = signal<{ title: string; x: number; y: number } | null>(null);

  protected readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.activeMap()?.tokens.find((t) => t.id === id) ?? null;
  });

  /** The notes to show windows for: the open ids resolved against the current map, dropping any that are gone. */
  protected readonly openNotes = computed<Note[]>(() => {
    const notes = this.store.activeMap()?.notes ?? [];
    return this.openNoteIds()
      .map((id) => notes.find((n) => n.id === id))
      .filter((n): n is Note => !!n);
  });

  /** The map waiting for the user to confirm its deletion. */
  protected readonly mapToDelete = signal<MapInfo | null>(null);

  /** The player waiting for the GM to confirm their removal. */
  protected readonly participantToRemove = signal<Participant | null>(null);

  /** The token a player is about to remove, waiting for their confirmation. */
  protected readonly tokenToRemove = signal<Token | null>(null);

  constructor() {
    // What is selected (or has an open note window) on one map means nothing on another.
    effect(() => {
      this.store.activeMapId();
      untracked(() => {
        this.selectedId.set(null);
        this.openNoteIds.set([]);
        this.noteTooltip.set(null);
      });
    });

    // A player who is sitting on the pen when the GM switches drawing off goes back to moving tokens.
    effect(() => {
      if (!this.canDraw() && ['pen', 'line', 'grid-line'].includes(this.tool())) {
        this.tool.set('select');
      }
    });

    // A player pressed their "show GM view" shortcut: the GM answers with where they are looking.
    effect(() => {
      const requested = this.store.gmViewRequested();
      if (requested === 0) {
        return;
      }
      untracked(() => {
        if (!this.store.isGm()) {
          return;
        }
        const view = this.canvas().getView();
        const mapId = this.store.activeMapId();
        if (view && mapId) {
          this.store.publishGmView({mapId, ...view});
        }
      });
    });

    // The GM answered: jump to their map and view, unless it is a map that is hidden from us.
    effect(() => {
      const view = this.store.incomingGmView();
      if (!view) {
        return;
      }
      untracked(() => {
        const maps = this.store.board()?.maps ?? [];
        if (!maps.some((m) => m.id === view.mapId)) {
          return; // the GM is on a map we are not allowed to see
        }
        // Hand the view to the canvas first so it is applied right after the map switch (not raced on a timer),
        // then switch the shown map.
        this.canvas().showView(view.mapId, view.centerX, view.centerY, view.scale);
        this.store.selectMap(view.mapId);
      });
    });
  }

  /** Keyboard shortcuts. Ignored while typing or while a dialog is open; modifiers are left to the browser. */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
      return;
    }
    if (
      this.settingsOpen() ||
      this.confirmClear() !== null ||
      this.mapToDelete() !== null ||
      this.tokenToRemove() !== null
    ) {
      return;
    }
    if (isTyping(event.target)) {
      return;
    }
    // Escape always ends wall and line drawing, regardless of the configured shortcut.
    if (event.key === 'Escape') {
      if (this.canvas().endWallChain()) {
        event.preventDefault();
      }
      return;
    }
    const action = this.settings.actionForKey()(event.key);
    if (action && this.dispatch(action)) {
      event.preventDefault();
    }
  }

  /** Runs a shortcut action, honouring the same permissions as the toolbar. Returns whether it did anything. */
  private dispatch(action: ActionId): boolean {
    switch (action) {
      case 'move':
        this.tool.set('select');
        return true;
      case 'fit':
        this.canvas().resetView();
        return true;
      case 'draw':
        if (this.canDraw()) {
          this.tool.set('pen');
          return true;
        }
        return false;
      case 'walls':
        if (this.store.isGm()) {
          this.tool.set('wall');
          return true;
        }
        return false;
      case 'endWall':
        // Only swallows the key when a wall or line chain was actually in progress.
        return this.canvas().endWallChain();
      case 'gmView':
        if (!this.store.isGm()) {
          this.store.requestGmView();
          return true;
        }
        return false;
      case 'recalculateFog':
        if (this.store.isGm() && this.store.activeMap()?.fogEnabled) {
          this.store.recalculateFog();
          return true;
        }
        return false;
    }
  }

  protected readonly rejoinLink = (participant: Participant): Promise<string> =>
    this.store.rejoinLink(participant);

  protected readonly imageUrl = (imageId: string): string => this.store.imageUrl(imageId);
  protected readonly contentBounds = (): Bounds | null => this.canvas().contentBounds();

  protected readonly loadBackgrounds = (): Promise<readonly ImageInfo[]> =>
    this.store.listBackgroundImages();

  protected readonly loadTokenImages = (): Promise<readonly ImageInfo[]> =>
    this.store.listTokenImages();

  protected moveToken(move: TokenMove): void {
    this.store.moveToken(move.tokenId, move.x, move.y, move.done);
  }

  /** The GM dropped the note tool: create a note and open its editor straight away. */
  protected placeNote(pos: { x: number; y: number }): void {
    const id = crypto.randomUUID();
    this.store.addNote({id, title: '', x: pos.x, y: pos.y});
    this.placedNoteId.set(id);
    this.openNote(id);
    // Go back to the move tool so the new note can be dragged or clicked right away.
    this.tool.set('select');
  }

  protected moveNote(move: NoteMove): void {
    this.store.moveNote(move.noteId, move.x, move.y, move.done);
  }

  /** Opens (or focuses) a note's window: the GM gets the editor, players the reader. */
  protected openNote(id: string): void {
    this.openNoteIds.update((ids) => (ids.includes(id) ? ids : [...ids, id]));
  }

  protected closeNote(id: string): void {
    this.openNoteIds.update((ids) => ids.filter((x) => x !== id));
  }

  protected saveNote(id: string, edit: NoteEdit): void {
    this.store.updateNote({noteId: id, ...edit});
  }

  protected deleteNote(id: string): void {
    this.store.removeNote(id);
    this.closeNote(id);
  }

  /** Where a note window first appears, staggered so several do not stack exactly on top of each other. */
  protected windowStart(id: string): { x: number; y: number } {
    const index = Math.max(0, this.openNoteIds().indexOf(id));
    return {x: 140 + index * 28, y: 120 + index * 28};
  }

  protected hoverNote(hover: NoteHover): void {
    if (!hover.noteId) {
      this.noteTooltip.set(null);
      return;
    }
    const note = this.store.activeMap()?.notes.find((n) => n.id === hover.noteId);
    this.noteTooltip.set({title: note?.title || 'Note', x: hover.x, y: hover.y});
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

  protected removeParticipant(): void {
    const participant = this.participantToRemove();
    if (participant) {
      this.store.removeParticipant(participant.id);
    }
    this.participantToRemove.set(null);
  }

  protected async uploadMap(file: File): Promise<void> {
    try {
      await this.store.setMapImage(file);
    } catch {
      this.store.lastError.set(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 100 MB.',
      );
    }
  }

  protected async chooseBackground(imageId: string): Promise<void> {
    try {
      await this.store.setMapImageFromExisting(imageId);
    } catch {
      this.store.lastError.set('Could not set the background from the chosen image.');
    }
  }

  protected async clearBackground(): Promise<void> {
    try {
      await this.store.clearMapImage();
    } catch {
      this.store.lastError.set('Could not remove the background.');
    }
  }

  protected async addToken(token: NewToken): Promise<void> {
    let imageId: string | null = token.imageId;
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

  /** Reuses an already stored token image as the selected token's picture (no re-upload). */
  protected setTokenImage(tokenId: string, imageId: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label: token.label,
        description: token.description ?? '',
        color: token.color,
        imageId,
      });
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

  /** The GM removes at once; a player confirms first, since they may not be able to get the token back as it was. */
  protected removeToken(tokenId: string): void {
    if (this.store.isGm()) {
      this.store.removeToken(tokenId);
      this.selectedId.set(null);
      return;
    }
    this.tokenToRemove.set(this.allTokens().find((t) => t.id === tokenId) ?? null);
  }

  protected confirmRemoveToken(): void {
    const token = this.tokenToRemove();
    if (token) {
      this.store.removeToken(token.id);
      this.selectedId.set(null);
    }
    this.tokenToRemove.set(null);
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
        result.push({id: token.id, label: token.label, type: token.type, mapName: map.name});
      }
    }
    return result;
  });

  protected async leave(): Promise<void> {
    await this.store.leave();
    await this.router.navigate(['/']);
  }
}

/** True when the focus is on a text field, so a keyboard shortcut would get in the way of typing. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) {
    return false;
  }
  const tag = element.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element.isContentEditable;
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
