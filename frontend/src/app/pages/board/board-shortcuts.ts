import { inject, Signal, WritableSignal } from '@angular/core';
import { BoardCanvas } from '../../board/board-canvas';
import { BoardToolbar, ToolTabSection } from '../../board/board-toolbar';
import { ELEVATION_BIG_STEP, ELEVATION_STEP } from '../../board/elevation';
import { heldEraserFor } from '../../board/tool-buttons';
import { nextRotationStep } from '../../board/geometry';
import { arrowStep } from '../../board/grid-step';
import { Tool } from '../../board/pixi-board';
import { templateShapeOf } from '../../board/pixi/tools';
import { BoardCommands } from './board-commands';
import type { BoardTools } from './board-tools';
import { Brush } from '../../travel/brush';
import { isTyping } from '../../board/typing';
import { BoardStore } from '../../core/board.store';
import { gridSnap } from '../../board/grid-snap';
import { TableCommands } from '../../core/commands/table-commands';
import { TurnCommands } from '../../core/commands/turn-commands';
import { CombatCommands } from '../../core/commands/combat-commands';
import { controls, currentEntry } from '../../core/combat';
import { CombatEntry } from '../../core/models';
import { WallCommands } from '../../core/commands/wall-commands';
import { ActionId, SettingsService } from '../../core/settings.service';
import { anyModalOpen } from '../../ui/modal';
import { BoardPlacing } from './board-placing';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
import { BoardActions } from './board-actions';
import { GridLineUp } from './grid-line-up';
import { BoardFloors } from './board-floors';
import { BoardSelection } from './board-selection';
import { BoardStairs } from './board-stairs';
import { BoardTravel } from './board-travel';
import { mayHold } from './board-tools';
import { BoardUndo } from './board-undo';
import { ToolSwitch } from '../../core/tool-switch';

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

/** The shortcuts that do something on a travel map, besides the one for drawing, which takes up its brush. */
const TRAVEL_ACTIONS: readonly ActionId[] = ['move', 'ruler', 'fit', 'gmView', 'playerView'];

/** What the shortcuts work on: the board page's canvas, its tools panel and the tool in hand. */
export interface ShortcutTarget {
  readonly canvas: () => Pick<
    BoardCanvas,
    | 'resetView'
    | 'endWallChain'
    | 'finishFloor'
    | 'deleteFloorCorner'
    | 'isBusy'
    | 'setRotateHeld'
    | 'pointerOnBoard'
    | 'viewCenter'
    | 'cancelTokenDrag'
    | 'addTokenWaypoint'
    | 'removeTokenWaypoint'
    | 'clearMeasure'
    | 'clearTemplate'
    | 'measureStarts'
    | 'keepMeasureOnToolChange'
  >;
  readonly toolbar: () =>
    Pick<BoardToolbar, 'arrowKey' | 'showFloors' | 'showSection' | 'showPaint'> | undefined;
  /** The tool in hand; the shortcuts pick tools, and the end-line key holds an eraser. */
  readonly tool: WritableSignal<Tool>;
  /** GM: what a travel map is painted with, whose eraser the end-line key holds. */
  readonly landBrush: WritableSignal<Brush>;
  /** Whether the viewer may draw. */
  readonly canDraw: Signal<boolean>;
  /** Opens the window with a hand-drawn picture of the part of the map in sight (the GM's). */
  readonly openPicture: () => void;
  /** The walls selected with the wall select tool, for Delete to remove and Escape to let go of. */
  readonly wallSelection: Pick<
    BoardTools,
    'selectedWalls' | 'selectWall' | 'selectWalls' | 'copiedWalls' | 'copyWalls'
  >;
  /** The drawings selected with the line select tool, as {@link wallSelection} for walls. */
  readonly strokeSelection: Pick<
    BoardTools,
    'selectedStrokes' | 'selectStroke' | 'selectStrokes' | 'copiedStrokes' | 'copyStrokes'
  >;
}

/**
 * The board's keyboard shortcuts, as set up on the settings page, Ctrl+Z (Cmd+Z on a Mac) to undo and Ctrl+Delete
 * (Cmd+Delete) to delete what is selected. Ignored while typing or while a dialog is open; other modifiers are left to
 * the browser. The board page hands it the document's key
 * events and the window losing the focus. Made by the board page, in its injection context.
 */
export class BoardShortcuts {
  private readonly store = inject(BoardStore);
  private readonly tools = inject(ToolSwitch);
  private readonly tableCommands = inject(TableCommands);
  private readonly turnCommands = inject(TurnCommands);
  private readonly combatCommands = inject(CombatCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly settings = inject(SettingsService);
  private readonly selection = inject(BoardSelection);
  private readonly placing = inject(BoardPlacing);
  private readonly objects = inject(BoardObjects);
  private readonly tokens = inject(BoardTokens);
  private readonly undo = inject(BoardUndo);
  private readonly floors = inject(BoardFloors);
  private readonly commands = inject(BoardCommands);
  private readonly actions = inject(BoardActions);
  private readonly lineUp = inject(GridLineUp);
  private readonly stairs = inject(BoardStairs);
  private readonly travel = inject(BoardTravel);

  /** The turn Shift takes the walls and drawings selected: a quarter, or a sixth on a hex map. */
  private bigTurn(): number {
    return gridSnap(this.store.activeMap()?.gridShape).bigTurn;
  }

  /**
   * While the end-line key is held in a draw or wall tool: the eraser taken and the tool to return to. {@code code} is
   * that physical key, so releasing it ends the eraser even when Shift, pressed or released in between, made it report
   * another character.
   */
  private heldEraser: { eraser: Tool; previous: Tool; code?: string } | null = null;
  /** While the end-line key is held in Paint: what is painted, and how it was before the eraser. */
  private heldPaintEraser: Pick<Brush, 'what' | 'how'> | null = null;
  /**
   * While the ruler key is held in another tool: the tool to give back, how many measures had been started when it was
   * pressed (a hold that measured gives the tool back, a tap keeps the ruler), and the physical key, as for the eraser.
   */
  private heldRuler: { previous: Tool; starts: number; code?: string } | null = null;
  /**
   * The physical end-line key, pressed for something other than the held eraser (a waypoint of a token's drag, say),
   * until it is released: its release is kept from clicking a focused button, as Space would.
   */
  private endKey: string | null = null;

  constructor(private readonly board: ShortcutTarget) {}

  /**
   * The entry of the shown map's fight whose turn it is, when the viewer may end it: the GM's every turn, a player's
   * that of their own PCs.
   */
  private ownTurn(): CombatEntry | null {
    const map = this.store.activeMap();
    const turn = currentEntry(map?.combat);
    if (!map || !turn) {
      return null;
    }
    if (this.store.seesAsGm()) {
      return turn;
    }
    const viewer = this.store.viewer();
    return viewer && controls(turn, map.tokens, viewer.participantId) ? turn : null;
  }

  onKeydown(event: KeyboardEvent): void {
    // Ctrl+C and Ctrl+V (Cmd on a Mac) copy and paste the walls selected with the wall select tool, or the objects
    // selected with the select tool, outside text fields and dialogs; with another tool in hand, or nothing to copy or
    // paste, the browser does as it does.
    const copyOrPaste = event.key.toLowerCase();
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      (copyOrPaste === 'c' || copyOrPaste === 'v') &&
      !event.repeat &&
      !anyModalOpen() &&
      !isTyping(event.target)
    ) {
      if (copyOrPaste === 'c' ? this.copySelected() : this.pasteCopied()) {
        event.preventDefault();
      }
      return;
    }
    // Ctrl+Z (Cmd+Z on a Mac) undoes what was done last on the shown map, outside text fields and dialogs, and
    // Ctrl+Shift+Z or Ctrl+Y (Cmd+Shift+Z, Cmd+Y) redoes what was undone last, as in the sheet designer.
    const undoKey = event.key.toLowerCase();
    const redoY = undoKey === 'y' && !event.shiftKey;
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      (undoKey === 'z' || redoY) &&
      !anyModalOpen() &&
      !isTyping(event.target)
    ) {
      if (event.shiftKey || redoY ? this.undo.redoLast() : this.undo.undoLast()) {
        event.preventDefault();
      }
      return;
    }
    // Ctrl+Delete (Cmd+Delete on a Mac, whose delete key is Backspace to the browser) deletes what is selected.
    if (
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      (event.key === 'Delete' || event.key === 'Backspace')
    ) {
      if (
        !event.repeat &&
        !anyModalOpen() &&
        !isTyping(event.target) &&
        !this.board.canvas().isBusy() &&
        this.deleteSelected()
      ) {
        event.preventDefault();
      }
      return;
    }
    const arrow = arrowStep(event.key);
    // Held arrow keys repeat, stepping on through the tools or colors, and held raise and lower keys go on up or down.
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      (event.repeat && !arrow && !this.repeats(event))
    ) {
      return;
    }
    // Any dialog, the board's own or one a panel opened (a confirmation, Generate background, …).
    if (anyModalOpen()) {
      return;
    }
    if (isTyping(event.target)) {
      return;
    }
    // Backspace takes back the last waypoint of a token being dragged.
    if (event.key === 'Backspace' && this.board.canvas().removeTokenWaypoint()) {
      event.preventDefault();
      return;
    }
    // Enter closes the floor being drawn, and Backspace takes back its last corner. Delete (or Backspace) takes away the
    // corner pressed last of the floor being edited.
    if (event.key === 'Enter' && this.board.canvas().finishFloor()) {
      event.preventDefault();
      return;
    }
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      this.board.canvas().deleteFloorCorner()
    ) {
      event.preventDefault();
      return;
    }
    // Delete (or Backspace) removes the walls selected with the wall select tool.
    if (
      (event.key === 'Backspace' || event.key === 'Delete') &&
      (this.deleteSelectedWalls() || this.deleteSelectedStrokes())
    ) {
      event.preventDefault();
      return;
    }
    // Escape first stops lining up the grid, then a token's drag (back where it started, waypoints and all), then takes the buttons of a token on stairs away, or the + Stairs tool, or the site or hex in hand on a travel map, then takes the viewer's measure away (with a shape in hand, their area
    // template before it), then ends wall, line and floor drawing, regardless of the configured shortcut, then editing the placement areas, and
    // then lets go of the objects or the floor selected.
    if (event.key === 'Escape') {
      if (this.lineUp.state()) {
        this.lineUp.cancel();
        event.preventDefault();
      } else if (this.board.canvas().cancelTokenDrag()) {
        event.preventDefault();
      } else if (this.stairs.close() || this.stairs.escape() || this.travel.escape()) {
        event.preventDefault();
      } else if (templateShapeOf(this.board.tool()) && this.board.canvas().clearTemplate()) {
        event.preventDefault();
      } else if (this.board.canvas().clearMeasure()) {
        event.preventDefault();
      } else if (this.board.canvas().endWallChain()) {
        event.preventDefault();
      } else if (this.placing.editingAreas()) {
        this.placing.setEditingAreas(false);
        event.preventDefault();
      } else if (this.board.wallSelection.selectedWalls().length > 0) {
        this.board.wallSelection.selectWall(null, false);
        event.preventDefault();
      } else if (this.board.strokeSelection.selectedStrokes().length > 0) {
        this.board.strokeSelection.selectStroke(null, false);
        event.preventDefault();
      } else if (this.selection.selectedObjectIds().size > 0) {
        this.selection.selectObject(null);
        event.preventDefault();
      } else if (this.floors.selectedId()) {
        this.floors.select(null);
        event.preventDefault();
      }
      return;
    }
    // While a draw or wall tool is in hand the arrows take the next tool, with Shift the next color, unless a control
    // used the key already (the section icons move the focus with them).
    if (arrow) {
      if (
        !event.defaultPrevented &&
        this.board.toolbar()?.arrowKey(arrow.dx, arrow.dy, event.shiftKey)
      ) {
        event.preventDefault();
      }
      return;
    }
    const action = this.actionFor(event);
    if (action && this.dispatch(action, event.shiftKey, event.repeat)) {
      if (action === 'endWall' && this.heldEraser) {
        this.heldEraser.code = event.code;
      }
      if (action === 'ruler' && this.heldRuler) {
        this.heldRuler.code = event.code;
      }
      if (action === 'endWall' && !this.heldEraser) {
        this.endKey = event.code;
      }
      event.preventDefault();
    }
  }

  /** Whether a held key goes on with what it does: raising and lowering, a square at a time. */
  private repeats(event: KeyboardEvent): boolean {
    const action = this.actionFor(event);
    return action === 'raise' || action === 'lower';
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
   * Releasing the end-line key goes back from the held eraser; either way it stops a focused button being clicked by
   * Space. Releasing the turn key hides the rotate handle.
   */
  onKeyup(event: KeyboardEvent): void {
    const action = this.actionFor(event);
    const endKeyUp = this.endKey !== null && event.code === this.endKey;
    if (endKeyUp) {
      event.preventDefault();
      this.endKey = null;
    }
    if (endKeyUp || action === 'endWall') {
      this.releasePaintEraser();
    }
    if (this.heldEraser && (action === 'endWall' || event.code === this.heldEraser.code)) {
      event.preventDefault();
      this.releaseHeldEraser();
    }
    if (this.heldRuler && (action === 'ruler' || event.code === this.heldRuler.code)) {
      event.preventDefault();
      this.releaseHeldRuler();
    }
    if (action === 'rotateHold') {
      this.board.canvas().setRotateHeld(false);
    }
  }

  /** A key released outside the window never reaches us, so leaving the window releases the held keys too. */
  releaseHeldKeys(): void {
    this.endKey = null;
    this.releaseHeldEraser();
    this.releasePaintEraser();
    this.releaseHeldRuler();
    this.board.canvas().setRotateHeld(false);
  }

  /** Whether the viewer may have the tool in hand on the map shown. */
  private mayHold(tool: Tool): boolean {
    return mayHold(
      tool,
      this.board.canDraw(),
      this.store.seesAsGm(),
      !!this.store.activeMap()?.travel,
    );
  }

  /** The end-line key pressed in Paint: whatever is painted is taken away until the key is released. */
  private holdPaintEraser(): boolean {
    if (this.board.tool() !== 'land' || !this.store.seesAsGm()) {
      return false;
    }
    const brush = this.board.landBrush();
    if (brush.how !== 'erase' && !this.board.canvas().isBusy()) {
      this.heldPaintEraser = { what: brush.what, how: brush.how };
      this.board.landBrush.set({ ...brush, how: 'erase' });
    }
    return true;
  }

  /** Paints on as before the end-line key was pressed, unless another brush was picked by hand while it was held. */
  private releasePaintEraser(): void {
    const held = this.heldPaintEraser;
    const brush = this.board.landBrush();
    this.heldPaintEraser = null;
    if (held && brush.how === 'erase' && brush.what === held.what) {
      this.board.landBrush.set({ ...brush, how: held.how });
    }
  }

  private releaseHeldEraser(): void {
    // A tool picked by hand while the key was held is kept. One the viewer may no longer hold (the GM switched drawing
    // off meanwhile) gives way to Move, as it would had it been in hand.
    if (this.heldEraser && this.board.tool() === this.heldEraser.eraser) {
      const previous = this.heldEraser.previous;
      this.board.tool.set(this.mayHold(previous) ? previous : 'select');
    }
    this.heldEraser = null;
  }

  /**
   * The ruler key let go of: a hold that measured gives back the tool it was pressed in, and the measure stays; a tap
   * keeps the ruler. A tool picked by hand while the key was held is kept, as with the eraser.
   */
  private releaseHeldRuler(): void {
    const held = this.heldRuler;
    this.heldRuler = null;
    const canvas = this.board.canvas();
    if (!held || this.board.tool() !== 'ruler' || canvas.measureStarts() === held.starts) {
      return;
    }
    canvas.keepMeasureOnToolChange();
    this.board.tool.set(this.mayHold(held.previous) ? held.previous : 'select');
  }

  /**
   * Deletes the selected token, objects or floor, with the permissions of the trash buttons in their lists. Returns whether it
   * did anything.
   */
  private deleteSelected(): boolean {
    if (this.deleteSelectedWalls() || this.deleteSelectedStrokes()) {
      return true;
    }
    const token = this.selection.selectedToken();
    if (token) {
      if (!this.tokens.mayRemoveToken(token)) {
        return false;
      }
      this.tokens.removeToken(token.id);
      return true;
    }
    const floor = this.floors.selected();
    if (floor && this.store.seesAsGm()) {
      this.floors.remove(floor);
      return true;
    }
    const objects = this.selection.selectedObjects();
    if (!objects.length || !this.store.seesAsGm()) {
      return false;
    }
    this.objects.removeObjects(objects);
    return true;
  }

  /** Shows a section of tools with the one used last there; {@code tool} without the toolbar. */
  private showSection(section: ToolTabSection, tool: Tool): void {
    const toolbar = this.board.toolbar();
    if (toolbar) {
      toolbar.showSection(section);
    } else {
      this.board.tool.set(tool);
    }
  }

  /**
   * Copies what is selected, to paste (the GM's): the walls with the wall select tool, the objects with the select
   * tool. Whether there was any.
   */
  private copySelected(): boolean {
    const tool = this.board.tool();
    if (tool === 'line-select') {
      return this.board.canDraw() && this.board.strokeSelection.copyStrokes();
    }
    if (!this.store.seesAsGm()) {
      return false;
    }
    if (tool === 'wall-select') {
      return this.board.wallSelection.copyWalls();
    }
    return tool === 'select' && this.objects.copyObjects(this.selection.selectedObjects());
  }

  /** Pastes what was copied for the tool in hand (see {@link copySelected}), at the pointer. Whether it did. */
  private pasteCopied(): boolean {
    if (this.store.activeMap()?.travel) {
      return false;
    }
    const tool = this.board.tool();
    if (tool === 'wall-select') {
      return this.pasteWalls();
    }
    if (tool === 'line-select') {
      return this.pasteStrokes();
    }
    if (tool !== 'select' || !this.store.seesAsGm() || this.board.canvas().isBusy()) {
      return false;
    }
    const canvas = this.board.canvas();
    return this.objects.pasteObjects(canvas.pointerOnBoard() ?? canvas.viewCenter());
  }

  /**
   * Pastes the walls copied, with the wall select tool in hand: their middle at the pointer, or in the middle of the
   * view when the pointer is not over the board; the copies are then the walls selected. Whether it did.
   */
  private pasteWalls(): boolean {
    const copied = this.board.wallSelection.copiedWalls();
    if (
      this.board.tool() !== 'wall-select' ||
      !this.store.seesAsGm() ||
      !copied.length ||
      this.board.canvas().isBusy()
    ) {
      return false;
    }
    const canvas = this.board.canvas();
    const ids = this.commands.pasteWalls(copied, canvas.pointerOnBoard() ?? canvas.viewCenter());
    this.board.wallSelection.selectWalls(ids, false);
    return true;
  }

  /**
   * Pastes the drawings copied, with the line select tool in hand: their middle at the pointer, or in the middle of the
   * view when the pointer is not over the board; the copies are then the drawings selected. Whether it did.
   */
  private pasteStrokes(): boolean {
    const copied = this.board.strokeSelection.copiedStrokes();
    if (!copied.length || !this.board.canDraw() || this.board.canvas().isBusy()) {
      return false;
    }
    const canvas = this.board.canvas();
    const ids = this.commands.pasteStrokes(copied, canvas.pointerOnBoard() ?? canvas.viewCenter());
    this.board.strokeSelection.selectStrokes(ids, false);
    return true;
  }

  /** Removes the drawings selected with the line select tool, all with one undo. Whether there were any. */
  private deleteSelectedStrokes(): boolean {
    const strokes = this.board.strokeSelection.selectedStrokes();
    if (!strokes.length || !this.board.canDraw()) {
      return false;
    }
    this.commands.deleteStrokes(strokes);
    this.board.strokeSelection.selectStroke(null, false);
    return true;
  }

  /** Removes the walls selected with the wall select tool (the GM's), all with one undo. Whether there were any. */
  private deleteSelectedWalls(): boolean {
    const walls = this.board.wallSelection.selectedWalls();
    if (!walls.length || !this.store.seesAsGm()) {
      return false;
    }
    this.commands.deleteWalls(walls);
    this.board.wallSelection.selectWall(null, false);
    return true;
  }

  /**
   * Runs a shortcut action, honoring the same permissions as the toolbar; {@code shift} whether Shift was held.
   * Returns whether it did anything.
   */
  private dispatch(action: ActionId, shift: boolean, held = false): boolean {
    const tool = this.board.tool;
    if (this.store.activeMap()?.travel) {
      if (action === 'draw' && this.store.seesAsGm()) {
        if (!this.tools.tellOff('TRAVEL')) {
          this.board.toolbar()?.showPaint();
        }
        return true;
      }
      if (action === 'endWall') {
        return this.holdPaintEraser();
      }
      if (!TRAVEL_ACTIONS.includes(action)) {
        return false;
      }
    }
    switch (action) {
      case 'move':
        tool.set('select');
        return true;
      case 'ruler': {
        // In another tool the key is held: measuring then gives that tool back (see releaseHeldRuler).
        const previous = tool();
        if (previous !== 'ruler') {
          if (this.board.canvas().isBusy()) {
            return false;
          }
          this.heldRuler = { previous, starts: this.board.canvas().measureStarts() };
          tool.set('ruler');
        }
        return true;
      }
      case 'fit':
        this.board.canvas().resetView();
        return true;
      // The section, with the tool used last there.
      case 'draw':
        if (!this.tools.has('DRAW')) {
          return this.tools.tellOff('DRAW');
        }
        if (this.board.canDraw()) {
          this.showSection('Draw', 'pen');
          return true;
        }
        return false;
      case 'walls':
        if (!this.tools.has('WALLS')) {
          return this.store.seesAsGm() && this.tools.tellOff('WALLS');
        }
        if (this.store.seesAsGm()) {
          this.showSection('Walls', 'wall');
          return true;
        }
        return false;
      case 'floors':
        if (!this.tools.has('FLOORS')) {
          return this.store.seesAsGm() && this.tools.tellOff('FLOORS');
        }
        if (this.store.seesAsGm()) {
          this.board.toolbar()?.showFloors();
          return true;
        }
        return false;
      case 'endWall': {
        // While a token is dragged, sets a waypoint of its way.
        if (this.board.canvas().addTokenWaypoint()) {
          return true;
        }
        // Closes the floor being drawn.
        if (this.board.canvas().finishFloor()) {
          return true;
        }
        // Ends any wall or line chain; in a draw or wall tool it also erases until the key is released.
        const ended = this.board.canvas().endWallChain();
        const previous = tool();
        const eraser = heldEraserFor(previous, this.board.canDraw(), this.store.seesAsGm());
        if (eraser && !this.board.canvas().isBusy()) {
          this.heldEraser = { eraser, previous };
          tool.set(eraser);
          return true;
        }
        return ended;
      }
      case 'gmView':
        if (!this.store.isGm()) {
          this.tableCommands.requestGmView();
          return true;
        }
        return false;
      case 'recalculateFog':
        if (
          this.store.seesAsGm() &&
          this.store.activeMap()?.fogEnabled &&
          !this.store.activeMap()?.autoRecalculateFog
        ) {
          this.wallCommands.recalculateFog();
          return true;
        }
        return false;
      case 'playerView':
        if (this.store.isGm()) {
          this.store.setViewAsPlayers(!this.store.viewAsPlayers());
          return true;
        }
        return false;
      case 'mapPicture':
        if (this.store.isGm()) {
          this.board.openPicture();
          return true;
        }
        return false;
      case 'rotateLeft':
      case 'rotateRight': {
        const direction = action === 'rotateLeft' ? -1 : 1;
        // The drawings selected with the line select tool: 15° a turn, with Shift a quarter turn (a sixth on hexes).
        const strokes = this.board.strokeSelection.selectedStrokes();
        if (strokes.length && this.board.canDraw()) {
          if (this.board.canvas().isBusy()) {
            return false;
          }
          this.commands.rotateStrokes(strokes, direction * (shift ? this.bigTurn() : 15));
          return true;
        }
        // The walls selected with the wall select tool (the GM's): 15° a turn, with Shift a quarter turn (a sixth on
        // hexes).
        const walls = this.board.wallSelection.selectedWalls();
        if (walls.length && this.store.seesAsGm()) {
          if (this.board.canvas().isBusy()) {
            return false;
          }
          this.commands.rotateWalls(walls, direction * (shift ? this.bigTurn() : 15));
          return true;
        }
        const token = this.selection.selectedToken();
        if (token) {
          if (!this.tokens.mayMoveToken(token) || this.board.canvas().isBusy()) {
            return false;
          }
          this.tokens.rotateTokenTo(token.id, nextRotationStep(token.rotation ?? 0, direction, 15));
          return true;
        }
        const object = this.selection.selectedObject();
        if (
          !object ||
          object.locked ||
          !(this.store.seesAsGm() || object.playersCanMove) ||
          this.board.canvas().isBusy()
        ) {
          return false;
        }
        this.objects.rotateObjectTo(object.id, nextRotationStep(object.rotation, direction, 15));
        return true;
      }
      case 'rotateHold':
        // Which tokens and objects may be turned is the canvas's call; holding the key only switches what a press does.
        this.board.canvas().setRotateHeld(true);
        return true;
      case 'lockObject': {
        // Every selected object, locked or unlocked as the primary one is not.
        const object = this.selection.selectedObject();
        if (!object || !this.store.seesAsGm()) {
          return false;
        }
        const group = this.selection.selectedObjects();
        this.objects.lockObjects(group.length ? group : [object], !object.locked);
        return true;
      }
      case 'center': {
        // The keyboard's double-click on a row: the map centered on what is selected, PC/NPC first.
        const token = this.selection.selectedToken();
        if (token) {
          this.actions.centerToken(token);
          return true;
        }
        const object = this.selection.selectedObject();
        if (object) {
          this.actions.centerObject(object);
          return true;
        }
        return false;
      }
      case 'raise':
      case 'lower': {
        // The GM any PC/NPC, a player those they may move; a square, with Shift 5, within the map's limits. Held, the
        // key goes on, but stops at the ground once.
        const token = this.selection.selectedToken();
        if (!token || !this.tokens.mayMoveToken(token)) {
          return false;
        }
        const squares = shift ? ELEVATION_BIG_STEP : ELEVATION_STEP;
        this.tokens.stepElevation(token, action === 'raise' ? squares : -squares, held);
        return true;
      }
      case 'acted': {
        // In a fight, on one's own turn, it ends the turn: the fight keeps who has acted.
        const turn = this.ownTurn();
        const token = this.selection.selectedToken();
        if (turn && (!token || turn.tokenIds.includes(token.id))) {
          this.combatCommands.next(turn.id);
          return true;
        }
        if (!token || !this.store.activeMap()?.turnsEnabled || !this.tokens.mayMark(token)) {
          return false;
        }
        this.turnCommands.setActed(token.id, !token.acted);
        return true;
      }
      case 'nextTurn': {
        const combat = this.store.activeMap()?.combat;
        if (shift) {
          if (!combat || combat.stage === 'GATHERING' || !this.store.seesAsGm()) {
            return false;
          }
          this.combatCommands.previous();
          return true;
        }
        const turn = this.ownTurn();
        if (!turn) {
          return false;
        }
        this.combatCommands.next(turn.id);
        return true;
      }
      case 'holdTurn': {
        const turn = this.ownTurn();
        if (!turn) {
          return false;
        }
        this.combatCommands.hold(turn.id);
        return true;
      }
    }
  }
}
