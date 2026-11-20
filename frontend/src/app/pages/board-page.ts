import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  effect,
  HostListener,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import {
  BoardCanvas,
  NoteHover,
  NoteMove,
  StrokeDraft,
  TokenHover,
  ObjectMove,
  TokenMove,
} from '../board/board-canvas';
import { Bounds } from '../board/board-growth';
import { BoardHeader } from '../board/board-header';
import { BoardToolbar, heldEraserFor, ToolSection, toolDisplay } from '../board/board-toolbar';
import { canSeeSheet } from '../board/panels/character-sheet-panel';
import { arrowStep } from '../board/grid-step';
import { ConfirmDialog } from '../board/confirm-dialog';
import { ErrorBanner } from '../board/error-banner';
import { MapTabs } from '../board/map-tabs';
import { BoardNotes } from '../board/board-notes';
import { freeSpots } from '../board/free-spots';
import { JoinNotices, PcGiven } from '../board/join-notices';
import { UndoHistory, UndoStep } from '../board/undo-history';
import {
  dismissGettingStarted,
  GettingStarted,
  gettingStartedDismissed,
  mapIsEmpty,
} from '../board/getting-started';
import { nextRotationStep } from '../board/geometry';
import { normalizeDegrees, Tool } from '../board/pixi-board';
import { NewObject, ObjectPictureFile } from '../board/panels/object-panel';
import { SidePanel } from '../board/panels/side-panel';
import { StateChange, StateMenu } from '../board/state-menu';
import { ObjectMenu, ObjectMenuChoice, restacked } from '../board/object-menu';
import { StatesTip } from '../board/states-tip';
import { HitPointFigure } from '../board/hit-point-figure';
import { controllerName, shownStates } from '../board/token-states';
import { BoardStore } from '../core/board.store';
import {
  ImageInfo,
  ImportableToken,
  MapInfo,
  MapObject,
  MapState,
  NewToken,
  Participant,
  Ping,
  Token,
  TokenState,
  WallKind,
  WallSegment,
} from '../core/models';
import { ActionId, SettingsService } from '../core/settings.service';
import { pingColor } from '../board/ping-color';
import { anyModalOpen } from '../ui/modal';
import { PanelResizer } from '../ui/panel-resizer';
import { isTyping } from '../board/typing';
/** How long a map's tab blinks after a ping on it while another map was shown. */
const PINGED_TAB_MS = 6000;
/** How far apart new tokens are put, in board pixels, so they do not land on top of each other (see freeSpots). */
const SPREAD = 80;
/** Tools only the GM's own view offers. */
const GM_TOOLS: readonly Tool[] = [
  'wall',
  'circle-wall',
  'door',
  'secret',
  'window',
  'wall-eraser',
  'note',
];
/** The character of a punctuation key without Shift, by its position (US layout), for shortcuts pressed with Shift. */
const UNSHIFTED_PUNCTUATION: Readonly<Record<string, string>> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
};

const PANEL_WIDTHS_KEY = 'rrpg.panelWidths';
/**
 * The widths, in pixels, the tools panel (left, wider while it shows a sheet) and the side panel (right) start at and
 * may be dragged between.
 */
const PANEL_WIDTHS = {
  toolbar: { default: 150, min: 120, max: 360 },
  sheet: { default: 300, min: 220, max: 640 },
  sidePanel: { default: 260, min: 200, max: 640 },
} as const;

function storedWidth(panel: keyof typeof PANEL_WIDTHS): number {
  const { default: fallback, min, max } = PANEL_WIDTHS[panel];
  try {
    const width = (
      JSON.parse(localStorage.getItem(PANEL_WIDTHS_KEY) ?? '{}') as Record<string, unknown>
    )[panel];
    return typeof width === 'number' && Number.isFinite(width)
      ? Math.min(max, Math.max(min, width))
      : fallback;
  } catch {
    return fallback;
  }
}

/**
 * The PC/NPC whose sheet the tools panel shows after a change: the one selected when the viewer may see its sheet,
 * else the one shown before, as it is now on the shown map (or as it was, when it is not on it). None once the viewer
 * may no longer see that sheet (viewing as the players, or the PC was given to someone else).
 */
export function pinnedSheetToken(
  pinned: Token | null,
  selected: Token | null,
  tokens: readonly Token[],
  isGm: boolean,
  selfId: string | null | undefined,
): Token | null {
  if (selected && canSeeSheet(selected, isGm, selfId)) {
    return selected;
  }
  const current = pinned && (tokens.find((t) => t.id === pinned.id) ?? pinned);
  return current && canSeeSheet(current, isGm, selfId) ? current : null;
}

/** A saturated, mid-lightness random color so each player starts drawing in their own hue (never a dull near-black). */
function randomDrawColor(): string {
  const hue = Math.floor(Math.random() * 360);
  const saturation = 0.7;
  const lightness = 0.5;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lightness - chroma / 2;
  const [r, g, b] =
    hue < 60
      ? [chroma, x, 0]
      : hue < 120
        ? [x, chroma, 0]
        : hue < 180
          ? [0, chroma, x]
          : hue < 240
            ? [0, x, chroma]
            : hue < 300
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** The game screen. Wires the board components to the store; contains no markup of its own beyond the layout. */
@Component({
  selector: 'app-board-page',
  imports: [
    BoardHeader,
    GettingStarted,
    JoinNotices,
    ErrorBanner,
    MapTabs,
    BoardToolbar,
    BoardCanvas,
    SidePanel,
    ConfirmDialog,
    BoardNotes,
    StateMenu,
    ObjectMenu,
    StatesTip,
    HitPointFigure,
    PanelResizer,
  ],
  template: `
    <app-board-header
      [sessionName]="store.board()?.sessionName ?? store.me()?.sessionName ?? ''"
      [displayName]="store.me()?.displayName ?? ''"
      [isGm]="store.isGm()"
      [joinCode]="store.board()?.joinCode ?? null"
      [connection]="store.connection()"
      [tool]="toolShown()"
      [toolColor]="toolColor()"
      [viewAsPlayers]="store.viewAsPlayers()"
      (viewAsPlayersChange)="store.setViewAsPlayers($event)"
      (renamed)="renameCampaign($event)"
      [asPlayer]="!!store.me()?.asPlayer"
      (newJoinCode)="newJoinCode()"
      (backToGm)="enterAs(false)"
      (leave)="leave()"
      (openAdmin)="router.navigate(['/admin'])"
      (openGenerator)="router.navigate(['/generator'])"
      (openSettings)="router.navigate(['/settings'])"
      (openCampaign)="router.navigate(['/campaign'])"
    />

    @if (store.lastError(); as message) {
      <app-error-banner [message]="message" (dismissed)="store.dismissError()" />
    }

    @if (store.viewAsPlayers()) {
      <div class="player-view" role="status">Player view: the board as the players see it.</div>
    }

    @if (store.seesAsGm() || (store.board()?.maps?.length ?? 0) > 1) {
      <app-map-tabs
        [maps]="store.board()?.maps ?? []"
        [activeId]="store.activeMap()?.id ?? null"
        [isGm]="store.seesAsGm()"
        [pinged]="pingedMaps()"
        (selected)="store.selectMap($event)"
        (revealedChange)="store.setMapRevealed($event.id, $event.revealed)"
        (added)="addMap()"
        (renamed)="store.renameMap($event.id, $event.name)"
        (reordered)="store.reorderMaps($event)"
        (removeRequested)="mapToDelete.set($event)"
      />
    }

    <div
      class="body"
      [class.previewing]="store.viewAsPlayers()"
      [style.--toolbar-width.px]="toolbarWidth()"
      [style.--side-panel-width.px]="sidePanelWidth()"
      [style.--sheet-width.px]="sheetWidth()"
    >
      <app-board-toolbar
        [isGm]="store.seesAsGm()"
        [canDraw]="canDraw()"
        [fogEnabled]="store.activeMap()?.fogEnabled ?? false"
        [autoRecalculateFog]="store.activeMap()?.autoRecalculateFog ?? false"
        (recalculateFog)="store.recalculateFog()"
        [(tool)]="tool"
        [(penColor)]="penColor"
        [(penWidth)]="penWidth"
        [maxPenWidth]="settings.maxPenWidth()"
        [presetColors]="settings.paletteColors()"
        [(wallColor)]="wallColor"
        [wallPresetColors]="settings.wallPaletteColors()"
        [hasDrawings]="hasDrawings()"
        [hasPlayerDrawings]="hasPlayerDrawings()"
        [hasMyDrawings]="hasMyDrawings()"
        (clearMyDrawings)="confirmClear.set('mine')"
        (clearPlayerDrawings)="confirmClear.set('players')"
        (clearAllDrawings)="confirmClear.set('all')"
        (fitView)="canvas().resetView()"
        [sheetToken]="pinnedToken()"
        [board]="store.board()"
        (sectionShown)="toolbarSection.set($event)"
        (openChanged)="toolbarOpen.set($event)"
        [notes]="store.activeMap()?.notes ?? []"
        (noteOpened)="notes()?.open($event)"
        (noteRevealChange)="notes()?.setRevealed($event.id, $event.revealed)"
        (noteDeleteRequested)="notes()?.requestDelete($event)"
      />

      @if (showingSheet()) {
        <app-panel-resizer
          side="left"
          label="Resize the tools panel"
          [(width)]="sheetWidth"
          [min]="widths.sheet.min"
          [max]="widths.sheet.max"
          [defaultWidth]="widths.sheet.default"
        />
      } @else {
        <app-panel-resizer
          side="left"
          label="Resize the tools panel"
          [(width)]="toolbarWidth"
          [min]="widths.toolbar.min"
          [max]="widths.toolbar.max"
          [defaultWidth]="widths.toolbar.default"
        />
      }

      <app-board-canvas
        [attr.title]="noteTooltip()"
        [map]="store.activeMap()"
        [loading]="!store.board()"
        [settings]="canvasSettings()"
        [me]="store.viewer()"
        [imageUrl]="imageUrl"
        [tool]="tool()"
        [penColor]="penColor()"
        [penWidth]="penWidth()"
        [wallColor]="wallColor()"
        [selectedTokenId]="selectedId()"
        [selectedObjectId]="selectedObjectId()"
        (tokenSelected)="selectToken($event)"
        (objectSelected)="selectObject($event)"
        (tokenMoved)="moveToken($event)"
        (objectMoved)="moveObject($event)"
        (strokeDrawn)="addStroke($event)"
        (strokeErased)="eraseStroke($event)"
        (wallDrawn)="addWall($event)"
        (wallsDrawn)="addWalls($event.kind, $event.segments)"
        (doorToggled)="store.toggleDoor($event)"
        (secretRevealed)="store.revealSecretDoor($event)"
        (wallErased)="eraseWall($event)"
        (wallPieceErased)="eraseWallPiece($event.id, $event.x, $event.y)"
        (notePlaced)="placeNote($event)"
        (noteMoved)="moveNote($event)"
        (noteOpened)="notes()?.open($event)"
        (noteHovered)="hoverNote($event)"
        (pinged)="store.ping($event.x, $event.y, $event.pull)"
        [campaignStates]="store.board()?.states ?? []"
        [showStateTurns]="showStateTurns()"
        (tokenHovered)="tokenHover.set($event)"
        (statesRequested)="openStates($event.tokenId, $event.clientX, $event.clientY)"
        (hitPointsRequested)="openHitPoints($event.tokenId, $event.clientX, $event.clientY)"
        (objectMenuRequested)="openObjectMenu($event.objectId, $event.clientX, $event.clientY)"
      >
        @if (store.isGm() && store.newPlayers().length) {
          <app-join-notices
            [players]="store.newPlayers()"
            [freePcs]="freePcs()"
            (pcGiven)="givePc($event)"
            (newPcFor)="newPcFor($event)"
            (dismissed)="store.forgetNewPlayer($event)"
          />
        }
        @if (undoNotice(); as notice) {
          <div class="undo-notice" role="status">
            {{ notice.text }}
            <button type="button" class="small" (click)="undoFromNotice()">Undo</button>
          </div>
        }
        @if (showGettingStarted()) {
          <app-getting-started
            [joinCode]="store.board()?.joinCode ?? null"
            [invited]="playersJoined()"
            [hasPcs]="campaignHasPcs()"
            (pictureChosen)="uploadMap($event)"
            (mapPanel)="sidePanel()?.showSection('Map')"
            (addPc)="sidePanel()?.newPc()"
            (dismissed)="dismissGettingStarted()"
          />
        }
      </app-board-canvas>

      <app-panel-resizer
        side="right"
        label="Resize the side panel"
        [(width)]="sidePanelWidth"
        [min]="widths.sidePanel.min"
        [max]="widths.sidePanel.max"
        [defaultWidth]="widths.sidePanel.default"
      />

      <app-side-panel
        (openChanged)="sideOpen.set($event)"
        [board]="store.board()"
        [map]="store.activeMap()"
        [me]="store.viewer()"
        [previewing]="store.isGm() && !store.seesAsGm()"
        [rejoinLink]="rejoinLink"
        [selectedToken]="selectedToken()"
        [importable]="importableTokens()"
        [loadBackgrounds]="loadBackgrounds"
        [loadTokenImages]="loadTokenImages"
        [imageUrl]="imageUrl"
        [contentBounds]="contentBounds"
        [pictureSize]="pictureSize"
        (settingsChange)="store.updateSettings($event)"
        (fogSettingsChange)="store.updateFogSettings($event.fogEnabled, $event.autoRecalculateFog)"
        (defaultVisionChange)="store.setDefaultVision($event)"
        (turnsEnabledChange)="store.setTurnsEnabled($event)"
        (statesEnabledChange)="store.setStatesEnabled($event)"
        (stateTurnsGmOnlyChange)="store.setStateTurnsGmOnly($event)"
        (actedChange)="store.setActed($event.tokenId, $event.acted)"
        [sheets]="store.sheets()"
        [rolls]="store.rolls()"
        (rolled)="store.roll($event.notation, $event.hidden, $event.forPcs)"
        (sheetsWanted)="store.ensureSheets($event)"
        (experienceAdded)="store.addExperience($event.tokenId, $event.skill, $event.add)"
        (nextTurn)="store.nextTurn()"
        (turnChange)="store.setTurn($event)"
        (visionChange)="store.setVision($event.tokenId, $event.visionRadius)"
        (activateVision)="activateVision($event)"
        (resetExploration)="store.resetExploration()"
        (mapChosen)="uploadMap($event)"
        (backgroundChosen)="chooseBackground($event)"
        (backgroundCleared)="clearBackground()"
        (gridChange)="store.setGridVisible($event)"
        (gridColorChange)="store.setGridColor($event)"
        (backgroundColorChange)="store.setBackgroundColor($event)"
        (gridOpacityChange)="store.setGridOpacity($event)"
        (imageScaleChange)="store.setImageScale($event)"
        (imageOffsetChange)="store.setImageOffset($event.x, $event.y)"
        (mapGrow)="store.growMap($event)"
        (tokenAdded)="addToken($event)"
        (tokensImported)="importTokens($event)"
        (ownerChange)="store.assignOwner($event.tokenId, $event.ownerParticipantId)"
        (tokenColorChange)="setTokenColor($event.tokenId, $event.color)"
        (tokenEdited)="editToken($event.tokenId, $event.label)"
        (tokenPictureChosen)="setTokenPicture($event.tokenId, $event.file)"
        (tokenPictureImageChosen)="setTokenImage($event.tokenId, $event.imageId)"
        (tokenPictureCleared)="clearTokenPicture($event)"
        (tokenRemoved)="removeToken($event)"
        (tokenPicked)="pickToken($event)"
        (tokenCentered)="centerToken($event)"
        (tokenRevealChange)="store.setTokenRevealed($event.tokenId, $event.revealed)"
        (removeParticipant)="participantToRemove.set($event)"
        (sheetRequested)="toolbar()?.showSheet()"
        [selectedObject]="selectedObject()"
        [loadObjectImages]="loadObjectImages"
        (objectPicked)="selectObject($event)"
        (objectCentered)="canvas().centerOn($event.x, $event.y)"
        (objectRemoved)="objectsToRemove.set($event)"
        (objectAdded)="addObject($event)"
        (objectsImported)="importObjects($event)"
        (objectChanged)="store.updateObject($event)"
        (objectRotated)="rotateObjectTo($event.objectId, $event.rotation)"
        (objectPictureChosen)="setObjectPicture($event)"
        (objectsReordered)="store.reorderObjects($event)"
        (objectDuplicated)="store.duplicateObject($event)"
      />
    </div>

    @if (statesMenuToken(); as token) {
      <app-state-menu
        [states]="store.board()?.states ?? []"
        [tokenStates]="showStateTurns() ? token.states : withoutTurns(token.states)"
        [tokenLabel]="token.label"
        [x]="statesMenu()!.x"
        [y]="statesMenu()!.y"
        [turnsAvailable]="!!store.activeMap()?.turnsEnabled"
        (changed)="setTokenState(token.id, $event)"
        (closed)="statesMenu.set(null)"
      />
    }

    @if (objectMenuTarget(); as target) {
      <app-object-menu
        [objectLabel]="target.object.name ?? ''"
        [atFront]="target.atFront"
        [atBack]="target.atBack"
        [x]="objectMenu()!.x"
        [y]="objectMenu()!.y"
        (chosen)="objectMenuChosen(target.object.id, $event)"
        (closed)="objectMenu.set(null)"
      />
    }

    @if (hitPointsToken(); as token) {
      <app-hit-point-figure
        [tokenId]="token.id"
        [label]="token.label"
        [x]="hitPointsAt()!.x"
        [y]="hitPointsAt()!.y"
        (closed)="hitPointsAt.set(null)"
      />
    }

    @if (hoverTip(); as tip) {
      <app-states-tip
        [states]="tip.states"
        [weapons]="tip.weapons"
        [wounds]="tip.wounds"
        [label]="tip.label"
        [owner]="tip.owner"
        [anchor]="tip.anchor"
      />
    }

    <app-board-notes
      [notes]="store.activeMap()?.notes ?? []"
      [mapId]="store.activeMapId()"
      [isGm]="store.seesAsGm()"
      (deleted)="deleted($event.undoId, $event.label + ' deleted')"
    />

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
        (tokenToRemove()?.label ?? '') +
        ' will be removed from the board. Undo (Ctrl+Z) brings it back.'
      "
      confirmLabel="Remove from board"
      (confirmed)="confirmRemoveToken()"
      (cancelled)="tokenToRemove.set(null)"
    />

    <app-confirm-dialog
      [open]="objectsToRemove() !== null"
      [heading]="objectsToRemove()?.length === 1 ? 'Delete object?' : 'Delete objects?'"
      [message]="removeObjectsMessage()"
      [confirmLabel]="
        objectsToRemove()?.length === 1
          ? 'Delete object'
          : 'Delete ' + (objectsToRemove()?.length ?? 0) + ' objects'
      "
      (confirmed)="confirmRemoveObjects()"
      (cancelled)="objectsToRemove.set(null)"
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

    /* A collapsed side panel or toolbar is a thin strip with nothing to resize. */
    app-panel-resizer:has(+ app-side-panel.collapsed),
    app-board-toolbar.collapsed + app-panel-resizer {
      display: none;
    }
    /* On a narrow screen the panels lie over the board (see their styles), so there is nothing to resize. */
    @media (max-width: 900px) {
      app-panel-resizer {
        display: none;
      }
    }

    .player-view {
      text-align: center;
      padding: var(--space-xs) var(--space-lg);
      background: #c08a1e;
      color: #000;
      font-size: var(--text-sm);
    }

    /* Offers to undo a deletion for a while, at the bottom of the board. */
    .undo-notice {
      position: absolute;
      bottom: var(--space-lg);
      left: 50%;
      transform: translateX(-50%);
      z-index: 6;
      display: flex;
      align-items: center;
      gap: var(--space-md);
      padding: var(--space-sm) var(--space-md);
      background: var(--panel);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius);
      box-shadow: 0 4px 16px #0008;
      white-space: nowrap;
    }

    .body.previewing {
      border: 3px solid #c08a1e;
      border-top: none;
    }
  `,
})
export class BoardPage {
  protected readonly store = inject(BoardStore);
  protected readonly settings = inject(SettingsService);
  protected readonly router = inject(Router);
  protected readonly canvas = viewChild.required(BoardCanvas);
  protected readonly toolbar = viewChild(BoardToolbar);
  /** The note windows and the question before deleting a note. */
  protected readonly notes = viewChild(BoardNotes);
  protected readonly sidePanel = viewChild(SidePanel);
  /** Whether each panel shows anything (a section, or its pinned one), as the panels report it. */
  protected readonly toolbarOpen = signal(false);
  protected readonly sideOpen = signal(false);
  /** A narrow screen (a tablet held upright, a phone), where the panels lie over the board: one at a time. */
  private readonly narrow = signal(matchesMedia(NARROW_SCREEN));

  /** Whether the GM has put the getting-started card away for good in this browser. */
  private readonly gettingStartedDismissed = signal(gettingStartedDismissed());
  /** The getting-started card: for the GM (not in the player view) on a map with nothing drawn on it yet. */
  protected readonly showGettingStarted = computed(() => {
    const map = this.store.activeMap();
    return this.store.seesAsGm() && !this.gettingStartedDismissed() && !!map && mapIsEmpty(map);
  });
  protected readonly playersJoined = computed(() =>
    (this.store.board()?.participants ?? []).some((p) => p.role === 'PLAYER'),
  );
  protected readonly campaignHasPcs = computed(() =>
    (this.store.board()?.maps ?? []).some((m) => m.tokens.some((t) => t.type === 'PC')),
  );

  protected dismissGettingStarted(): void {
    dismissGettingStarted();
    this.gettingStartedDismissed.set(true);
  }

  protected readonly tool = signal<Tool>('select');
  protected readonly penColor = signal(randomDrawColor());
  protected readonly penWidth = signal(4);
  /** GM only: the color new walls, doors and secret doors are drawn in. */
  protected readonly wallColor = signal(this.settings.wallPaletteColors()[0]);
  /** The tool in hand and its color, for the top bar. */
  protected readonly toolShown = computed(() => toolDisplay(this.tool()));
  protected readonly toolColor = computed(() => {
    const color = this.toolShown().color;
    return color === 'pen' ? this.penColor() : color === 'wall' ? this.wallColor() : null;
  });
  protected readonly selectedId = signal<string | null>(null);
  /** The selected object; only one thing is selected at a time, a token or an object. */
  protected readonly selectedObjectId = signal<string | null>(null);
  /**
   * While the end-line key is held in a draw or wall tool: the eraser taken and the tool to return to. {@code code} is
   * that physical key, so releasing it ends the eraser even when Shift, pressed or released in between, made it report
   * another character.
   */
  private heldEraser: { eraser: Tool; previous: Tool; code?: string } | null = null;

  /** The title of the note under the pointer, shown as the board's tooltip. */
  protected readonly noteTooltip = signal<string | null>(null);

  /** Whether the viewer is told how many turns the states have left: the GM, unless they keep it to themselves. */
  protected readonly showStateTurns = computed(
    () => this.store.seesAsGm() || !(this.store.activeMap()?.stateTurnsGmOnly ?? true),
  );

  /** The PC or NPC under the pointer on the board. */
  protected readonly tokenHover = signal<TokenHover | null>(null);
  /**
   * Its name and who controls it, then the weapons it has on, its states on a map that tracks them and its wounds
   * while the campaign tracks hit points, beside it; not while its states menu is open.
   */
  protected readonly hoverTip = computed(() => {
    const hover = this.tokenHover();
    const map = this.store.activeMap();
    if (!hover || !map || this.statesMenu()) {
      return null;
    }
    const token = map.tokens.find((t) => t.id === hover.tokenId);
    if (!token) {
      return null;
    }
    const states = map.statesEnabled
      ? shownStates(token, this.store.board()?.states ?? [], this.showStateTurns())
      : [];
    const wounds = this.store.board()?.hitPoints.enabled ? (token.wounds ?? []) : [];
    const owner = controllerName(token, this.store.board()?.participants ?? []);
    return {
      states,
      weapons: token.weapons ?? [],
      wounds,
      label: token.label,
      owner,
      anchor: hover,
    };
  });

  /** The PC or NPC whose states menu is open, and where. */
  /** The object whose menu the GM opened with a right click, and where. */
  protected readonly objectMenu = signal<{ objectId: string; x: number; y: number } | null>(null);
  /** Closes by itself when the object goes away or its map is left. */
  protected readonly objectMenuTarget = computed(() => {
    const menu = this.objectMenu();
    const objects = this.store.activeMap()?.objects ?? [];
    const index = menu ? objects.findIndex((o) => o.id === menu.objectId) : -1;
    if (index < 0) {
      return null;
    }
    return { object: objects[index], atBack: index === 0, atFront: index === objects.length - 1 };
  });
  /** The PC or NPC whose states menu is open, and where. */
  protected readonly statesMenu = signal<{ tokenId: string; x: number; y: number } | null>(null);
  /** The PC or NPC whose hit point figure is open (Ctrl/Cmd+click), and where. */
  protected readonly hitPointsAt = signal<{ tokenId: string; x: number; y: number } | null>(null);
  protected readonly hitPointsToken = computed(() => {
    const at = this.hitPointsAt();
    const tokens = this.store.board()?.hitPoints.enabled ? this.store.activeMap()?.tokens : null;
    return (at && tokens?.find((t) => t.id === at.tokenId)) || null;
  });
  /** The token of the open states menu; it closes by itself when the token goes away, its map is left or states are
   * turned off. */
  protected readonly statesMenuToken = computed(() => {
    const menu = this.statesMenu();
    const map = this.store.activeMap();
    return (menu && map?.statesEnabled && map.tokens.find((t) => t.id === menu.tokenId)) || null;
  });

  protected readonly selectedToken = computed(() => {
    const id = this.selectedId();
    return this.store.activeMap()?.tokens.find((t) => t.id === id) ?? null;
  });

  protected readonly selectedObject = computed(() => {
    const id = this.selectedObjectId();
    return this.store.activeMap()?.objects.find((o) => o.id === id) ?? null;
  });

  /** The map waiting for the user to confirm its deletion. */
  protected readonly mapToDelete = signal<MapInfo | null>(null);

  /** The player waiting for the GM to confirm their removal. */
  protected readonly participantToRemove = signal<Participant | null>(null);

  /** The token a player is about to remove, waiting for their confirmation. */
  protected readonly tokenToRemove = signal<Token | null>(null);

  /** The objects whose trash button was pressed (one, or all those selected in the list), until confirmed. */
  protected readonly objectsToRemove = signal<MapObject[] | null>(null);
  protected readonly removeObjectsMessage = computed(() => {
    const objects = this.objectsToRemove() ?? [];
    const what = objects.length === 1 ? (objects[0].name ?? '') : `${objects.length} objects`;
    return `${what} will be removed from the map. Undo (Ctrl+Z) brings it back.`;
  });

  /** Maps pinged lately while another one was shown, with the pinger's colour; their tabs blink for a while. */
  protected readonly pingedMaps = signal<ReadonlyMap<string, string>>(new Map());
  private readonly pingedTimers = new Map<string, ReturnType<typeof setTimeout>>();

  protected readonly widths = PANEL_WIDTHS;
  /** The widths of the tools panel and the side panel, as dragged; remembered across page loads. */
  protected readonly toolbarWidth = signal(storedWidth('toolbar'));
  protected readonly sidePanelWidth = signal(storedWidth('sidePanel'));
  protected readonly sheetWidth = signal(storedWidth('sheet'));
  /** The section the tools panel shows; its resizer changes the sheet width while that is Sheet. */
  protected readonly toolbarSection = signal<ToolSection | null>(null);
  protected readonly showingSheet = computed(() => this.toolbarSection() === 'Sheet');

  /**
   * The PC/NPC the tools panel's Sheet section shows: the last one selected whose sheet the viewer may see. Clearing
   * the selection or selecting another token leaves it; it stays even when its token is not on the map shown.
   */
  protected readonly pinnedToken = signal<Token | null>(null);

  constructor() {
    this.followNarrowScreen();
    // The pinged-map marks' timers would otherwise run on after the board is left.
    inject(DestroyRef).onDestroy(() => this.pingedTimers.forEach((timer) => clearTimeout(timer)));
    effect(() => {
      const selected = this.selectedToken();
      const tokens = this.store.activeMap()?.tokens ?? [];
      const isGm = this.store.seesAsGm();
      const selfId = this.store.viewer()?.participantId;
      untracked(() => {
        const pinned = pinnedSheetToken(this.pinnedToken(), selected, tokens, isGm, selfId);
        // A PC/NPC selected whose sheet the viewer may see brings up its sheet, its one home, when the tools panel
        // shows nothing else of use (Play, or nothing below a pinned Play) and selecting is set to bring up what is
        // selected. Below a pinned Play, Move and the fog buttons stay in view above the sheet.
        const section = this.toolbarSection();
        const playOnly = section === 'Play' || (section === null && !!this.toolbar()?.playPinned());
        if (
          selected &&
          pinned?.id === selected.id &&
          playOnly &&
          this.settings.selectionFollow() === 'open'
        ) {
          this.toolbar()?.showSheet();
        }
        this.pinnedToken.set(pinned);
      });
    });
    effect(() => {
      const widths = {
        toolbar: this.toolbarWidth(),
        sheet: this.sheetWidth(),
        sidePanel: this.sidePanelWidth(),
      };
      try {
        localStorage.setItem(PANEL_WIDTHS_KEY, JSON.stringify(widths));
      } catch {
        // Remembering the layout is a convenience only.
      }
    });
    // What is selected (or has an open note window) on one map means nothing on another.
    effect(() => {
      const mapId = this.store.activeMapId();
      untracked(() => {
        if (mapId) {
          this.clearPingedMap(mapId);
        }
        this.selectedId.set(null);
        this.selectedObjectId.set(null);
        this.noteTooltip.set(null);
      });
    });

    // A token selected in one view may not exist, or not be editable, in the other.
    effect(() => {
      this.store.viewAsPlayers();
      untracked(() => {
        this.selectedId.set(null);
        this.selectedObjectId.set(null);
      });
    });

    // A player who is sitting on the pen when the GM switches drawing off goes back to moving tokens, and so does
    // the GM holding a wall or note tool when switching to the player view.
    effect(() => {
      const tool = this.tool();
      if (
        (!this.canDraw() && ['pen', 'line', 'grid-line'].includes(tool)) ||
        (!this.store.seesAsGm() && GM_TOOLS.includes(tool))
      ) {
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
        this.store.gmViewRequested.set(0); // answered (or not ours to answer): never again
        if (!this.store.isGm()) {
          return;
        }
        const view = this.canvas().getView();
        const mapId = this.store.activeMapId();
        if (view && mapId) {
          this.store.publishGmView({ mapId, ...view });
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
        this.store.incomingGmView.set(null); // followed once, not again when the board page is made again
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

    // Someone pinged: pulse on the shown map, follow a GM's pull, or make the other map's tab blink.
    effect(() => {
      const incoming = this.store.incomingPing();
      if (incoming) {
        untracked(() => {
          this.store.incomingPing.set(null); // shown once, not again when the board page is made again
          this.showPing(incoming.mapId, incoming.ping);
        });
      }
    });
  }

  private showPing(mapId: string, ping: Ping): void {
    const board = this.store.board();
    if (!board?.maps.some((m) => m.id === mapId)) {
      return;
    }
    const who = board.participants.find((p) => p.id === ping.participantId);
    const color = pingColor(ping.participantId, who?.role);
    const mine = ping.participantId === this.store.me()?.participantId;
    if (ping.pull && !mine) {
      // Like following the GM's view: the canvas gets the view first so it survives the map switch.
      const scale = this.canvas().getView()?.scale ?? 1;
      this.canvas().showView(mapId, ping.x, ping.y, scale);
      this.store.selectMap(mapId);
    } else if (mapId !== this.store.activeMapId()) {
      this.markPingedMap(mapId, color);
      return;
    }
    this.canvas().showPing(mapId, ping.x, ping.y, color, who?.displayName ?? '');
  }

  private markPingedMap(mapId: string, color: string): void {
    clearTimeout(this.pingedTimers.get(mapId));
    this.pingedMaps.update((current) => new Map(current).set(mapId, color));
    this.pingedTimers.set(
      mapId,
      setTimeout(() => this.clearPingedMap(mapId), PINGED_TAB_MS),
    );
  }

  private clearPingedMap(mapId: string): void {
    clearTimeout(this.pingedTimers.get(mapId));
    this.pingedTimers.delete(mapId);
    if (this.pingedMaps().has(mapId)) {
      this.pingedMaps.update((current) => {
        const next = new Map(current);
        next.delete(mapId);
        return next;
      });
    }
  }

  /** Keyboard shortcuts. Ignored while typing or while a dialog is open; modifiers are left to the browser. */
  @HostListener('document:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    // Ctrl+Z (Cmd+Z on a Mac) undoes what was done last on the shown map, outside text fields and dialogs.
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'z' &&
      !anyModalOpen() &&
      !isTyping(event.target)
    ) {
      if (this.undoLast()) {
        event.preventDefault();
      }
      return;
    }
    const arrow = arrowStep(event.key);
    // Held arrow keys repeat, stepping on through the tools or colors.
    if (event.ctrlKey || event.metaKey || event.altKey || (event.repeat && !arrow)) {
      return;
    }
    // Any dialog, the board's own or one a panel opened (a confirmation, Generate background, …).
    if (anyModalOpen()) {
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
    // While a draw or wall tool is in hand the arrows take the next tool, with Shift the next color, unless a control
    // used the key already (the section icons move the focus with them).
    if (arrow) {
      if (!event.defaultPrevented && this.toolbar()?.arrowKey(arrow.dx, arrow.dy, event.shiftKey)) {
        event.preventDefault();
      }
      return;
    }
    const action = this.actionFor(event);
    if (action && this.dispatch(action)) {
      if (action === 'endWall' && this.heldEraser) {
        this.heldEraser.code = event.code;
      }
      event.preventDefault();
    }
  }

  /**
   * The shortcut a key press asks for. Shift may be held with any shortcut (Shift with the end-line key erases walls
   * in pieces), but it turns digits and punctuation into other characters, so those fall back to the unshifted key.
   */
  private actionFor(event: KeyboardEvent): ActionId | null {
    const actionForKey = this.settings.actionForKey();
    const action = actionForKey(event.key);
    if (action || !event.shiftKey) {
      return action;
    }
    const unshifted = /^Digit(\d)$/.exec(event.code)?.[1] ?? UNSHIFTED_PUNCTUATION[event.code];
    return unshifted ? actionForKey(unshifted) : null;
  }

  /**
   * Releasing the end-line key goes back from the held eraser (and stops a focused button being clicked by Space);
   * releasing the turn key hides the rotate handle.
   */
  @HostListener('document:keyup', ['$event'])
  protected onKeyup(event: KeyboardEvent): void {
    const action = this.actionFor(event);
    if (this.heldEraser && (action === 'endWall' || event.code === this.heldEraser.code)) {
      event.preventDefault();
      this.releaseHeldEraser();
    }
    if (action === 'rotateHold') {
      this.canvas().setRotateHeld(false);
    }
  }

  /** A key released outside the window never reaches us, so leaving the window releases the held keys too. */
  @HostListener('window:blur')
  protected releaseHeldKeys(): void {
    this.releaseHeldEraser();
    this.canvas().setRotateHeld(false);
  }

  private releaseHeldEraser(): void {
    // A tool picked by hand while the key was held is kept.
    if (this.heldEraser && this.tool() === this.heldEraser.eraser) {
      this.tool.set(this.heldEraser.previous);
    }
    this.heldEraser = null;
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
        if (this.store.seesAsGm()) {
          this.tool.set('wall');
          return true;
        }
        return false;
      case 'endWall': {
        // Ends any wall or line chain; in a draw or wall tool it also erases until the key is released.
        const ended = this.canvas().endWallChain();
        const previous = this.tool();
        const eraser = heldEraserFor(previous, this.canDraw(), this.store.seesAsGm());
        if (eraser && !this.canvas().isBusy()) {
          this.heldEraser = { eraser, previous };
          this.tool.set(eraser);
          return true;
        }
        return ended;
      }
      case 'gmView':
        if (!this.store.isGm()) {
          this.store.requestGmView();
          return true;
        }
        return false;
      case 'recalculateFog':
        if (
          this.store.seesAsGm() &&
          this.store.activeMap()?.fogEnabled &&
          !this.store.activeMap()?.autoRecalculateFog
        ) {
          this.store.recalculateFog();
          return true;
        }
        return false;
      case 'playerView':
        if (this.store.isGm()) {
          this.store.setViewAsPlayers(!this.store.viewAsPlayers());
          return true;
        }
        return false;
      case 'rotateLeft':
      case 'rotateRight': {
        const direction = action === 'rotateLeft' ? -1 : 1;
        const token = this.selectedToken();
        if (token) {
          if (!this.mayMoveToken(token) || this.canvas().isBusy()) {
            return false;
          }
          this.rotateTokenTo(token.id, nextRotationStep(token.rotation ?? 0, direction, 15));
          return true;
        }
        const object = this.selectedObject();
        if (
          !object ||
          !(this.store.seesAsGm() || object.playersCanMove) ||
          this.canvas().isBusy()
        ) {
          return false;
        }
        this.rotateObjectTo(object.id, nextRotationStep(object.rotation, direction, 15));
        return true;
      }
      case 'rotateHold':
        // Which tokens and objects may be turned is the canvas's call; holding the key only switches what a press does.
        this.canvas().setRotateHeld(true);
        return true;
      case 'acted': {
        const token = this.selectedToken();
        if (!token || !this.store.activeMap()?.turnsEnabled || !this.mayMark(token)) {
          return false;
        }
        this.store.setActed(token.id, !token.acted);
        return true;
      }
    }
  }

  /**
   * The GM may mark any PC or NPC as acted or in a state; a player only the ones they control. A GM viewing the board
   * as the players gets the players' rights here too.
   */
  private mayMark(token: Token): boolean {
    return (
      this.store.seesAsGm() ||
      (!!token.ownerParticipantId &&
        token.ownerParticipantId === this.store.viewer()?.participantId)
    );
  }

  protected openStates(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.activeMap()?.statesEnabled && this.mayMark(token)) {
      this.statesMenu.set({ tokenId, x, y });
    }
  }

  protected openObjectMenu(objectId: string, x: number, y: number): void {
    const objects = this.store.activeMap()?.objects ?? [];
    if (this.store.seesAsGm() && objects.some((o) => o.id === objectId)) {
      this.selectObject(objectId);
      this.objectMenu.set({ objectId, x, y });
    }
  }

  protected objectMenuChosen(objectId: string, choice: ObjectMenuChoice): void {
    if (choice === 'duplicate') {
      this.store.duplicateObject(objectId);
      return;
    }
    const objects = this.store.activeMap()?.objects ?? [];
    this.store.reorderObjects(
      restacked(
        objects.map((o) => o.id),
        objectId,
        choice,
      ),
    );
  }

  protected openHitPoints(tokenId: string, x: number, y: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token && this.store.board()?.hitPoints.enabled && this.mayMark(token)) {
      this.statesMenu.set(null);
      this.hitPointsAt.set({ tokenId, x, y });
    }
  }

  protected withoutTurns(states: readonly TokenState[]): TokenState[] {
    return states.map((s) => ({ ...s, turnsLeft: null }));
  }

  protected setTokenState(tokenId: string, change: StateChange): void {
    this.store.setTokenState(tokenId, change.stateId, change.on, change.turns);
  }

  protected selectToken(id: string | null): void {
    this.selectedId.set(id);
    this.selectedObjectId.set(null);
  }

  protected selectObject(id: string | null): void {
    this.selectedObjectId.set(id);
    this.selectedId.set(null);
  }

  /** Turns an object to an absolute angle in degrees, keeping it where it is. */
  protected rotateObjectTo(objectId: string, rotation: number): void {
    const object = this.store.activeMap()?.objects.find((o) => o.id === objectId);
    if (object) {
      this.store.moveObject(objectId, object.x, object.y, normalizeDegrees(rotation), true);
    }
  }

  /** Turns a token to an absolute angle in degrees, keeping it where it is. */
  protected rotateTokenTo(tokenId: string, rotation: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token) {
      this.store.moveToken(tokenId, token.x, token.y, normalizeDegrees(rotation), true);
    }
  }

  /** Whoever may drag a token may turn it: the GM, and players their own PCs, or every PC when the GM allows it. */
  private mayMoveToken(token: Token): boolean {
    const me = this.store.viewer();
    return (
      me?.role === 'GM' ||
      (token.type === 'PC' &&
        (!!this.store.board()?.settings.playersMoveAnyPc ||
          token.ownerParticipantId === me?.participantId))
    );
  }

  /** Uploads the image if a new one was chosen, then places the object in the middle of the view. */
  protected async addObject(object: NewObject): Promise<void> {
    let imageId = object.imageId;
    if (object.image) {
      try {
        imageId = await this.store.uploadImage(object.image, 'OBJECT');
      } catch (e) {
        this.store.lastError.set(uploadFailure('object image', e));
        return;
      }
    }
    const center = this.canvas().viewCenter();
    // A GM naming an Object "Chair [1-4]" adds one object per number in the range.
    const names = expandRange(object.name);
    names.forEach((name) => {
      this.store.addObject({
        name,
        imageId,
        x: center.x,
        y: center.y,
        width: object.width,
        height: object.height,
        round: object.round,
        color: object.color,
      });
    });
  }

  /** Puts the objects of a zip from the object generator page on the map, hidden, around the middle of the view. */
  protected async importObjects(file: File): Promise<void> {
    const center = this.canvas().viewCenter();
    try {
      await this.store.importObjects(file, center.x, center.y);
    } catch (e) {
      this.store.lastError.set(uploadFailure('objects', e));
    }
  }

  protected async setObjectPicture({ objectId, file }: ObjectPictureFile): Promise<void> {
    try {
      const imageId = await this.store.uploadImage(file, 'OBJECT');
      const object = this.store.activeMap()?.objects.find((o) => o.id === objectId);
      if (object) {
        this.store.updateObject({
          objectId,
          name: object.name ?? '',
          imageId,
          width: object.width,
          height: object.height,
          playersCanMove: object.playersCanMove,
          revealed: object.revealed,
          blocksVision: object.blocksVision,
          round: object.round,
          color: object.color,
          description: object.description ?? '',
          visionLimit: object.visionLimit,
          opacity: object.opacity,
        });
      }
    } catch (e) {
      this.store.lastError.set(uploadFailure('object image', e));
    }
  }

  protected confirmRemoveObjects(): void {
    const objects = this.objectsToRemove() ?? [];
    const undoId = crypto.randomUUID();
    if (objects.length) {
      this.deleted(
        undoId,
        objects.length === 1 ? `${objects[0].name} deleted` : `${objects.length} objects deleted`,
      );
    }
    for (const object of objects) {
      this.store.removeObject(object.id, undoId);
      if (this.selectedObjectId() === object.id) {
        this.selectedObjectId.set(null);
      }
    }
    this.objectsToRemove.set(null);
  }

  protected readonly loadObjectImages = (): Promise<readonly ImageInfo[]> =>
    this.store.listObjectImages();

  protected readonly rejoinLink = (participant: Participant): Promise<string> =>
    this.store.rejoinLink(participant);

  protected readonly imageUrl = (imageId: string, size?: number): string =>
    this.store.imageUrl(imageId, size);
  protected readonly contentBounds = (): Bounds | null => this.canvas().contentBounds();
  protected readonly pictureSize = (): { width: number; height: number } | null =>
    this.canvas().pictureSize();

  protected readonly loadBackgrounds = (): Promise<readonly ImageInfo[]> =>
    this.store.listBackgroundImages();

  protected readonly loadTokenImages = (): Promise<readonly ImageInfo[]> =>
    this.store.listTokenImages();

  /**
   * What was done here that can be undone (moves and turns, deletions, drawings and walls), for Ctrl+Z (Cmd+Z on a
   * Mac) to undo.
   */
  private readonly history = new UndoHistory();

  protected moveToken(move: TokenMove): void {
    const mapId = this.store.activeMap()?.id;
    const token = this.store.activeMap()?.tokens.find((t) => t.id === move.tokenId);
    if (mapId && token) {
      this.history.moving({
        kind: 'token',
        id: token.id,
        mapId,
        x: token.x,
        y: token.y,
        rotation: token.rotation ?? 0,
      });
    }
    this.store.moveToken(move.tokenId, move.x, move.y, move.rotation, move.done);
    if (mapId && move.done) {
      this.history.moved({
        kind: 'token',
        id: move.tokenId,
        mapId,
        x: move.x,
        y: move.y,
        rotation: move.rotation,
      });
    }
  }

  protected moveObject(move: ObjectMove): void {
    const mapId = this.store.activeMap()?.id;
    const object = this.store.activeMap()?.objects.find((o) => o.id === move.objectId);
    if (mapId && object) {
      this.history.moving({
        kind: 'object',
        id: object.id,
        mapId,
        x: object.x,
        y: object.y,
        rotation: object.rotation,
      });
    }
    this.store.moveObject(move.objectId, move.x, move.y, move.rotation, move.done);
    if (mapId && move.done) {
      this.history.moved({
        kind: 'object',
        id: move.objectId,
        mapId,
        x: move.x,
        y: move.y,
        rotation: move.rotation,
      });
    }
  }

  /**
   * On a narrow screen, where the panels lie over the board, opening one closes the other, so some board stays in
   * sight; a phone starts with both closed.
   */
  private followNarrowScreen(): void {
    const media = typeof matchMedia === 'function' ? matchMedia(NARROW_SCREEN) : null;
    const changed = (e: MediaQueryListEvent) => this.narrow.set(e.matches);
    media?.addEventListener('change', changed);
    inject(DestroyRef).onDestroy(() => media?.removeEventListener('change', changed));
    // Open is a section or a pinned one (Play, Dice) in view; the panel opened last puts the other away.
    effect(() => {
      if (this.toolbarOpen() && untracked(this.narrow)) {
        untracked(() => this.sidePanel()?.hide());
      }
    });
    effect(() => {
      if (this.sideOpen() && untracked(this.narrow)) {
        untracked(() => this.toolbar()?.hide());
      }
    });
    afterNextRender(() => {
      if (matchesMedia(PHONE_SCREEN)) {
        this.toolbar()?.hide();
        this.sidePanel()?.hide();
      }
    });
  }

  /** Undoes the newest step done on the shown map that can still be undone; true when there was one. */
  private undoLast(): boolean {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return false;
    }
    for (let step = this.history.undo(mapId); step; step = this.history.undo(mapId)) {
      if (this.undo(step)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Undoes one step: puts a moved thing back, asks the server to put back what was deleted, or erases drawings and
   * walls made here. False when there is nothing left of it to undo (a moved token deleted since, say).
   */
  private undo(step: UndoStep): boolean {
    if (this.undoNotice()?.step === step) {
      this.undoNotice.set(null);
    }
    const map = this.store.board()?.maps.find((m) => m.id === step.mapId);
    switch (step.kind) {
      case 'restore':
        this.store.restoreDeleted(step.undoId);
        return true;
      case 'move': {
        const p = step.placement;
        if (map?.id !== this.store.activeMap()?.id) {
          return false;
        }
        if (p.kind === 'token' && map?.tokens.some((t) => t.id === p.id)) {
          this.store.moveToken(p.id, p.x, p.y, p.rotation, true);
          return true;
        }
        if (p.kind === 'object' && map?.objects.some((o) => o.id === p.id)) {
          this.store.moveObject(p.id, p.x, p.y, p.rotation, true);
          return true;
        }
        return false;
      }
      case 'erase-strokes': {
        const left = step.ids.filter((id) => map?.strokes.some((s) => s.id === id));
        left.forEach((id) => this.store.eraseStroke(id));
        return left.length > 0;
      }
      case 'remove-walls': {
        const left = step.ids.filter((id) => map?.walls.some((w) => w.id === id));
        left.forEach((id) => this.store.removeWall(id));
        return left.length > 0;
      }
    }
  }

  /** GM: gives these PCs the shown map's default vision (the Map section's Activate all). */
  protected activateVision(tokenIds: readonly string[]): void {
    const radius = this.store.activeMap()?.defaultVisionRadius;
    if (radius) {
      tokenIds.forEach((id) => this.store.setVision(id, radius));
    }
  }

  /** The shown map's PCs that nobody controls yet, offered to a player who just joined. */
  protected readonly freePcs = computed(() =>
    (this.store.activeMap()?.tokens ?? []).filter((t) => t.type === 'PC' && !t.ownerParticipantId),
  );

  /** GM: gives the PC to the player who just joined, which puts their notice away. */
  protected givePc(given: PcGiven): void {
    this.store.assignOwner(given.tokenId, given.participantId);
    this.store.forgetNewPlayer(given.participantId);
  }

  /** GM: opens the new PC form with the player who just joined picked under Controlled by. */
  protected newPcFor(participantId: string): void {
    this.sidePanel()?.newPc(participantId);
    this.store.forgetNewPlayer(participantId);
  }

  /** The step the notice at the bottom of the board offers to undo, after a deletion; gone after a while. */
  protected readonly undoNotice = signal<{ step: UndoStep; text: string } | null>(null);
  private undoNoticeTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Something was deleted with {@code undoId} on the shown map: Ctrl+Z, or the notice's Undo, asks the server to put
   * it back.
   */
  protected deleted(undoId: string, text: string): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const step: UndoStep = { kind: 'restore', mapId, undoId, label: text };
    this.history.push(step);
    clearTimeout(this.undoNoticeTimer);
    this.undoNotice.set({ step, text });
    this.undoNoticeTimer = setTimeout(() => this.undoNotice.set(null), UNDO_NOTICE_MS);
  }

  protected undoFromNotice(): void {
    const notice = this.undoNotice();
    this.undoNotice.set(null);
    if (notice && this.history.take(notice.step)) {
      this.undo(notice.step);
    }
  }

  /**
   * The undo id for an erase: the one of the erase just before it while the eraser keeps going (within a second, on
   * the same map), so a whole sweep of the eraser is undone at once.
   */
  private eraseUndoId(): string {
    const mapId = this.store.activeMap()?.id ?? '';
    const now = Date.now();
    const last = this.lastErase;
    if (!last || last.mapId !== mapId || now - last.at > ERASE_GROUP_MS) {
      this.lastErase = { undoId: crypto.randomUUID(), mapId, at: now };
    } else {
      last.at = now;
    }
    const undoId = this.lastErase!.undoId;
    this.history.push({ kind: 'restore', mapId, undoId, label: 'Erased' });
    return undoId;
  }
  private lastErase: { undoId: string; mapId: string; at: number } | null = null;

  protected eraseStroke(strokeId: string): void {
    this.store.eraseStroke(strokeId, this.eraseUndoId());
  }

  protected eraseWall(wallId: string): void {
    this.store.removeWall(wallId, this.eraseUndoId());
  }

  protected eraseWallPiece(wallId: string, x: number, y: number): void {
    this.store.eraseWallPiece(wallId, x, y, this.eraseUndoId());
  }

  protected addWall(wall: {
    kind: WallKind;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  }): void {
    const id = crypto.randomUUID();
    this.store.addWall(wall.kind, wall.x1, wall.y1, wall.x2, wall.y2, this.wallColor(), id);
    this.rememberAdded('remove-walls', [id]);
  }

  protected addWalls(kind: WallKind, segments: readonly WallSegment[]): void {
    const withIds = segments.map((s) => ({ ...s, id: crypto.randomUUID() }));
    this.store.addWalls(kind, withIds, this.wallColor());
    this.rememberAdded(
      'remove-walls',
      withIds.map((s) => s.id),
    );
  }

  /** Drawings or walls made here, with the ids made for them, so Ctrl+Z can erase them again. */
  private rememberAdded(kind: 'erase-strokes' | 'remove-walls', ids: string[]): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId) {
      this.history.push({ kind, mapId, ids });
    }
  }

  /** The GM dropped the note tool: create a note and open its editor straight away. */
  protected placeNote(pos: { x: number; y: number }): void {
    const id = crypto.randomUUID();
    this.store.addNote({ id, title: '', x: pos.x, y: pos.y });
    this.notes()?.placed(id);
    // Go back to the move tool so the new note can be dragged or clicked right away.
    this.tool.set('select');
  }

  protected moveNote(move: NoteMove): void {
    this.store.moveNote(move.noteId, move.x, move.y, move.done);
  }

  /** A token picked in the side panel's list is selected (the view stays put); null clears the selection. */
  protected pickToken(token: Token | null): void {
    this.selectToken(token?.id ?? null);
  }

  protected centerToken(token: Token): void {
    this.canvas().centerOn(token.x, token.y);
  }

  protected hoverNote(hover: NoteHover): void {
    if (!hover.noteId) {
      this.noteTooltip.set(null);
      return;
    }
    const note = this.store.activeMap()?.notes.find((n) => n.id === hover.noteId);
    this.noteTooltip.set(note?.title || 'Note');
  }

  protected addStroke(draft: StrokeDraft): void {
    const id = crypto.randomUUID();
    this.store.addStroke(draft.color, draft.width, draft.points, id);
    this.rememberAdded('erase-strokes', [id]);
  }

  /** The GM can always draw, also in the player view. */
  protected readonly canDraw = computed(
    () => this.store.isGm() || (this.store.board()?.settings.playersDraw ?? false),
  );

  /**
   * The rules the board applies to the viewer. The GM in the player view gets a player's controls, but may still
   * draw and move every PC (the GM owns none).
   */
  protected readonly canvasSettings = computed(() => {
    const settings = this.store.board()?.settings ?? null;
    return settings && this.store.viewAsPlayers()
      ? { ...settings, playersDraw: true, playersMoveAnyPc: true }
      : settings;
  });

  protected readonly hasDrawings = computed(
    () => (this.store.activeMap()?.strokes.length ?? 0) > 0,
  );
  protected readonly hasPlayerDrawings = computed(
    () => this.store.activeMap()?.strokes.some((s) => s.playerDrawn) ?? false,
  );

  protected readonly hasMyDrawings = computed(() => {
    const me = this.store.me()?.participantId;
    return this.store.activeMap()?.strokes.some((s) => s.authorParticipantId === me) ?? false;
  });

  /** Which clear action is waiting for the user's confirmation. */
  protected readonly confirmClear = signal<'mine' | 'players' | 'all' | null>(null);

  protected readonly clearTexts = computed(() => {
    switch (this.confirmClear()) {
      case 'all':
        return {
          heading: 'Clear all drawings?',
          message:
            'Every drawing on the board, including the ones made by players, will be removed. Undo (Ctrl+Z) brings them back.',
          confirm: 'Clear all',
        };
      case 'mine':
        return {
          heading: 'Clear my drawings?',
          message:
            'Everything you have drawn on this map will be removed. Undo (Ctrl+Z) brings it back.',
          confirm: 'Clear my drawings',
        };
      default:
        return {
          heading: 'Clear player drawings?',
          message:
            'Everything the players have drawn will be removed. Undo (Ctrl+Z) brings it back.',
          confirm: 'Clear player drawings',
        };
    }
  });

  protected clearDrawings(): void {
    const undoId = crypto.randomUUID();
    switch (this.confirmClear()) {
      case 'all':
        this.store.clearStrokes(undoId);
        this.deleted(undoId, 'All drawings cleared');
        break;
      case 'mine':
        this.store.clearMyStrokes(undoId);
        this.deleted(undoId, 'Your drawings cleared');
        break;
      default:
        this.store.clearPlayerStrokes(undoId);
        this.deleted(undoId, 'Player drawings cleared');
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
      } catch (e) {
        this.store.lastError.set(uploadFailure('token image', e));
        return;
      }
    }
    // A GM naming an NPC "Orc [2-5]" adds one token per number in the range. Each goes on a free place near the
    // middle of the view, so new tokens do not land on top of those there.
    const labels = token.type === 'NPC' ? expandRange(token.label) : [token.label];
    const spots = freeSpots(
      this.canvas().viewCenter(),
      labels.length,
      this.store.activeMap()?.tokens ?? [],
      SPREAD,
    );
    labels.forEach((label, i) => {
      this.store.addToken({
        type: token.type,
        label,
        description: token.description,
        x: spots[i].x,
        y: spots[i].y,
        color: token.color,
        // The server assigns players' own tokens to them whatever is sent here.
        ownerParticipantId: token.ownerParticipantId,
        imageId,
        sheet: token.sheet ?? null,
      });
    });
  }

  /** Copies the chosen tokens from other maps onto the shown one, keeping their look, owner and description. */
  protected importTokens(ids: string[]): void {
    const center = this.canvas().viewCenter();
    this.store.copyTokens(ids, center.x, center.y);
  }

  protected editToken(tokenId: string, label: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label,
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
        color,
        imageId: token.imageId,
      });
    }
  }

  protected async setTokenPicture(tokenId: string, file: File): Promise<void> {
    if (!this.selectedToken()) {
      return;
    }
    try {
      const imageId = await this.store.uploadImage(file);
      // The token as it is now: its label or colour may have changed while the picture uploaded.
      const token = this.store
        .board()
        ?.maps.flatMap((m) => m.tokens)
        .find((t) => t.id === tokenId);
      if (!token) {
        return;
      }
      this.store.updateToken({
        tokenId,
        label: token.label,
        color: token.color,
        imageId,
      });
    } catch (e) {
      this.store.lastError.set(uploadFailure('token image', e));
    }
  }

  /** Reuses an already stored token image as the selected token's picture (no re-upload). */
  protected setTokenImage(tokenId: string, imageId: string): void {
    const token = this.selectedToken();
    if (token) {
      this.store.updateToken({
        tokenId,
        label: token.label,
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
        color: token.color,
        imageId: null,
      });
    }
  }

  /** Removing a token is always confirmed first; Undo (Ctrl+Z) brings it back for a while. */
  protected removeToken(tokenId: string): void {
    this.tokenToRemove.set(this.allTokens().find((t) => t.id === tokenId) ?? null);
  }

  protected confirmRemoveToken(): void {
    const token = this.tokenToRemove();
    if (token) {
      const undoId = crypto.randomUUID();
      this.store.removeToken(token.id, undoId);
      this.deleted(undoId, `${token.label} deleted`);
      if (this.selectedId() === token.id) {
        this.selectedId.set(null);
      }
    }
    this.tokenToRemove.set(null);
  }

  /** Every token on every map the caller has (the GM has them all). */
  private allTokens(): Token[] {
    return (this.store.board()?.maps ?? []).flatMap((m) => m.tokens);
  }

  protected readonly importableTokens = computed<ImportableToken[]>(() => {
    const active = this.store.activeMap();
    if (!active || !this.store.seesAsGm()) {
      return [];
    }
    return importableTokens(this.store.board()?.maps ?? [], active.id);
  });

  /** GM: renames the campaign from the header; says why when the server refuses the name. */
  protected async renameCampaign(name: string): Promise<void> {
    try {
      await this.store.renameCampaign(name);
    } catch (e) {
      this.store.lastError.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'Could not rename the campaign.',
      );
    }
  }

  /** GM: a new join code; the old one and invite links with it stop working. */
  protected async newJoinCode(): Promise<void> {
    try {
      await this.store.newJoinCode();
    } catch {
      this.store.lastError.set('Could not make a new join code.');
    }
  }

  /** A GM who entered as a player goes back to running the game, or the other way round. */
  protected async enterAs(asPlayer: boolean): Promise<void> {
    try {
      await this.store.enterAs(asPlayer);
    } catch {
      this.store.lastError.set(
        asPlayer ? 'Could not enter as a player.' : 'Could not go back to being GM.',
      );
    }
  }

  protected async leave(): Promise<void> {
    await this.store.leave();
    await this.router.navigate(['/']);
  }
}

/**
 * The characters on other maps that are not on the active one yet, one token each, whatever their copies are called.
 */
export function importableTokens(maps: MapState[], activeMapId: string): ImportableToken[] {
  const here = new Set(
    maps.find((m) => m.id === activeMapId)?.tokens.map((t) => t.characterId ?? t.id),
  );
  const result: ImportableToken[] = [];
  for (const map of maps) {
    if (map.id === activeMapId) {
      continue;
    }
    for (const token of map.tokens) {
      const character = token.characterId ?? token.id;
      if (!here.has(character)) {
        here.add(character);
        result.push({ id: token.id, label: token.label, type: token.type, mapName: map.name });
      }
    }
  }
  return result;
}

/**
 * Expands a name like "Orc [2-5]" into ["Orc 2", "Orc 3", "Orc 4", "Orc 5"]. Returns the original label (trimmed)
 * when there is no valid ascending range. The count is capped so a huge range cannot flood the board.
 */
/** Below this width the panels lie over the board (see their styles), so only one is open at a time. */
const NARROW_SCREEN = '(max-width: 900px)';
/** A phone: the board starts with both panels closed. */
const PHONE_SCREEN = '(max-width: 640px)';

function matchesMedia(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

/** How long the notice offering to undo a deletion stays, in milliseconds. */
const UNDO_NOTICE_MS = 10_000;
/** Erasing that goes on within this many milliseconds is one undo step, as one sweep of the eraser. */
const ERASE_GROUP_MS = 1_000;

export function expandRange(label: string): string[] {
  const match = label.match(/^(.*?)\[(!)?(\d+)-(\d+)](.*)$/);
  if (!match) {
    return [label.trim()];
  }
  const [, before, hideRange, fromText, toText, after] = match;
  const from = Number(fromText);
  const to = Number(toText);
  if (to < from || to - from >= 50) {
    return [label.trim()];
  }
  const names: string[] = [];
  for (let n = from; n <= to; n++) {
    if (hideRange === '!') {
      names.push(`${before}${after}`.trim());
    } else {
      names.push(`${before}${n}${after}`.trim());
    }
  }
  return names;
}

/** Why an image upload failed, in the server's words when it gave any, e.g. that the file is not a supported image. */
export function uploadFailure(what: string, error: unknown): string {
  let reason: string | undefined;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) {
      reason = 'the server cannot be reached';
    } else if (error.status === 413) {
      reason = 'the file is larger than 100 MB';
    } else if (typeof error.error?.message === 'string' && error.error.message) {
      reason = error.error.message;
    } else {
      reason = `the server answered ${error.status}`;
    }
  } else if (error instanceof Error && error.message) {
    reason = error.message;
  }
  return reason ? `Could not upload the ${what}: ${reason}` : `Could not upload the ${what}.`;
}
