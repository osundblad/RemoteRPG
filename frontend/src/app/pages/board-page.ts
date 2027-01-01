import { DifficultyRing, DifficultyRings, RingChoice, RingRequest } from '../board/difficulty-ring';
import { TurnNotice, TurnNoticeKind } from '../board/turn-notice';
import { SafetyCardNotices } from '../board/safety-card-notices';
import { SafetyCardService } from '../core/safety-cards';
import { controls, currentEntry, entryName, nextEntry } from '../core/combat';
import { CombatCommands } from '../core/commands/combat-commands';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  forwardRef,
  inject,
  linkedSignal,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LostTextNotices } from './board/lost-text-notices';
import { BoardCanvas, NoteHover } from '../board/board-canvas';
import { Icon } from '../ui/icon';
import { keepCardBelowTopRow, placeNoticesOverBoard } from './board/board-notice-area';
import { BoardHeader } from '../board/board-header';
import { BoardToolbar } from '../board/board-toolbar';
import { canSeeSheet } from '../board/panels/character-sheet-panel';
import { ConfirmDialog } from '../board/confirm-dialog';
import { ErrorBanner } from '../board/error-banner';
import { MapTabs } from '../board/map-tabs';
import { placementAreas } from '../board/placement-areas';
import { BoardHandouts } from '../board/board-handouts';
import { PastSessionsDialog } from '../board/past-sessions-dialog';
import { BoardNotes } from '../board/board-notes';
import { BoardSheetWindows } from '../board/board-sheet-windows';
import { SketchWindow } from '../board/sketch-window';
import { SketchOptionsDialog } from '../board/sketch-options-dialog';
import type { SketchOptions } from '../board/sketch-options';
import { BoardSiteNoticeAnnouncer, BoardSiteNotices } from '../board/board-site-notices';
import { SiteNotices } from '../core/site-notices';
import { JoinNotices, PcGiven } from '../board/join-notices';
import { CreatureClashDialog } from '../board/creature-clash-dialog';
import { CreatureSaving } from '../board/creature-saving';
import {
  dismissGettingStarted,
  GettingStarted,
  gettingStartedDismissed,
  WaitingPlayer,
} from '../board/getting-started';
import { GettingStartedMemory } from '../board/getting-started-memory';
import { mapIsEmpty } from '../core/board-state';
import { BoardTool, TOOL_INFO } from '../core/board-tools';
import { ToolSwitch } from '../core/tool-switch';
import type { ToolSection } from '../board/board-toolbar';
import { SidePanel } from '../board/panels/side-panel';
import { StateMenu } from '../board/state-menu';
import { ObjectMenu } from '../board/object-menu';
import { TokenMenu } from '../board/token-menu';
import { StatesTip } from '../board/states-tip';
import { HitPointFigure } from '../board/hit-point-figure';
import { apiError, errorText } from '../core/api-error';
import { BoardStore } from '../core/board.store';
import { HandoutReads } from '../core/handout-reads';
import { DISCORD_SETUP_QUERY, DiscordChannel } from '../core/discord-channel.service';
import { CampaignCommands } from '../core/commands/campaign-commands';
import { isHexes } from '../core/hexes';
import { Brush, FIRST_BRUSH } from '../travel/brush';
import { PictureThrough } from '../travel/paint-over';
import { MapCommands } from '../core/commands/map-commands';
import { NoteCommands } from '../core/commands/note-commands';
import { TableCommands } from '../core/commands/table-commands';
import { TokenCommands } from '../core/commands/token-commands';
import { TravelCommands } from '../core/commands/travel-commands';
import { HexCard } from '../travel/hex-card';
import { AddFromPartiesDialog } from '../travel/add-from-parties-dialog';
import { JourneyBar } from '../travel/journey-bar';
import { MetBar } from '../travel/met-bar';
import { SiteMovingBar } from '../travel/site-moving-bar';
import { SiteWindows } from '../travel/site-windows';
import { BoardJourney } from './board/board-journey';
import { BoardTravel } from './board/board-travel';
import { namesText as shortNames } from '../board/panels/add-token-panel';
import { WallCommands } from '../core/commands/wall-commands';
import {
  ImportableToken,
  MapInfo,
  NewTravelMap,
  NO_SIGNALS,
  Participant,
  Token,
} from '../core/models';
import { AuthService } from '../core/auth.service';
import { ConfirmService } from '../ui/confirm';
import { SettingsService } from '../core/settings.service';
import { PanelResizer } from '../ui/panel-resizer';
import { BoardActions } from './board/board-actions';
import { BoardCommands } from './board/board-commands';
import { BoardPlacing } from './board/board-placing';
import { BoardObjects } from './board/board-objects';
import { BoardGrid } from './board/board-grid';
import { BoardStairs } from './board/board-stairs';
import { StairsPopover } from '../board/stairs-popover';
import { WayChoice } from '../board/stairs-ways';
import { GridLineUp } from './board/grid-line-up';
import { BoardTokens, importableTokens } from './board/board-tokens';
import { BoardMapFiles } from './board/board-map-files';
import { BoardFloors } from './board/board-floors';
import { BoardPausedMoves } from './board/board-paused-moves';
import { BoardFollowing } from './board/board-following';
import { ResourceNotices } from './board/resource-notices';
import { TimeNotices } from './board/time-notices';
import { BoardMenus } from './board/board-menus';
import { BoardPreview } from './board/board-preview';
import { BoardSelection } from './board/board-selection';
import { BoardShortcuts } from './board/board-shortcuts';
import { BoardTools } from './board/board-tools';
import { BoardUndo } from './board/board-undo';
import { ClockStrip } from '../board/clock-strip';
import { BoardView } from './board/board-view';
import type { BoardBox, Rect } from '../board/rect';
import { PanelLayout } from './board/panel-layout';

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

/** What decides the PC/NPC whose sheet the tools panel shows (see {@link pinnedSheetToken}). */
interface SheetSource {
  selected: Token | null;
  tokens: readonly Token[];
  isGm: boolean;
  selfId: string | null | undefined;
}

/**
 * The game screen. Wires the board components to the store; contains no markup of its own beyond the layout. It is
 * the composition root of the services under pages/board, which it provides to the panels: the selection, the undo
 * history, the board commands and {@link BoardActions}, what the panels do.
 */
@Component({
  selector: 'app-board-page',
  imports: [
    SketchWindow,
    SketchOptionsDialog,
    BoardHeader,
    GettingStarted,
    JoinNotices,
    CreatureClashDialog,
    TurnNotice,
    SafetyCardNotices,
    BoardSiteNotices,
    BoardSiteNoticeAnnouncer,
    ClockStrip,
    ErrorBanner,
    MapTabs,
    BoardToolbar,
    BoardCanvas,
    HexCard,
    JourneyBar,
    MetBar,
    SiteMovingBar,
    SiteWindows,
    StairsPopover,
    SidePanel,
    ConfirmDialog,
    BoardHandouts,
    PastSessionsDialog,
    AddFromPartiesDialog,
    BoardNotes,
    BoardSheetWindows,
    StateMenu,
    DifficultyRing,
    ObjectMenu,
    TokenMenu,
    StatesTip,
    HitPointFigure,
    PanelResizer,
    RouterLink,
    Icon,
  ],
  providers: [
    BoardSelection,
    BoardUndo,
    BoardPlacing,
    BoardCommands,
    BoardObjects,
    BoardTokens,
    BoardGrid,
    GridLineUp,
    BoardStairs,
    BoardTravel,
    BoardJourney,
    BoardMapFiles,
    BoardActions,
    BoardPreview,
    BoardFloors,
    BoardPausedMoves,
    { provide: BoardView, useExisting: forwardRef(() => BoardPage) },
  ],
  host: {
    '(document:keydown)': 'shortcuts.onKeydown($event)',
    '(document:keyup)': 'shortcuts.onKeyup($event)',
    '(window:blur)': 'shortcuts.releaseHeldKeys()',
  },
  template: `
    <app-board-header
      [sessionName]="store.board()?.sessionName ?? store.me()?.sessionName ?? ''"
      [displayName]="store.me()?.displayName ?? ''"
      [isGm]="store.isGm()"
      [serverAdmin]="auth.isAdmin()"
      [approved]="auth.canHost()"
      [participants]="store.board()?.participants ?? []"
      [selfId]="store.me()?.participantId ?? null"
      [signals]="store.board()?.signals ?? noSignals"
      [offer]="store.board()?.offer ?? null"
      [safetyCard]="store.board()?.settings?.safetyCard !== false"
      [time]="store.campaign()?.settings?.time ?? null"
      [settings]="store.board()?.settings ?? null"
      [joinCode]="store.board()?.joinCode ?? null"
      [connection]="store.connection()"
      [saving]="store.saving()"
      [tool]="tools.toolShown()"
      [toolColor]="tools.toolColor()"
      [toolSnap]="tools.toolSnap()"
      [gridShape]="actions.gridShape()"
      [viewAsPlayers]="store.viewAsPlayers()"
      (viewAsPlayersChange)="store.setViewAsPlayers($event)"
      (renamed)="renameCampaign($event)"
      [asPlayer]="!!store.me()?.asPlayer"
      (newJoinCode)="newJoinCode()"
      (backToGm)="enterAs(false)"
      [guest]="isGuest()"
      (goHome)="goHome()"
      (forgetMe)="forgetMe()"
      (openAdmin)="router.navigate(['/admin'])"
      (openGenerator)="router.navigate(['/generator'])"
      (openSettings)="router.navigate(['/settings'])"
      (openCampaign)="router.navigate(['/campaign'])"
    />

    @if (store.viewAsPlayers()) {
      <div class="player-view" role="status">
        Player view: the board as the players see it.
        @if (store.activeMap()?.revealed === false) {
          This map is hidden from them; this is how it would look.
        }
      </div>
    }

    @if (store.seesAsGm() || (store.board()?.maps?.length ?? 0) > 1) {
      <app-map-tabs
        [maps]="store.board()?.maps ?? []"
        [activeId]="store.activeMap()?.id ?? null"
        [isGm]="store.seesAsGm()"
        [pinged]="following.pingedMaps()"
        (selected)="store.selectMap($event)"
        (revealedChange)="mapCommands.setMapRevealed($event.id, $event.revealed)"
        (added)="mapCommands.addMap()"
        [mayTravel]="toolSwitch.has('TRAVEL')"
        (travelAdded)="addTravelMap($event.name, $event.travel)"
        [importing]="mapFiles.importing()"
        (importMap)="mapFiles.importMap($event)"
        (importVtt)="mapFiles.importVttAsNewMap($event.file, $event.options)"
        (renamed)="mapCommands.renameMap($event.id, $event.name)"
        (reordered)="mapCommands.reorderMaps($event)"
        (removeRequested)="mapToDelete.set($event)"
      />
    }

    <div
      class="body"
      #boardBody
      [class.previewing]="store.viewAsPlayers()"
      [style.--toolbar-width.px]="layout.toolbarWidth()"
      [style.--side-panel-width.px]="layout.sidePanelWidth()"
      [style.--cover-left.px]="layout.coverLeft()"
      [style.--cover-right.px]="layout.coverRight()"
    >
      <app-board-toolbar
        [isGm]="store.seesAsGm()"
        [canDraw]="tools.canDraw()"
        [fogEnabled]="store.activeMap()?.fogEnabled ?? false"
        [autoRecalculateFog]="store.activeMap()?.autoRecalculateFog ?? false"
        [hasWalls]="!!store.activeMap()?.walls?.length"
        (recalculateFog)="wallCommands.recalculateFog()"
        [travelShape]="travelShape()"
        [overPicture]="!!travel.travel()?.picture"
        [journeyMap]="journey.journeyMap()?.name ?? null"
        (backToJourney)="journey.backToJourney()"
        [mayAddFromParties]="journey.mayAddHere()"
        (addFromParties)="addingFromParties.set(true)"
        [shownToPlayers]="store.activeMap()?.revealed ?? true"
        [(landBrush)]="landBrush"
        [(tool)]="tools.tool"
        [(penColor)]="tools.penColor"
        [(penWidth)]="tools.penWidth"
        [maxPenWidth]="settings.maxPenWidth()"
        [presetColors]="settings.paletteColors()"
        [(wallColor)]="tools.wallColor"
        [(wallThickness)]="tools.wallThickness"
        [(wallCap)]="tools.wallCap"
        [selectedWalls]="tools.selectedWalls()"
        (wallsStyled)="commands.styleWalls(tools.selectedWalls(), $event)"
        [selectedStrokes]="tools.selectedStrokes()"
        (strokesStyled)="commands.styleStrokes(tools.selectedStrokes(), $event)"
        [wallPresetColors]="settings.wallPaletteColors()"
        [hasDrawings]="tools.hasDrawings()"
        [hasPlayerDrawings]="tools.hasPlayerDrawings()"
        [hasMyDrawings]="tools.hasMyDrawings()"
        (clearMyDrawings)="tools.confirmClear.set('mine')"
        (clearPlayerDrawings)="tools.confirmClear.set('players')"
        (clearAllDrawings)="tools.confirmClear.set('all')"
        (fitView)="canvas().resetView()"
        [tokenSnap]="tools.tokenSnap()"
        [gridShape]="actions.gridShape()"
        [pingOnHold]="settings.pingOnHold()"
        [sheetToken]="pinnedToken()"
        [board]="store.campaign()"
        [notes]="store.activeMap()?.notes ?? []"
        (noteOpened)="notes()?.open($event)"
        (noteRevealChange)="notes()?.setRevealed($event.id, $event.revealed)"
        (noteDeleteRequested)="notes()?.delete($event)"
        [handouts]="store.board()?.handouts ?? []"
        [unreadHandouts]="handoutReads.unread()"
        [unsavedIds]="store.unsavedIds()"
        (handoutOpened)="handouts()?.open($event)"
        (handoutAdded)="handouts()?.add()"
        (handoutRevealChange)="handouts()?.setRevealed($event.id, $event.revealed)"
        (handoutOpenForPlayers)="handouts()?.openForPlayers($event)"
        (handoutDeleteRequested)="handouts()?.delete($event)"
      >
        <app-panel-resizer
          side="left"
          label="Resize the tools panel"
          [(width)]="layout.toolbarWidth"
          [min]="layout.widths.toolbar.min"
          [max]="layout.widths.toolbar.max"
          [defaultWidth]="layout.widths.toolbar.default"
        />
      </app-board-toolbar>

      <app-board-canvas
        [attr.title]="noteTooltip()"
        [covered]="layout.covered()"
        [map]="preview.canvasMap()"
        [loading]="!store.board()"
        [settings]="canvasSettings()"
        [me]="store.viewer()"
        [imageUrl]="actions.imageUrl"
        [tool]="toolInHand()"
        [penColor]="tools.penColor()"
        [penWidth]="tools.penWidth()"
        [wallColor]="tools.wallColor()"
        [wallThickness]="tools.wallThickness()"
        [wallCap]="tools.wallCap()"
        [landBrush]="landBrush()"
        (landPainted)="undo.paintLand($event.mapId, $event.hexes)"
        (landPickedUp)="landBrush.set($event)"
        (hexesExplored)="travel.explore($event.mapId, $event.hexes, $event.explored)"
        (sitePlaced)="travel.placeSite($event.hex, $event.place)"
        (siteMoved)="travel.moveSite($event.id, $event.hex, $event.place)"
        (siteRemoved)="travel.deleteSite($event)"
        [landShare]="landShare()"
        [pickedHex]="travel.pickedHex()"
        [selectedPartyId]="travel.severalParties() ? (travel.party()?.id ?? null) : null"
        [ways]="journey.ways()"
        (hexPicked)="travel.pickHex($event)"
        (hexOpened)="travel.openHex($event)"
        [selectedWalls]="tools.selectedWallIdsShown()"
        [selectedStrokes]="tools.selectedStrokeIdsShown()"
        (strokeSelected)="tools.selectStroke($event.id, $event.add)"
        (strokesBoxed)="tools.selectStrokes($event.ids, $event.add)"
        (strokesMoved)="commands.moveStrokes($event.ids, $event.dx, $event.dy)"
        (wallSelected)="tools.selectWall($event.id, $event.add)"
        (wallsBoxed)="tools.selectWalls($event.ids, $event.add)"
        (wallsMoved)="commands.moveWalls($event.ids, $event.dx, $event.dy)"
        [eraseColors]="settings.eraseColors()"
        [pingOnHold]="settings.pingOnHold()"
        [fadedNameOpacity]="settings.fadedNameOpacity()"
        [moveDistances]="settings.moveDistances()"
        [wallsStopMyDrags]="settings.wallsStopMyDrags()"
        [selectedTokenId]="selection.selectedId()"
        [selectedObjectId]="selection.selectedObjectId()"
        [selectedObjectIds]="selection.selectedObjectIds()"
        (tokenSelected)="selection.selectToken($event)"
        (objectSelected)="selection.selectObject($event)"
        (objectToggled)="selection.toggleObject($event)"
        (objectsBoxed)="selection.selectObjects($event.ids, $event.add)"
        (tokenMoved)="preview.isPreview($event) ? preview.move($event) : tokens.moveToken($event)"
        (tokenReleased)="stairs.released($event)"
        [stairsInHand]="stairsInHand()"
        (stairsPlaced)="stairs.place($event)"
        (stairsHovered)="noteTooltip.set(stairs.tipOf($event))"
        (objectMoved)="objects.moveObject($event)"
        (objectsMoved)="objects.moveObjects($event)"
        (strokeDrawn)="commands.addStroke($event)"
        (strokeErased)="commands.eraseStroke($event)"
        (strokePartsErased)="commands.eraseAlong($event)"
        (wallDrawn)="
          commands.addWall($event, tools.wallColor(), tools.wallThickness(), tools.wallCap())
        "
        (wallsDrawn)="
          commands.addWalls(
            $event.kind,
            $event.segments,
            tools.wallColor(),
            tools.wallThickness(),
            tools.wallCap()
          )
        "
        (doorToggled)="wallCommands.toggleDoor($event)"
        (secretRevealed)="wallCommands.revealSecretDoor($event)"
        (secretHidden)="wallCommands.hideSecretDoor($event)"
        (wallErased)="commands.eraseWall($event)"
        (wallPieceErased)="commands.eraseWallPiece($event.id, $event.x, $event.y)"
        (wallPartsErased)="commands.eraseWallParts($event)"
        (eraserChanged)="tools.eraserInEffect.set($event)"
        [selectedFloorId]="floors.selectedId()"
        (floorDrawn)="floors.lay($event)"
        (floorSelected)="floors.select($event)"
        (floorChanged)="floors.reshape($event.id, $event.points)"
        (floorRefused)="floors.refusal.set($event)"
        (notePlaced)="placeNote($event)"
        (pointPicked)="lineUp.pick($event)"
        (noteMoved)="commands.moveNote($event)"
        (noteOpened)="notes()?.open($event)"
        (noteHovered)="hoverNote($event)"
        (pinged)="tableCommands.ping($event.x, $event.y, $event.pull)"
        [measureColor]="following.myColor()"
        [measuresPrivate]="store.isGm()"
        [othersDrags]="store.othersDrags()"
        (measured)="tableCommands.measure($event.mapId, $event.line, $event.ended, $event.shown)"
        (templated)="
          tableCommands.template($event.mapId, $event.placed, $event.ended, $event.shown)
        "
        (templateCleared)="
          tableCommands.clearTemplate($event.mapId, $event.participantId, $event.shown)
        "
        [placementAreas]="editedAreas()"
        (placementAreaChanged)="placing.setPlacementArea($event.kind, $event.area)"
        [campaignStates]="store.board()?.states ?? []"
        [showStateTurns]="menus.showStateTurns()"
        [totalHpShown]="menus.totalHpShown()"
        (tokenHovered)="menus.tokenHover.set($event)"
        (statesRequested)="menus.openStates($event.tokenId, $event.clientX, $event.clientY)"
        (hitPointsRequested)="menus.openHitPoints($event.tokenId, $event.clientX, $event.clientY)"
        (movesPaused)="pausedMoves.pressed()"
        (objectMenuRequested)="
          menus.openObjectMenu($event.objectId, $event.clientX, $event.clientY)
        "
        (tokenMenuRequested)="menus.openTokenMenu($event.tokenId, $event.clientX, $event.clientY)"
      >
        @if (
          safety.cards().length ||
          store.stayingError() ||
          (store.isGm() && discord.stoppedNotice()) ||
          (store.isGm() && store.newPlayers().length) ||
          turnNotice() ||
          journey.underWay() ||
          metShown() ||
          travel.placing() ||
          siteNotices.onBoard().length
        ) {
          <!--
            At the top of the part of the board in sight, what must be dealt with: a safety card first, what went
            wrong, Discord posts that stopped, who joined, a player's turn or the party's journey, and last what
            the admins tell everybody, so that End turn and Halt do not move when that comes. The notices of what
            was just done come below it (see ui/notices).
          -->
          <div class="board-top" #boardTop>
            <app-safety-card-notices />
            @if (store.stayingError(); as message) {
              <app-error-banner [message]="message" (dismissed)="store.dismissStayingError()" />
            }
            @if (store.isGm() && discord.stoppedNotice()) {
              <div class="board-notice floating discord-stopped" role="alert">
                <app-icon name="warning" [size]="16" />
                Discord posts stopped: the channel's webhook was deleted in Discord.
                <a
                  routerLink="/campaign"
                  [queryParams]="discordSetupQuery"
                  title="Make a new webhook in Discord and connect it, on the Campaign page"
                  >Connect a new webhook</a
                >
                <button
                  type="button"
                  class="small"
                  aria-label="Dismiss"
                  title="Dismiss"
                  (click)="discord.dismissStopped()"
                >
                  <app-icon name="close" [size]="14" />
                </button>
              </div>
            }
            @if (store.isGm() && store.newPlayers().length) {
              <app-join-notices
                [players]="store.newPlayers()"
                [freePcs]="freePcs()"
                (pcGiven)="givePc($event)"
                (newPcFor)="newPcFor($event)"
                (dismissed)="store.forgetNewPlayer($event)"
              />
            }
            @if (turnNotice(); as notice) {
              <app-turn-notice
                [kind]="notice.kind"
                [name]="notice.name"
                [paused]="pausedMoves.paused()"
                (endTurn)="combatCommands.next(notice.entryId)"
              />
            }
            @if (journey.underWay()) {
              <app-journey-bar />
            }
            @if (metShown()) {
              <app-met-bar />
            }
            <app-site-moving-bar />
            <app-board-site-notices />
          </div>
        }
        <app-board-site-notice-announcer />
        <app-hex-card [view]="canvas().shownView()" [covered]="layout.covered()" />
        <app-stairs-popover
          [offer]="stairs.offer()"
          [view]="canvas().shownView()"
          [covered]="layout.covered()"
          (taken)="takeStairs($event)"
          (closed)="stairs.close()"
        />
        <!-- The clocks on the board, at the bottom left of the part of it in sight. -->
        <app-clock-strip
          class="clock-strip"
          [clocks]="store.campaign()?.clocks ?? []"
          [isGm]="store.isGm()"
          (opened)="toolbar()?.showClock($event)"
        />
        @if (showGettingStarted()) {
          <app-getting-started
            [clearTop]="gettingStartedTop()"
            [mapReady]="activeMapReady()"
            [invited]="playersJoined()"
            [hasPcs]="campaignHasPcs()"
            [hasNpcs]="campaignHasNpcs()"
            [waitingPlayers]="playersWithoutPc()"
            [wallsOnMap]="(store.activeMap()?.walls?.length ?? 0) > 0"
            [fogOn]="store.activeMap()?.fogEnabled ?? false"
            [hasNotesOrHandouts]="campaignHasNotesOrHandouts()"
            [tools]="toolSwitch.tools()"
            [peopleOpen]="header()?.peopleShown() ?? false"
            (mapSection)="sidePanel()?.showBackground()"
            (fogSection)="sidePanel()?.showFog()"
            (openTool)="openTool($event)"
            (playerView)="store.setViewAsPlayers(true)"
            (addPc)="sidePanel()?.newPc()"
            (addNpc)="sidePanel()?.newNpc()"
            (people)="header()?.togglePeopleFromCard()"
            (pcsSection)="sidePanel()?.showSection('Tokens')"
            (closed)="gettingStartedClosed.set(true)"
            (dismissed)="dismissGettingStarted()"
          />
        }
      </app-board-canvas>

      <app-side-panel
        [board]="store.campaign()"
        [map]="preview.shownMap()"
        [me]="store.viewer()"
        [previewing]="store.isGm() && !store.seesAsGm()"
        [selectedToken]="selection.selectedToken()"
        [selectedObject]="selection.selectedObject()"
        [importable]="importableTokens()"
        [sheets]="store.sheets()"
        [rolls]="store.rolls()"
        [liveRolls]="store.liveRolls()"
        (pastSessionsRequested)="pastSessionsOpen.set(true)"
      >
        <app-panel-resizer
          side="right"
          label="Resize the side panel"
          [(width)]="layout.sidePanelWidth"
          [min]="layout.widths.sidePanel.min"
          [max]="layout.widths.sidePanel.max"
          [defaultWidth]="layout.widths.sidePanel.default"
        />
      </app-side-panel>
    </div>

    @if (menus.statesMenuToken(); as token) {
      <app-state-menu
        [states]="store.board()?.states ?? []"
        [tokenStates]="menus.statesMenuStates()"
        [tokenLabel]="token.label"
        [x]="menus.statesMenu()!.x"
        [y]="menus.statesMenu()!.y"
        [turnsAvailable]="!!store.activeMap()?.turnsEnabled"
        [turnOf]="menus.statesMenuTurnOf()"
        (changed)="menus.setTokenState(token.id, $event)"
        (closed)="menus.statesMenu.set(null)"
      />
    }

    @if (rings.open(); as ring) {
      <app-difficulty-ring
        [difficulties]="rings.difficulties()"
        [takesMod]="rings.takesMod()"
        [label]="ring.label"
        [x]="ring.x"
        [y]="ring.y"
        (chosen)="rollChosen(ring, $event)"
        (closed)="rings.close()"
      />
    }

    @if (menus.objectMenuTarget(); as target) {
      <app-object-menu
        [objectLabel]="target.label"
        [count]="target.group.length"
        [atFront]="target.atFront"
        [atBack]="target.atBack"
        [revealed]="target.object.revealed"
        [locked]="target.object.locked"
        [x]="menus.objectMenu()!.x"
        [y]="menus.objectMenu()!.y"
        (chosen)="menus.objectMenuChosen($event)"
        (closed)="menus.objectMenu.set(null)"
      />
    }

    <app-creature-clash-dialog />

    @if (menus.tokenMenuToken(); as token) {
      <app-token-menu
        [tokenLabel]="token.label"
        [revealed]="token.revealed"
        [x]="menus.tokenMenu()!.x"
        [y]="menus.tokenMenu()!.y"
        (chosen)="menus.tokenMenuChosen($event)"
        (closed)="menus.tokenMenu.set(null)"
      />
    }

    @if (menus.hitPointsToken(); as token) {
      <app-hit-point-figure
        [tokenId]="token.id"
        [label]="token.label"
        [x]="menus.hitPointsAt()!.x"
        [y]="menus.hitPointsAt()!.y"
        (closed)="menus.hitPointsAt.set(null)"
      />
    }

    @if (menus.hoverTip(); as tip) {
      <app-states-tip
        [states]="tip.states"
        [weapons]="tip.weapons"
        [wounds]="tip.wounds"
        [resources]="tip.resources"
        [label]="tip.label"
        [owner]="tip.owner"
        [height]="tip.height"
        [light]="tip.light"
        [anchor]="tip.anchor"
      />
    }

    <app-board-notes
      [notes]="store.activeMap()?.notes ?? []"
      [mapId]="store.activeMapId()"
      [isGm]="store.seesAsGm()"
      (deleted)="undo.deleted($event.undoId, $event.label + ' deleted', $event.again)"
    />

    <app-site-windows />

    <app-board-handouts
      [handouts]="store.board()?.handouts ?? []"
      [isGm]="store.seesAsGm()"
      [participants]="store.board()?.participants ?? []"
      [covered]="layout.covered()"
      (deleted)="undo.deletedOffMap($event.undoId, $event.label + ' deleted', $event.again)"
    />

    <app-board-sheet-windows [tokens]="sheetTokens()" [campaign]="store.board()" />

    @if (pastSessionsOpen() && store.me(); as me) {
      <app-past-sessions-dialog
        [sessionId]="me.sessionId"
        [campaignName]="store.board()?.sessionName ?? me.sessionName"
        [isGm]="store.isGm()"
        (closed)="pastSessionsOpen.set(false)"
        (recapRequested)="pastSessionsOpen.set(false); handouts()?.addRecap($event)"
        (recapOpened)="pastSessionsOpen.set(false); handouts()?.open($event)"
      />
    }

    @if (sketch(); as sketched) {
      <app-sketch-window
        [picture]="sketched.picture"
        [name]="sketched.name"
        (closed)="sketch.set(null)"
        (optionsRequested)="sketchOptionsOpen.set(true)"
      />
    }
    @if (sketchOptionsOpen()) {
      <app-sketch-options-dialog
        (drawn)="drawPicture($event)"
        (canceled)="sketchOptionsOpen.set(false)"
      />
    }

    @if (addingFromParties() && journey.mayAddHere()) {
      <app-add-from-parties-dialog
        [mapId]="store.activeMapId()!"
        (closed)="addingFromParties.set(false)"
      />
    }

    <app-confirm-dialog
      [open]="tools.confirmClear() !== null"
      [heading]="tools.clearTexts().heading"
      [message]="tools.clearTexts().message"
      [confirmLabel]="tools.clearTexts().confirm"
      (confirmed)="tools.clearDrawings()"
      (canceled)="tools.confirmClear.set(null)"
    />

    <app-confirm-dialog
      [open]="mapToDelete() !== null"
      heading="Delete map?"
      [message]="
        'Map ' +
        (mapToDelete()?.name ?? '') +
        ' and everything on it will be deleted' +
        onlyInParties() +
        '. This cannot be undone.'
      "
      confirmLabel="Delete map"
      (confirmed)="deleteMap()"
      (canceled)="mapToDelete.set(null)"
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
      (canceled)="participantToRemove.set(null)"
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

    /*
     * The panels lie over the board (see their styles), each with its resize handle on its inner edge, over the board
     * too; the page counts it in what they cover.
     */
    app-panel-resizer {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 5px;
    }
    app-board-toolbar app-panel-resizer {
      left: 100%;
    }
    app-side-panel app-panel-resizer {
      right: 100%;
    }

    .player-view {
      text-align: center;
      padding: var(--space-xs) var(--space-lg);
      background: var(--warning);
      color: #000;
      font-size: var(--text-sm);
    }

    /*
     * At the top of the board, in the middle of the part the panels leave in sight: a message that something went wrong,
     * laid over the board so nothing moves for it, and the GM's notices of players who joined.
     */
    .board-top {
      position: absolute;
      top: var(--space-md);
      left: calc(
        var(--cover-left, 0px) + (100% - var(--cover-left, 0px) - var(--cover-right, 0px)) / 2
      );
      transform: translateX(-50%);
      z-index: var(--z-board-notice);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-sm);
      width: max-content;
      max-width: calc(
        100% - var(--cover-left, 0px) - var(--cover-right, 0px) - 2 * var(--space-md)
      );
    }

    /* The clocks on the board: at the bottom left of the part of it the panels leave in sight. */
    .clock-strip {
      position: absolute;
      bottom: var(--space-md);
      left: calc(var(--cover-left, 0px) + var(--space-md));
      z-index: var(--z-board-notice);
    }

    /* Discord posts stopped: a warning that waits for the GM, marked by its icon as well as its color. */
    .discord-stopped {
      background: var(--warning-bg);
      border-color: var(--warning);
    }
    .discord-stopped app-icon {
      flex: none;
      color: var(--warning);
    }

    /* The player view: framed in the color of its strip above the board. */
    .body.previewing {
      border: 3px solid var(--warning);
      border-top: none;
    }
  `,
})
export class BoardPage implements BoardView {
  protected readonly store = inject(BoardStore);
  /** What the admins tell everybody: those for the board stand last in the row at its top. */
  protected readonly siteNotices = inject(SiteNotices);
  protected readonly campaignCommands = inject(CampaignCommands);
  protected readonly mapCommands = inject(MapCommands);
  protected readonly noteCommands = inject(NoteCommands);
  protected readonly tableCommands = inject(TableCommands);
  protected readonly tokenCommands = inject(TokenCommands);
  protected readonly wallCommands = inject(WallCommands);
  protected readonly settings = inject(SettingsService);
  protected readonly auth = inject(AuthService);
  private readonly confirm = inject(ConfirmService);
  protected readonly router = inject(Router);
  protected readonly canvas = viewChild.required(BoardCanvas);
  protected readonly toolbar = viewChild(BoardToolbar);
  protected readonly mapTabs = viewChild(MapTabs);
  /** The note windows, and deleting a note from the list. */
  protected readonly notes = viewChild(BoardNotes);
  protected readonly handouts = viewChild(BoardHandouts);
  protected readonly handoutReads = inject(HandoutReads);
  /** GM: the campaign's Discord channel, for the People box's Announce and the notice that posting stopped. */
  protected readonly discord = inject(DiscordChannel);
  /** Nobody away and no hands up, before the board says otherwise. */
  protected readonly noSignals = NO_SIGNALS;
  /** The safety cards, which this page shows first in its top row (the other pages show them on their own). */
  protected readonly safety = inject(SafetyCardService);
  protected readonly discordSetupQuery = DISCORD_SETUP_QUERY;
  /** Save to library (GM): its dialog and its notice. */
  protected readonly creatureSaving = inject(CreatureSaving);
  protected readonly sidePanel = viewChild(SidePanel);
  protected readonly header = viewChild(BoardHeader);

  protected readonly selection = inject(BoardSelection);
  protected readonly undo = inject(BoardUndo);
  protected readonly commands = inject(BoardCommands);
  protected readonly placing = inject(BoardPlacing);
  protected readonly objects = inject(BoardObjects);
  protected readonly tokens = inject(BoardTokens);
  protected readonly mapFiles = inject(BoardMapFiles);
  /** The GM's floors: the next one, and the one selected. */
  protected readonly floors = inject(BoardFloors);
  /** The player view's preview PC, and the board as it sees it. */
  protected readonly preview = inject(BoardPreview);
  protected readonly actions = inject(BoardActions);
  protected readonly pausedMoves = inject(BoardPausedMoves);
  /** GM: Line up the grid..., which takes the board's clicks while it waits for them. */
  protected readonly lineUp = inject(GridLineUp);
  /** Stairs: the buttons beside a PC or NPC on them, and the GM's + Stairs tool. */
  protected readonly stairs = inject(BoardStairs);
  /** The travel map shown: the hex picked, the party and the sites. */
  protected readonly travel = inject(BoardTravel);
  protected readonly journey = inject(BoardJourney);
  /** GM: whether the dialog that adds those of the parties to the map shown is open; it closes with the map and the view. */
  protected readonly addingFromParties = linkedSignal({
    source: () => [this.store.activeMapId(), this.store.viewAsPlayers()],
    computation: () => false,
  });
  /** Whether what is met on the way is shown: not in the player view, which others at the table may be looking at. */
  protected readonly metShown = computed(
    () => this.journey.met() !== null && this.store.seesAsGm(),
  );
  /** The PCs and NPCs whose sheets open in windows: those on the map shown, on a travel map those in its parties. */
  protected readonly sheetTokens = computed(() =>
    this.store.activeMap()?.travel
      ? this.travel.ownPeople()
      : (this.store.activeMap()?.tokens ?? []),
  );
  /** The tool the board has: the one in hand, or what a panel has it wait for clicks for. */
  protected readonly toolInHand = computed(() =>
    this.lineUp.picking()
      ? 'line-up'
      : this.stairs.inHand()
        ? 'stairs'
        : this.travel.placing()
          ? 'site'
          : this.tools.tool(),
  );
  /** The + Stairs tool as the board shows it: where the foot was clicked. */
  protected readonly stairsInHand = computed(() => {
    const inHand = this.stairs.inHand();
    return inHand && { foot: inHand.foot?.at ?? null };
  });
  /** The ring of difficulties a right-click on a test of a sheet opens. */
  protected readonly rings = inject(DifficultyRings);
  /** The panels' widths, and keeping one panel open at a time on a narrow screen. */
  protected readonly layout = new PanelLayout(this.toolbar, this.sidePanel);
  private readonly boardBody = viewChild<ElementRef<HTMLElement>>('boardBody');
  private readonly boardTop = viewChild<ElementRef<HTMLElement>>('boardTop');
  private readonly gettingStartedCard = viewChild(GettingStarted, { read: ElementRef });
  /** The getting-started card's top while the notices at the top of the board would cover it (see the card). */
  protected readonly gettingStartedTop = keepCardBelowTopRow(
    this.gettingStartedCard,
    this.boardTop,
  );
  protected readonly tools = new BoardTools();
  protected readonly menus = new BoardMenus();
  private readonly travelCommands = inject(TravelCommands);
  /** GM: what the land of a travel map is painted with. */
  protected readonly landBrush = signal<Brush>(FIRST_BRUSH);
  /** The shape of the hexes of the travel map shown; null for another map. */
  protected readonly travelShape = computed(() => {
    const map = this.store.activeMap();
    return map?.travel && isHexes(map.gridShape) ? map.gridShape : null;
  });
  private readonly pictureThrough = inject(PictureThrough);
  /** Whether the Paint section is open. */
  private readonly painting = computed(() => this.toolbar()?.dock.shown() === 'Paint');
  /**
   * How strong the land painted shows over the picture it is painted over, up to 1: while the Paint section is open,
   * whatever is in hand, and while a site is put somewhere. Null at other times, when the picture is not shown.
   */
  protected readonly landShare = computed(() => {
    const shown = this.toolInHand() === 'land' || this.toolInHand() === 'site' || this.painting();
    return shown && this.travel.mayChange() && this.travel.travel()?.picture
      ? 1 - this.pictureThrough.percent() / 100
      : null;
  });
  /** A travel map was asked for here, and is to be painted once it is shown. */
  private paintsNext = false;
  /** Pings and the GM's view, as the others send them. */
  protected readonly following = new BoardFollowing(this.canvas);
  /** Notices to a player when someone else changed what their PCs have. */
  private readonly resourceNotices = new ResourceNotices();
  /** Notices of the in-game time's jumps and of the lights that burnt out. */
  private readonly timeNotices = new TimeNotices();
  protected readonly shortcuts = new BoardShortcuts({
    canvas: this.canvas,
    toolbar: this.toolbar,
    tool: this.tools.tool,
    landBrush: this.landBrush,
    canDraw: this.tools.canDraw,
    openPicture: () => this.openPicture(),
    wallSelection: this.tools,
    strokeSelection: this.tools,
  });

  /** The hand-drawn picture of the map shown in its window, and the map's name; null while there is none. */
  protected readonly sketch = signal<{ picture: Blob; name: string } | null>(null);
  /** Whether Past sessions is open: the campaign's earlier sessions, their rolls, fights and recaps. */
  protected readonly pastSessionsOpen = signal(false);
  /** Whether the dialog asking what the hand-drawn picture shows is open. */
  protected readonly sketchOptionsOpen = signal(false);

  /** The picture's shortcut: first asks what it shows (see {@link SketchOptionsDialog}). */
  private openPicture(): void {
    this.sketchOptionsOpen.set(true);
  }

  /**
   * Takes a hand-drawn picture of the part of the map in sight with {@code options} (see {@link BoardCanvas.sketch})
   * and shows it in its window, in place of one shown already.
   */
  protected drawPicture(options: SketchOptions): void {
    this.sketchOptionsOpen.set(false);
    const name = this.store.activeMap()?.name ?? 'Map';
    this.canvas()
      .sketch(options)
      ?.toBlob((picture) => picture && this.sketch.set({ picture, name }), 'image/png');
  }

  /** What the getting-started card remembers of the campaign in this browser (see GettingStartedMemory). */
  private readonly gettingStartedMemory = inject(GettingStartedMemory);
  /** Turns tools on for the campaign, for the getting-started card's Turn on buttons. */
  protected readonly toolSwitch = inject(ToolSwitch);
  /** Whether the GM has put the getting-started card away for good in this browser. */
  private readonly gettingStartedDismissed = signal(gettingStartedDismissed());
  /** Whether the GM has closed the getting-started card, until the board is opened again. */
  protected readonly gettingStartedClosed = signal(false);
  /**
   * The getting-started card: for the GM (not in the player view), each time the campaign's board is opened, whatever
   * is on its maps, until closed for this visit or put away for good in this browser; not once every step of the
   * campaign was done when the board was opened.
   */
  protected readonly showGettingStarted = computed(
    () =>
      this.store.seesAsGm() &&
      !this.gettingStartedClosed() &&
      !this.gettingStartedDismissed() &&
      !this.gettingStartedMemory.allSetWhenOpened() &&
      !!this.store.activeMap() &&
      !this.store.activeMap()?.travel, // its steps are for a map with PCs on it
  );
  /** Whether the campaign has a note on any map, or a handout: the card's Notes and handouts is done. */
  protected readonly campaignHasNotesOrHandouts = computed(() => {
    const board = this.store.board();
    return !!board?.handouts?.length || (board?.maps ?? []).some((m) => m.notes.length > 0);
  });
  /** Whether the map shown has something on it: the card's first step is done. */
  protected readonly activeMapReady = computed(() => {
    const map = this.store.activeMap();
    return !!map && !mapIsEmpty(map);
  });
  protected readonly playersJoined = computed(() =>
    (this.store.board()?.participants ?? []).some((p) => p.role === 'PLAYER'),
  );
  protected readonly campaignHasPcs = computed(() =>
    (this.store.board()?.maps ?? []).some((m) => m.tokens.some((t) => t.type === 'PC')),
  );
  protected readonly campaignHasNpcs = computed(() =>
    (this.store.board()?.maps ?? []).some((m) => m.tokens.some((t) => t.type === 'NPC')),
  );
  /** The players who have joined and control no PC on any map, named as Controlled by lists them. */
  protected readonly playersWithoutPc = computed((): WaitingPlayer[] => {
    const board = this.store.board();
    const owners = new Set(
      (board?.maps ?? []).flatMap((m) =>
        m.tokens.filter((t) => t.type === 'PC').map((t) => t.ownerParticipantId),
      ),
    );
    return (board?.participants ?? [])
      .filter((p) => p.role === 'PLAYER' && !owners.has(p.id))
      .map((p) => ({ id: p.id, name: p.displayName }));
  });

  /**
   * The getting-started card's Turn on or Open: the tool turned on for this campaign when it is off (never for the
   * GM's new campaigns), with a notice, and its section shown.
   */
  protected openTool(tool: BoardTool): void {
    if (!this.toolSwitch.has(tool)) {
      this.toolSwitch.needed([tool], 'this campaign');
    }
    this.toolbar()?.dock.show(TOOL_INFO[tool].label as ToolSection);
  }

  protected dismissGettingStarted(): void {
    dismissGettingStarted();
    this.gettingStartedDismissed.set(true);
  }

  /** GM: makes a travel map, which is then shown with the brush in hand. */
  protected addTravelMap(name: string, travel: NewTravelMap): void {
    this.paintsNext = true;
    this.travelCommands.addTravelMap(name, travel);
  }

  /** The title of the note under the pointer, shown as the board's tooltip; none once another map is shown. */
  protected readonly noteTooltip = linkedSignal<string | null, string | null>({
    source: this.store.activeMapId,
    computation: () => null,
  });

  /** The map waiting for the user to confirm its deletion. */
  protected readonly mapToDelete = signal<MapInfo | null>(null);

  /** The player waiting for the GM to confirm their removal. */
  protected readonly participantToRemove = signal<Participant | null>(null);

  /** What the PC/NPC whose sheet the tools panel shows follows: the selection, and who may see which sheet. */
  private readonly sheetSource = computed<SheetSource>(() => ({
    selected: this.selection.selectedToken(),
    tokens: this.store.activeMap()?.tokens ?? [],
    isGm: this.store.seesAsGm(),
    selfId: this.store.viewer()?.participantId,
  }));
  /**
   * The PC/NPC the tools panel's Sheet section shows: the last one selected whose sheet the viewer may see. Clearing
   * the selection or selecting another token leaves it; it stays even when its token is not on the map shown.
   */
  protected readonly pinnedToken = linkedSignal<SheetSource, Token | null>({
    source: this.sheetSource,
    computation: ({ selected, tokens, isGm, selfId }, previous) =>
      pinnedSheetToken(previous?.value ?? null, selected, tokens, isGm, selfId),
  });

  constructor() {
    new LostTextNotices({
      note: () => this.notes(),
      handout: () => this.handouts(),
      site: () => this.travel,
    });
    effect(() => {
      const painting = this.painting();
      untracked(() => {
        this.travel.painting.set(painting);
        if (painting) {
          this.travel.pickedHex.set(null);
        }
      });
    });
    // What a travel map opens on: a new one on Paint; one with the party on it on Travel where Paint was open last, for
    // play. Only as it is opened: Paint picked on it stays.
    let opened: string | null = null;
    effect(() => {
      const mapId = this.travelShape() && this.store.activeMapId();
      // The toolbar has Paint a moment after the travel map is shown.
      const paints = this.toolbar()?.dock.sections().includes('Paint');
      untracked(() => {
        if (!mapId) {
          opened = null;
          return;
        }
        if (!paints) {
          return;
        }
        if (this.paintsNext) {
          this.paintsNext = false;
          this.toolbar()?.showPaint();
        } else if (mapId !== opened && this.painting() && this.travel.party()?.hex != null) {
          this.toolbar()?.showTravel();
        }
        opened = mapId;
      });
    });
    // The getting-started card's memory follows the campaign shown, and notes the player view however it is opened,
    // also while the card is not shown (it is hidden in the player view).
    effect(() => {
      const sessionId = this.store.me()?.sessionId;
      if (sessionId) {
        untracked(() => this.gettingStartedMemory.open(sessionId));
      }
    });
    effect(() => {
      if (
        this.store.viewAsPlayers() &&
        !untracked(this.gettingStartedMemory.record).triedPlayerView
      ) {
        this.gettingStartedMemory.update({ triedPlayerView: true });
      }
    });
    placeNoticesOverBoard(this.boardBody, this.boardTop, this.layout.covered);
    effect(() => {
      // Another tool picked stops lining up the grid, and takes the place of + Stairs.
      this.tools.tool();
      untracked(() => {
        this.lineUp.cancel();
        this.stairs.close();
        this.stairs.setInHand(false);
        this.travel.placing.set(null);
        this.travel.pickedHex.set(null);
      });
    });
    // Both take the board's clicks: taking one in hand puts the other away.
    effect(() => {
      if (this.lineUp.state()) {
        untracked(() => this.stairs.setInHand(false));
      }
    });
    effect(() => {
      if (this.stairs.inHand()) {
        untracked(() => this.lineUp.cancel());
      }
    });
    this.safety.onBoard.set(true);
    inject(DestroyRef).onDestroy(() => this.safety.onBoard.set(false));
    void this.auth.load(); // for All campaigns in an admin's menu
    effect(() => {
      // GM: the campaign's Discord channel is loaded with the board (again in another campaign).
      const sessionId = this.store.me()?.sessionId;
      if (sessionId && this.store.isGm() && this.discord.settings() === null) {
        untracked(() => void this.discord.load().catch(() => undefined));
      }
    });
    effect(() => {
      const { selected } = this.sheetSource();
      const pinned = this.pinnedToken();
      untracked(() => {
        // A PC/NPC selected whose sheet the viewer may see brings up its sheet, its one home, when the tools panel
        // shows nothing else of use (Play, or nothing below a pinned Play) and selecting is set to bring up what is
        // selected. Below a pinned Play, Move and the fog buttons stay in view above the sheet.
        const section = this.toolbar()?.dock.shown() ?? null;
        const playOnly =
          section === 'Play' || (section === null && !!this.toolbar()?.dock.pinned());
        if (
          selected &&
          pinned?.id === selected.id &&
          playOnly &&
          this.settings.selectionFollow() === 'open'
        ) {
          this.toolbar()?.showSheet();
        }
      });
    });
  }

  // The page's view, as its services ask for it (see BoardView).

  viewCenter(): { x: number; y: number } {
    return this.canvas().viewCenter();
  }

  viewRect(): Rect | null {
    return this.canvas().viewRect();
  }

  centerOn(x: number, y: number): void {
    this.canvas().centerOn(x, y);
  }

  showSpot(mapId: string, x: number, y: number): void {
    this.store.selectMap(mapId);
    this.canvas().showView(mapId, x, y, this.canvas().getView()?.scale ?? 1);
  }

  busy(): boolean {
    return this.canvas().isBusy();
  }

  contentBounds(): BoardBox | null {
    return this.canvas().contentBounds();
  }

  pictureSize(): { width: number; height: number } | null {
    return this.canvas().pictureSize();
  }

  showSheet(): void {
    this.toolbar()?.showSheet();
  }

  showMapPanel(): void {
    this.sidePanel()?.showSection('Map');
  }

  confirmRemoval(participant: Participant): void {
    this.participantToRemove.set(participant);
  }

  /**
   * The rules the board applies to the viewer. The GM in the player view gets a player's controls, but may still
   * draw and move every PC (the GM owns none).
   */
  /**
   * The shown map's placement areas while the GM edits them (in the GM's own view, never the player view); null the
   * rest of the time.
   */
  protected readonly editedAreas = computed(() => {
    const map = this.store.activeMap();
    return map && this.placing.editingAreas() && this.store.seesAsGm() ? placementAreas(map) : null;
  });

  protected readonly canvasSettings = computed(() => {
    const settings = this.store.board()?.settings ?? null;
    return settings && this.store.viewAsPlayers()
      ? // The GM previewing still moves and draws; the top bar shows the players' rules as they are.
        { ...settings, playersDraw: true, playersMoveAnyPc: true, playersFrozen: false }
      : settings;
  });

  /** The shown map's PCs that nobody controls yet, offered to a player who just joined. */
  protected readonly combatCommands = inject(CombatCommands);

  /**
   * A player's notice of a fight on the shown map: their own turn, or that it comes next. The GM, who runs the tracker,
   * gets none, nor does the GM in the player view, who controls no PC.
   */
  protected readonly turnNotice = computed<{
    kind: TurnNoticeKind;
    name: string;
    entryId: string;
  } | null>(() => {
    const viewer = this.store.viewer();
    const map = this.store.activeMap();
    if (!viewer || viewer.role !== 'PLAYER' || !map?.combat) {
      return null;
    }
    for (const [kind, entry] of [
      ['turn', currentEntry(map.combat)],
      ['next', nextEntry(map.combat)],
    ] as const) {
      if (entry && controls(entry, map.tokens, viewer.participantId)) {
        return { kind, name: entryName(entry, map.tokens), entryId: entry.id };
      }
    }
    return null;
  });

  protected readonly freePcs = computed(() =>
    (this.store.activeMap()?.tokens ?? []).filter((t) => t.type === 'PC' && !t.ownerParticipantId),
  );

  /** GM: gives the PC to the player who just joined, which puts their notice away. */
  protected givePc(given: PcGiven): void {
    this.tokenCommands.assignOwner(given.tokenId, given.participantId);
    this.store.forgetNewPlayer(given.participantId);
  }

  /** GM: opens the new PC form with the player who just joined picked under Controlled by. */
  protected newPcFor(participantId: string): void {
    if (this.store.activeMap()?.travel) {
      // No PC stands on a travel map: it is made on the first other one.
      const place = this.store.board()?.maps.find((m) => !m.travel);
      if (place) {
        this.store.selectMap(place.id);
      }
    }
    this.sidePanel()?.newPc(participantId);
    this.store.forgetNewPlayer(participantId);
  }

  /** The GM dropped the note tool: create a note and open its editor straight away. */
  protected placeNote(pos: { x: number; y: number }): void {
    const id = crypto.randomUUID();
    this.noteCommands.addNote({ id, title: '', x: pos.x, y: pos.y });
    this.undo.added([{ of: 'note', id, x: pos.x, y: pos.y }]);
    this.notes()?.placed(id);
    // Go back to the move tool so the new note can be dragged or clicked right away.
    this.tools.tool.set('select');
  }

  /** Go up or Go down beside the PC or NPC. */
  protected takeStairs(choice: WayChoice): void {
    const token = this.stairs.offer()?.token;
    if (token) {
      this.stairs.take(token, choice);
    }
  }

  protected hoverNote(hover: NoteHover): void {
    if (!hover.noteId) {
      this.noteTooltip.set(null);
      return;
    }
    const note = this.store.activeMap()?.notes.find((n) => n.id === hover.noteId);
    this.noteTooltip.set(note?.title || 'Note');
  }

  /** What to say of those kept in the parties of the travel map to be deleted, and on no other map: they go with it. */
  protected readonly onlyInParties = computed(() => {
    const id = this.mapToDelete()?.id;
    const map = this.store.board()?.maps.find((m) => m.id === id);
    if (!map?.travel) {
      return '';
    }
    const others = (this.store.board()?.maps ?? []).filter((m) => m.id !== map.id);
    const elsewhere = new Set(others.flatMap((m) => m.tokens.map((t) => t.characterId)));
    const names = map.tokens.filter((t) => !elsewhere.has(t.characterId)).map((t) => t.label);
    return names.length
      ? `, with ${shortNames(names)}, who ${names.length > 1 ? 'are' : 'is'} only in its parties`
      : '';
  });

  protected deleteMap(): void {
    const map = this.mapToDelete();
    if (map) {
      this.mapCommands.removeMap(map.id);
    }
    this.mapToDelete.set(null);
  }

  protected removeParticipant(): void {
    const participant = this.participantToRemove();
    if (participant) {
      this.campaignCommands.removeParticipant(participant.id);
    }
    this.participantToRemove.set(null);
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
      await this.campaignCommands.renameCampaign(name);
    } catch (e) {
      this.store.showError(errorText(e, 'Could not rename the campaign.'));
    }
  }

  /** GM: a new join code; the old one and invite links with it stop working. */
  protected async newJoinCode(): Promise<void> {
    try {
      await this.campaignCommands.newJoinCode();
    } catch {
      this.store.showError('Could not make a new invitation code.');
    }
  }

  /** A GM who entered as a player goes back to running the game, or the other way round. */
  protected async enterAs(asPlayer: boolean): Promise<void> {
    try {
      await this.store.enterAs(asPlayer);
    } catch (e) {
      const later = apiError(e)?.status === 503;
      this.store.showError(
        asPlayer
          ? later
            ? "Can't enter as a player right now. Try again in a few minutes."
            : 'Could not enter as a player.'
          : later
            ? "Can't go back to being GM right now. Try again in a few minutes."
            : 'Could not go back to being GM.',
      );
    }
  }

  /** Whether the viewer is in the campaign as a guest, rather than signed in. */
  protected readonly isGuest = computed(() => {
    const id = this.store.me()?.participantId;
    const mine = this.store.board()?.participants.find((p) => p.id === id);
    return !!mine && !mine.account;
  });

  protected async goHome(): Promise<void> {
    this.store.goHome();
    await this.router.navigate(['/']);
  }

  /** Asks a guest first: only a rejoin link from the GM brings them back as themselves afterwards. */
  protected async forgetMe(): Promise<void> {
    const sure = await this.confirm.ask({
      heading: 'Forget you on this computer?',
      message:
        'The next person here can then not come back as you. You stay in the campaign, but to come back ' +
        'yourself you need your rejoin link, or a new one from the Game Master.',
      confirmLabel: 'Forget me',
    });
    if (!sure) {
      return;
    }
    await this.store.forgetMe();
    await this.router.navigate(['/']);
  }

  /** Rolls the test whose ring is open as hard as chosen there, and closes the ring. */
  protected rollChosen(ring: RingRequest, choice: RingChoice): void {
    this.rings.close();
    this.actions.sheetRoll(ring.tokenId, ring.kind, ring.name, choice.difficulty, choice.mod);
  }
}
