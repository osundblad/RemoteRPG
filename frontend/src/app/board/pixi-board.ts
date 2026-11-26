import {
  Application,
  Container,
  FederatedPointerEvent,
  GlProgram,
  Graphics,
  ImageSource,
  Point,
  PointData,
  Texture,
} from 'pixi.js';
import { DEFAULT_ERASE_COLORS, EraseColors } from '../core/settings.service';
// Pixi compiles shader code with new Function unless this is loaded; the Content-Security-Policy forbids that.
import 'pixi.js/unsafe-eval';
import { AreaGrip } from './area-drag';
import { Bounds } from './board-growth';
import { PlacementAreas, PlacementKind } from './placement-areas';
import { AreaLayer } from './pixi/area-layer';
import { BoardCallbacks, RenderState } from './pixi/board-api';
import { BoardContext, SELECTION_COLOR, Viewer } from './pixi/board-context';
import { contentBoundsOf } from './pixi/content-bounds';
import { Eraser } from './pixi/eraser';
import { FloorEditor } from './pixi/floor-editor';
import { FloorLayer, textureKey } from './pixi/floor-layer';
import { FloorTool } from './pixi/floor-tool';
import { FogLayer } from './pixi/fog-layer';
import { LightLayer } from './pixi/light-layer';
import { doorAt } from './pixi/hit-tests';
import { MapLayer } from './pixi/map-layer';
import { ModifierKeys } from './pixi/modifier-keys';
import { NoteLayer } from './pixi/note-layer';
import { ObjectLayer } from './pixi/object-layer';
import { HeldPress, PING_HOLD_SLOP_PX, PingHold, Press } from './pixi/ping-hold';
import { PingLayer } from './pixi/ping-layer';
import { circleOf, WALL_SNAP } from './pixi/segment-points';
import { SegmentTool } from './pixi/segment-tool';
import { StrokeLayer } from './pixi/stroke-layer';
import { TokenLayer } from './pixi/token-layer';
import {
  isChainTool,
  isDoorTool,
  isEraser,
  isFloorTool,
  isLineTool,
  isWallTool,
  Tool,
  wallKindOfTool,
} from './pixi/tools';
import { Turnable, Turning } from './pixi/turning';
import { Covered } from './pixi/view-maths';
import { Viewport } from './pixi/viewport';
import { WallLayer } from './pixi/wall-layer';
import { RenderScheduler } from './render-scheduler';
import { TextureCache } from './texture-cache';

export type { BoardCallbacks, RenderState } from './pixi/board-api';
export { TOKEN_IMAGE_SIZE } from './pixi/board-api';
export type { Tool } from './pixi/tools';
export { ctrlSnapTarget, snapsToGridByDefault } from './pixi/tools';
export { normalizeDegrees } from './pixi/turn-angle';

/** The longest side a floor's texture is kept at, in pixels. */
const MAX_FLOOR_TEXTURE = 2048;

// Pixi's shaders ask for medium precision, which some tablets take for 16 bits: too little for a texture that repeats many times.
GlProgram.defaultOptions.preferredFragmentPrecision = 'highp';

/** What the pointer is doing; 'pinch' lasts from a second finger touching until every finger has left the screen. */
type Mode =
  | 'none'
  | 'pan'
  | 'draw'
  | 'erase'
  | 'drag'
  | 'noteDrag'
  | 'notePress'
  | 'objectDrag'
  | 'turn'
  | 'areaDrag'
  | 'floorRect'
  | 'floorDrag'
  | 'box'
  | 'pinch';

/**
 * PixiJS renderer for the shared board. It is deliberately independent of Angular: it receives plain state via
 * {@link render} and reports user intent through {@link BoardCallbacks}.
 *
 * Layers, bottom to top: backdrop, map, floors, grid, strokes, objects, light, fog, tokens, walls, the objects' pictures over the
 * tokens, notes, rotate handle, live preview, and the placement areas or a floor while the GM edits them. Walls sit above the fog
 * so they keep a sharp edge where the soft fog fades out. Objects sit below the fog, so it darkens them just like the
 * map they stand on; a picture over the tokens (a tree's crown, a roof) has the darkness and the fog drawn over it again, and turns
 * see-through while a token is under it.
 *
 * The fog only darkens the map; what players must not know (NPC tokens in the dark, unexplored drawings, walls
 * and doors) is never sent to them by the server in the first place.
 *
 * Each layer, the view and the tools are pieces of their own (in {@code pixi/}). The board creates them, hands them
 * the state to draw, routes the pointer to them through its {@link Mode}, and frees them when it is destroyed.
 */
export class PixiBoard {
  private readonly world = new Container();
  /** The line the pen is drawing, and the segment a line, wall or door tool is about to place. */
  private readonly preview = new Graphics();
  /** The box the GM draws with Shift+drag to select the objects it touches. */
  private readonly selectionBox = new Graphics();
  private readonly viewer: Viewer = {
    tool: 'select',
    penColor: '#ff3b30',
    penWidth: 4,
    wallColor: '#000000',
    eraseColors: DEFAULT_ERASE_COLORS,
    isGm: false,
    canDraw: false,
    canMoveAnyToken: false,
    playersMoveAnyPc: false,
    myParticipantId: '',
    doorThickness: 16,
    tokenSnap: 'FREE',
    selectedId: null,
    selectedObjectIds: new Set(),
    rotateHeld: false,
    pingOnHold: true,
    shiftHeld: false,
  };
  private readonly textures = new TextureCache();
  private readonly view: Viewport;
  private readonly map: MapLayer;
  private readonly floors: FloorLayer;
  private readonly floorEditor: FloorEditor;
  private readonly floorTool: FloorTool;
  private readonly strokes: StrokeLayer;
  private readonly objects: ObjectLayer;
  private readonly fog = new FogLayer();
  private readonly light = new LightLayer();
  private readonly tokens: TokenLayer;
  private readonly walls: WallLayer;
  private readonly eraser: Eraser;
  private readonly notes: NoteLayer;
  private readonly areas: AreaLayer;
  private readonly turning: Turning;
  private readonly segments: SegmentTool;
  private readonly pings: PingLayer;
  private readonly pingHold: PingHold;
  private readonly keys: ModifierKeys;

  /** The GM's right press on an object: a menu for it if released before it moves, else just a pan. */
  private objectMenuPress: { id: string; start: Point } | null = null;
  /** The GM's left press on a locked object: selects it if released before it moves, else just a pan. */
  private lockedPress: { id: string; start: Point } | null = null;
  /** A press on an object that is one of several selected: a drag moves them all, a click selects just it. */
  private groupPressId: string | null = null;
  /** The GM's Shift+drag box: where it began (board pixels), whether it has grown yet, and Ctrl/Cmd to add. */
  private box: { start: Point; end: Point; grown: boolean; add: boolean } | null = null;
  private mapId: string | null = null;
  private mode: Mode = 'none';
  /** Where the pointer last was (screen coordinates) while dragging or turning, to re-apply when Alt changes. */
  private dragPointer: Point | null = null;
  /** A shared view waiting for its map to be shown; applied at the end of render() so a map switch cannot discard it. */
  private pendingView: { mapId: string; centerX: number; centerY: number; scale: number } | null =
    null;
  private lastState: RenderState | null = null;
  private destroyed = false;
  /**
   * Draws the board when it changed (see {@link requestRender}), and frame after frame only while pings move. The
   * pings are laid over it first, so a still one follows the view too. Pixi's own ticker is never started: it would
   * draw the whole board 60 times a second for as long as it is open.
   */
  private readonly renderScheduler = new RenderScheduler(() => {
    this.pings.draw();
    this.app.render();
  });

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
    private readonly callbacks: BoardCallbacks,
  ) {
    this.view = new Viewport(
      this.world,
      app,
      host,
      () => this.requestRender(),
      () => this.viewChanged(),
    );
    const board: BoardContext = {
      app,
      view: this.view,
      viewer: this.viewer,
      callbacks,
      textures: this.textures,
      loadTexture: (url) => this.loadTexture(url),
      loadFloorTexture: (url) => this.loadFloorTexture(url),
      state: () => this.lastState,
      mapId: () => this.mapId,
      requestRender: () => this.requestRender(),
    };
    this.map = new MapLayer(board);
    this.floors = new FloorLayer(board);
    this.floorEditor = new FloorEditor(board, this.floors);
    this.floorTool = new FloorTool(board, this.preview);
    this.strokes = new StrokeLayer(board, this.preview);
    this.objects = new ObjectLayer(board, {
      pointerDown: (id, container, e) => this.onObjectPointerDown(id, container, e),
      moved: () => this.turning.updateHandle(),
      lost: () => this.lostGrip(),
    });
    this.tokens = new TokenLayer(board, {
      pointerDown: (id, container, e) => this.onTokenPointerDown(id, container, e),
      pointerOver: (id) => this.onTokenHover(id),
      lost: () => this.lostGrip(),
    });
    this.walls = new WallLayer(this.viewer);
    this.eraser = new Eraser(board, this.strokes);
    this.notes = new NoteLayer(board, {
      pointerDown: (id, container, e) => this.onNotePointerDown(id, container, e),
    });
    this.areas = new AreaLayer(board, {
      pointerDown: (kind, grip, e) => this.onAreaPointerDown(kind, grip, e),
    });
    this.turning = new Turning(board, this.tokens, this.objects);
    this.segments = new SegmentTool(board, this.preview);
    this.pings = new PingLayer(this.view, this.renderScheduler, () => this.mapId);
    this.pingHold = new PingHold(board, (press) => this.pingFromHold(press));
    this.keys = new ModifierKeys(host, this.viewer, {
      shiftChanged: () => this.eraser.draw(),
      altChanged: (alt) => this.altChanged(alt),
    });
  }

  /**
   * Makes the board in {@code host}, drawing with a new Pixi application, or with {@code app} when given: the tests
   * give one that draws nothing, as there is no WebGL in them.
   */
  static async create(
    host: HTMLElement,
    callbacks: BoardCallbacks,
    app: Application = new Application(),
  ): Promise<PixiBoard> {
    await app.init({
      // Drawn on demand (requestRender); pointer events do not need the ticker.
      autoStart: false,
      resizeTo: host,
      background: 0x2b2d36,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    host.appendChild(app.canvas);
    const board = new PixiBoard(app, host, callbacks);
    board.setup();
    return board;
  }

  // ---- public API ----

  /**
   * Ends the running wall or line polyline, dropping the dangling preview without adding a segment, or drops the outline of a
   * floor under way. Returns whether there was one, so the caller can decide to swallow the key press that triggered it.
   */
  endWallChain(): boolean {
    return this.segments.end() || this.floorTool.cancel();
  }

  /** Closes the outline of the floor under way back to its first corner. Whether there was one that could be. */
  finishFloor(): boolean {
    return this.floorTool.finish();
  }

  /** Takes back the last corner of the floor under way, or the marked corner of the one edited. Whether there was one. */
  deleteFloorCorner(): boolean {
    return this.floorTool.undoCorner() || this.floorEditor.deleteCorner();
  }

  /** Whether a press is in progress (a stroke, drag, pan or erase), during which the tool must not change. */
  isBusy(): boolean {
    return this.mode !== 'none';
  }

  setTool(tool: Tool): void {
    const changed = tool !== this.viewer.tool;
    this.viewer.tool = tool;
    // Releasing a held eraser ends its drag, and must not hand it a pen.
    if (changed && this.mode === 'erase') {
      this.eraser.finish();
      this.mode = 'none';
    }
    if (changed || !isChainTool(tool)) {
      this.segments.end();
    }
    if (changed) {
      this.segments.dropSnap();
      this.floorTool.cancel();
      this.floorEditor.cancel();
      if (this.mode === 'floorRect' || this.mode === 'floorDrag') {
        this.mode = 'none';
      }
    }
    this.floorEditor.draw();
    this.updateCursor();
    this.tokens.applyAllInteractivity();
    this.notes.applyAllInteractivity();
    this.objects.applyAllInteractivity();
    this.turning.updateHandle();
    this.eraser.draw();
    this.requestRender();
  }

  /** Shows the map's placement areas for the GM to move and resize, or hides them (null). */
  setPlacementAreas(areas: PlacementAreas | null): void {
    this.areas.sync(areas);
    if (!areas && this.mode === 'areaDrag') {
      this.mode = 'none';
    }
    this.requestRender();
  }

  /** The floor selected, for the edit tool; null for none. */
  setSelectedFloor(id: string | null): void {
    this.floorEditor.setSelected(id);
    this.requestRender();
  }

  setPen(color: string, width: number): void {
    this.viewer.penColor = color;
    this.viewer.penWidth = width;
  }

  setWallColor(color: string): void {
    this.viewer.wallColor = color;
  }

  /** The colors marking what the erasers would take. */
  setEraseColors(colors: EraseColors): void {
    this.viewer.eraseColors = colors;
    this.eraser.draw();
  }

  /** Whether a press held still pings; an Alt+click does either way. */
  setPingOnHold(ping: boolean): void {
    this.viewer.pingOnHold = ping;
  }

  /**
   * The selected token or object (ids never clash), outlined, with its rotate handle while the turn key is held; and
   * every selected object, outlined too ({@code id} is then the primary one).
   */
  setSelected(id: string | null, objectIds: ReadonlySet<string> = new Set()): void {
    this.viewer.selectedId = id;
    this.viewer.selectedObjectIds = objectIds;
    this.tokens.setSelected(id);
    this.objects.setSelected();
    this.turning.updateHandle();
    this.requestRender();
  }

  /** While the turn key is held, the whole token or object is a rotate handle. */
  setRotateHeld(held: boolean): void {
    this.viewer.rotateHeld = held;
    this.tokens.applyAllInteractivity();
    this.objects.applyAllInteractivity();
    this.turning.updateHandle();
    this.requestRender();
  }

  /** Centre of the visible area in map coordinates; where newly added tokens appear. */
  viewCenter(): { x: number; y: number } {
    return this.view.viewCenter();
  }

  /** The part of the map in the window, in map coordinates. */
  viewRect(): { x: number; y: number; width: number; height: number } {
    return this.view.viewRect();
  }

  /**
   * The area covered by everything on the board: tokens, notes, walls, drawings and the picture as it is scaled and
   * placed. Null when the board is empty.
   */
  contentBounds(): Bounds | null {
    const state = this.lastState;
    return state ? contentBoundsOf(state, this.map.pictureSize()) : null;
  }

  /** The current view: the map point at the centre of the window and the zoom. */
  getView(): { centerX: number; centerY: number; scale: number } {
    return this.view.getView();
  }

  /**
   * Shows a shared view (the GM's, when a player follows). If it is for the map already shown it is applied at once;
   * otherwise it is remembered and applied right after the pending map switch, so the default fit does not win the
   * race. This avoids the "camera moved but stayed on my map" glitch of applying the view on a timer.
   */
  showView(mapId: string, centerX: number, centerY: number, scale: number): void {
    if (mapId === this.mapId) {
      this.pendingView = null;
      this.view.applyView(centerX, centerY, scale);
    } else {
      this.pendingView = { mapId, centerX, centerY, scale };
    }
  }

  /**
   * Shows a pulse at a map point, in the pinger's color with their name. A ping for a map that is not shown yet (a pull
   * that switches maps) waits for it. Outside the view an arrow at the window edge points the way. For a viewer who
   * asked for less motion it is a still ring for the same time instead.
   */
  showPing(mapId: string, x: number, y: number, color: string, name: string): void {
    this.pings.show(mapId, x, y, color, name);
  }

  /**
   * Says how far the panels lie over the board from its left and right edges, so that what is centred or fitted from
   * now on is so in the part they leave in sight. The map stays where it is.
   */
  setCovered(covered: Covered): void {
    this.view.setCovered(covered);
  }

  /** Moves and zooms the view so that {@code (centerX, centerY)} sits at the centre of the part in sight. */
  applyView(centerX: number, centerY: number, scale: number): void {
    this.view.applyView(centerX, centerY, scale);
  }

  /** Fits the whole board in the part in sight. */
  resetView(): void {
    this.view.resetView();
  }

  /**
   * Shows no map: when the one shown is gone (a player's only revealed map was hidden), nothing of it, its picture,
   * tokens, walls or explored fog, may stay on the screen. The next {@link render} shows a map again, fitted anew.
   */
  clear(): void {
    if (this.destroyed || this.mapId === null) {
      return;
    }
    this.pingHold.cancel();
    this.objectMenuPress = null;
    this.pings.dropAll();
    this.mapId = null;
    this.lastState = null;
    this.world.visible = false;
    this.pings.layer.visible = false;
    this.requestRender();
  }

  render(state: RenderState): void {
    if (this.destroyed) {
      return;
    }
    this.world.visible = true;
    this.pings.layer.visible = true;
    this.lastState = state;
    const viewer = this.viewer;
    viewer.isGm = state.isGm;
    viewer.canDraw = state.isGm || state.playersDraw;
    viewer.canMoveAnyToken = state.isGm;
    viewer.playersMoveAnyPc = state.playersMoveAnyPc;
    viewer.doorThickness = state.doorThickness;
    viewer.tokenSnap = state.tokenSnap;
    viewer.myParticipantId = state.myParticipantId;
    if (state.mapId !== this.mapId) {
      this.switchMap(state.mapId);
    }
    // The board is as large as the server says, whatever the picture is; a new size is fitted in the window.
    if (this.view.setBoard(state.originX, state.originY, state.worldWidth, state.worldHeight)) {
      this.map.drawBackground();
      this.view.resetView();
    }
    this.map.sync(state);
    this.floors.sync(state);
    this.floorEditor.draw();
    this.strokes.sync(state);
    this.eraser.strokesChanged();
    this.fog.sync(state);
    this.light.sync(state);
    this.objects.sync(state, this.fog.mask, this.fog.picture, this.turning.id, this.light.shade);
    if (this.walls.sync(state)) {
      this.eraser.draw();
    }
    this.tokens.sync(state, this.fog.mask, this.turning.id);
    this.updateOverhead();
    // The rotate handle follows the selected token or object to where the state put it.
    this.turning.updateHandle();
    this.notes.sync(state);
    this.updateCursor();
    // Apply a shared view last, so it overrides the fit that switchMap or a new board size may have just done. If
    // the window has no size yet (applyView is a no-op) it stays pending and is applied on the next render.
    if (
      this.pendingView &&
      this.pendingView.mapId === state.mapId &&
      this.app.screen.width > 0 &&
      this.app.screen.height > 0
    ) {
      const { centerX, centerY, scale } = this.pendingView;
      this.pendingView = null;
      this.view.applyView(centerX, centerY, scale);
    }
    // Whatever changed (tokens, walls, fog, the picture's place, a switched map) shows on the next frame.
    this.requestRender();
  }

  destroy(): void {
    this.destroyed = true;
    this.renderScheduler.destroy();
    // A still ping's timer would otherwise come back to a board that is gone.
    this.pings.destroy();
    this.pingHold.cancel();
    this.keys.destroy();
    this.app.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.view.destroy();
    // Destroying the app below leaves textures alone: the pictures, state icons and fog are freed here.
    this.textures.forgetAll();
    this.fog.destroy();
    this.light.destroy();
    this.map.destroy();
    this.floors.destroy();
    this.host.removeEventListener('wheel', this.onWheel);
    this.host.removeEventListener('pointerdown', this.onTouchDown, { capture: true });
    this.host.removeEventListener('pointermove', this.onTouchMove, { capture: true });
    this.host.removeEventListener('pointerup', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointercancel', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointerleave', this.onPointerLeave);
    this.host.removeEventListener('contextmenu', this.preventContextMenu);
    this.app.destroy(true, { children: true });
  }

  /**
   * Another map is shown: forget what the user was in the middle of and fit the new board in the window. A drag or
   * turn under way ends where it is, sent to the map it was on: the others were shown it on the way, and would
   * otherwise keep it where the server never put it.
   */
  private switchMap(mapId: string): void {
    // A shared view queued for a different map is stale once we switch elsewhere (e.g. the user picked another tab).
    if (this.pendingView && this.pendingView.mapId !== mapId) {
      this.pendingView = null;
    }
    if (this.mapId !== null) {
      this.finishDrags(); // while mapId is still the map they are on
    }
    this.mapId = mapId;
    this.pingHold.cancel();
    this.objectMenuPress = null;
    this.pings.dropOtherMaps(mapId);
    this.mode = 'none';
    this.lockedPress = null;
    this.groupPressId = null;
    this.box = null;
    this.selectionBox.clear();
    this.view.endPan();
    this.tokens.cancelDrag();
    this.notes.cancel();
    this.objects.cancelDrag();
    this.turning.cancel();
    this.areas.cancel();
    this.strokes.reset();
    this.segments.reset();
    this.floorTool.cancel();
    this.floorEditor.cancel();
    this.preview.clear();
    this.eraser.reset();
    this.view.resetView();
  }

  /** Ends the drag or turn under way as if it were let go, without what a click would do (open, select). */
  private finishDrags(): void {
    if (this.mode === 'drag') {
      this.tokens.finishDrag();
    } else if (this.mode === 'objectDrag') {
      this.objects.finishDrag();
    } else if (this.mode === 'noteDrag') {
      this.notes.finish();
    } else if (this.mode === 'turn') {
      this.turning.end();
    }
  }

  // ---- setup & input ----

  private setup(): void {
    const { app, world } = this;
    world.addChild(
      this.map.backdrop,
      this.map.mapMask,
      this.map.ground,
      this.map.grid,
      this.strokes.layer,
      this.objects.layer,
      this.light.layer,
      this.fog.layer,
      this.tokens.layer,
      this.tokens.names,
      this.walls.layer,
      this.objects.overheadLayer,
      this.eraser.highlight,
      this.notes.layer,
      this.turning.handle,
      this.preview,
      this.selectionBox,
      this.areas.layer,
      this.floorEditor.layer,
    );
    this.map.ground.addChild(this.floors.layer);
    this.selectionBox.eventMode = 'none';
    // Under the interactive stage every visible shape catches the pointer; the preview only draws, so presses go
    // through to the objects and tokens beneath.
    this.preview.eventMode = 'none';
    this.turning.handle.on('pointerdown', this.onRotateHandlePointerDown);
    app.stage.addChild(world, this.pings.layer);
    // Pixi gets the graphics back after the browser took them away, but only draws again when asked.
    app.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.keys.listen();
    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointerdown', this.onPointerDown);
    app.stage.on('globalpointermove', this.onPointerMove);
    app.stage.on('pointerup', this.onPointerUp);
    app.stage.on('pointerupoutside', this.onPointerUp);
    this.host.addEventListener('wheel', this.onWheel, { passive: false });
    // Fingers are followed before Pixi sees them, so a second one pinches instead of starting a drag of its own.
    this.host.addEventListener('pointerdown', this.onTouchDown, { capture: true });
    this.host.addEventListener('pointermove', this.onTouchMove, { capture: true });
    this.host.addEventListener('pointerup', this.onTouchUp, { capture: true });
    this.host.addEventListener('pointercancel', this.onTouchUp, { capture: true });
    this.host.addEventListener('pointerleave', this.onPointerLeave);
    this.host.addEventListener('contextmenu', this.preventContextMenu);
    this.map.drawBackground();
    this.view.resetView();
    this.view.followResize();
    this.requestRender();
  }

  private readonly preventContextMenu = (e: Event): void => e.preventDefault();

  private readonly onContextRestored = (): void => this.requestRender();

  /** The zoom or the whole view changed: what keeps its size on the screen is drawn anew for it. */
  private viewChanged(): void {
    this.tokens.fitNames();
    this.areas.fitToZoom();
    this.floorEditor.draw();
    this.objects.fitToZoom();
    this.map.drawGrid();
    this.turning.updateHandle();
    this.requestRender();
  }

  /**
   * A finger touched the board. The second one starts a pinch: what the first one began is settled first (a token
   * dragged stays where it got to; a line being drawn is dropped), and the second never reaches Pixi, so it cannot
   * start a drag of its own.
   */
  private readonly onTouchDown = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') {
      return;
    }
    const touches = this.view.touches;
    touches.set(e.pointerId, this.view.canvasPoint(e));
    if (touches.size < 2) {
      return;
    }
    e.stopPropagation();
    if (this.mode !== 'pinch') {
      if (this.mode === 'draw') {
        this.strokes.cancel();
        this.mode = 'none';
      } else if (this.mode === 'floorRect') {
        this.floorTool.cancel();
        this.mode = 'none';
      }
      this.pingHold.cancel();
      this.eraser.dropClick();
      this.onPointerUp();
      this.mode = 'pinch';
      this.requestRender();
    }
    this.view.startPinch();
  };

  private readonly onTouchMove = (e: PointerEvent): void => {
    const touches = this.view.touches;
    if (e.pointerType !== 'touch' || !touches.has(e.pointerId)) {
      return;
    }
    touches.set(e.pointerId, this.view.canvasPoint(e));
    if (this.mode === 'pinch') {
      this.view.followPinch();
    }
  };

  /** A finger left the board: the pinch waits for two again, and is over once none are left. */
  private readonly onTouchUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') {
      return;
    }
    const touches = this.view.touches;
    touches.delete(e.pointerId);
    if (this.mode !== 'pinch') {
      return;
    }
    if (touches.size >= 2) {
      this.view.startPinch();
    } else {
      this.view.endPinch();
    }
    if (touches.size === 0) {
      this.mode = 'none';
      this.updateCursor();
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.view.wheel(e);
    this.eraser.draw();
  };

  private readonly onPointerDown = (e: FederatedPointerEvent): void => {
    if (this.mode === 'pinch') {
      return;
    }
    const panButton = e.button === 1 || e.button === 2;
    if (this.pingHold.altPress(e, (press) => this.grabBoard(press))) {
      return;
    }
    if (this.clickDoor(e)) {
      return;
    }
    const { tool, canDraw, isGm } = this.viewer;
    if (tool === 'select' && e.button === 0) {
      this.pingHold.start(e);
      this.grabBoard(e);
    } else if (panButton) {
      this.startPan(e);
    } else if (e.button === 0 && tool === 'pen' && canDraw) {
      this.mode = 'draw';
      this.strokes.start(this.view.toBoard(e.global));
    } else if (e.button === 0 && isLineTool(tool) && canDraw) {
      const minLength = tool === 'grid-line' ? WALL_SNAP / 2 : 4 / this.view.scale;
      this.segments.place(e, minLength, true, (from, to) => this.strokes.line(from, to));
    } else if (e.button === 0 && tool === 'wall' && isGm) {
      this.segments.place(e, WALL_SNAP / 2, true, (from, to) =>
        this.callbacks.addWall('WALL', from.x, from.y, to.x, to.y),
      );
    } else if (e.button === 0 && isDoorTool(tool) && isGm) {
      this.segments.place(e, WALL_SNAP / 2, false, (from, to) =>
        this.callbacks.addWall(wallKindOfTool(tool), from.x, from.y, to.x, to.y),
      );
    } else if (e.button === 0 && tool === 'circle-wall' && isGm) {
      this.segments.place(e, WALL_SNAP / 2, false, (centre, edge) =>
        this.callbacks.addWalls('WALL', circleOf(centre, edge)),
      );
    } else if (e.button === 0 && isFloorTool(tool) && isGm) {
      this.pressFloor(tool, e);
    } else if (e.button === 0 && tool === 'note' && isGm) {
      const p = this.view.toBoard(e.global);
      this.callbacks.placeNote(
        Math.round(this.view.clampX(p.x)),
        Math.round(this.view.clampY(p.y)),
      );
    } else if (e.button === 0 && isEraser(tool)) {
      this.viewer.shiftHeld = e.shiftKey;
      if (this.eraser.active()) {
        this.mode = 'erase';
        this.eraser.pointerOnBoard = this.view.toBoard(e.global);
        this.eraser.press(this.eraser.pointerOnBoard, e.altKey);
      }
    }
    this.requestRender();
  };

  /** A left press with a floor tool. */
  private pressFloor(tool: Tool, e: FederatedPointerEvent): void {
    if (tool === 'floor') {
      this.floorTool.click(e);
    } else if (tool === 'floor-rect') {
      this.mode = 'floorRect';
      this.floorTool.startRectangle(e);
    } else if (tool === 'floor-fill') {
      this.floorTool.fillRoom(e);
    } else if (this.floorEditor.press(e)) {
      this.mode = 'floorDrag';
    } else {
      this.startPan(e);
    }
  }

  /** A left press on the empty board with the select tool: pans, or draws the GM's box with Shift. */
  private grabBoard(press: Press): void {
    if (press.shiftKey && this.viewer.isGm) {
      // A box, once it moves; held still, it is still a ping that pulls the views along.
      const start = this.view.toBoard(press.global);
      this.box = { start, end: start, grown: false, add: press.ctrlKey || press.metaKey };
      this.mode = 'box';
      this.updateCursor();
    } else {
      this.callbacks.selectToken(null);
      this.startPan(press);
    }
  }

  private startPan(press: Press): void {
    this.mode = 'pan';
    this.view.startPan(press.global);
    this.updateCursor();
  }

  private readonly onPointerMove = (e: FederatedPointerEvent): void => {
    if (this.mode === 'pinch') {
      return; // the fingers zoom and pan (onTouchMove)
    }
    // Tracked with every tool, so a held eraser key shows what it would erase before the pointer moves again.
    this.eraser.pointerOnBoard = this.view.toBoard(e.global);
    this.viewer.shiftHeld = e.shiftKey;
    this.eraser.setAlt(e.altKey);
    if (this.eraser.active() && this.mode !== 'erase') {
      this.eraser.draw();
    }
    if (this.objectMenuPress && movedFrom(this.objectMenuPress.start, e.global)) {
      this.objectMenuPress = null;
    }
    if (this.lockedPress && movedFrom(this.lockedPress.start, e.global)) {
      this.lockedPress = null;
    }
    // A press that may still become a ping does not pan or drag until it has clearly moved.
    if (this.pingHold.stillHeld(e)) {
      return;
    }
    const { tool, canDraw, isGm } = this.viewer;
    // While a wall chain is open the preview rubber-bands from the last point to the cursor, with no button held.
    if (this.mode === 'none' && isChainTool(tool) && this.segments.chaining) {
      this.segments.follow(e);
      return;
    }
    // Before the first point of a line, wall or door, still show which end Ctrl would start it from.
    if (this.mode === 'none' && ((isLineTool(tool) && canDraw) || (isWallTool(tool) && isGm))) {
      this.segments.hover(e);
      return;
    }
    if (this.mode === 'none' && isGm && (tool === 'floor' || tool === 'floor-rect')) {
      this.floorTool.follow(e);
      return;
    }
    if (this.mode === 'none' && isGm && tool === 'floor-edit') {
      this.app.canvas.style.cursor =
        this.floorEditor.cursorAt(this.eraser.pointerOnBoard) ?? 'grab';
      return;
    }
    switch (this.mode) {
      case 'pan':
        this.view.panTo(e.global);
        break;
      case 'box':
        this.growBox(e.global);
        break;
      case 'draw':
        this.strokes.extend(this.view.toBoard(e.global));
        break;
      case 'erase':
        this.eraser.eraseAt(this.view.toBoard(e.global), e.altKey);
        break;
      case 'drag':
      case 'objectDrag':
      case 'turn':
        this.dragOrTurn(e.global, e.altKey);
        break;
      case 'noteDrag':
        this.notes.dragTo(e);
        break;
      case 'areaDrag':
        this.areas.dragTo(e);
        break;
      case 'floorRect':
        this.floorTool.follow(e);
        break;
      case 'floorDrag':
        this.floorEditor.dragTo(e);
        break;
      default:
        break;
    }
  };

  private readonly onPointerUp = (): void => {
    if (this.mode === 'pinch') {
      return; // ends once every finger has left (onTouchUp)
    }
    if (this.pingHold.released()) {
      this.lockedPress = null; // an Alt press on a locked object may ping, but does not select it
    }
    if (this.objectMenuPress) {
      const { id, start } = this.objectMenuPress;
      this.objectMenuPress = null;
      if (this.objects.has(id)) {
        this.callbacks.openObjectMenu(id, start.x, start.y);
      }
    }
    const lockedClick = this.lockedPress;
    this.lockedPress = null;
    if (this.mode === 'box') {
      this.endBox(!!lockedClick);
    }
    if (lockedClick && this.objects.has(lockedClick.id)) {
      this.callbacks.selectObject(lockedClick.id);
    }
    if (this.mode === 'draw') {
      this.strokes.finish();
    } else if (this.mode === 'erase') {
      this.eraser.finish();
    } else if (this.mode === 'drag') {
      this.tokens.endDrag();
    } else if (this.mode === 'noteDrag') {
      this.notes.endDrag();
    } else if (this.mode === 'notePress') {
      this.notes.endPress();
    } else if (this.mode === 'objectDrag') {
      const moved = this.objects.endDrag();
      if (this.groupPressId && !moved && this.objects.has(this.groupPressId)) {
        this.callbacks.selectObject(this.groupPressId); // a click on one of several: just it
      }
    } else if (this.mode === 'turn') {
      this.turning.end();
    } else if (this.mode === 'floorRect') {
      this.floorTool.endRectangle();
    } else if (this.mode === 'floorDrag') {
      this.floorEditor.endDrag();
    } else if (this.mode === 'areaDrag') {
      const moved = this.areas.endDrag();
      if (moved) {
        this.callbacks.placementAreaChanged(moved.kind, moved.area);
      }
    }
    this.mode = 'none';
    this.groupPressId = null;
    this.dragPointer = null;
    this.view.endPan();
    this.updateCursor();
    this.requestRender();
  };

  /** The Shift+drag box follows the pointer, once it has clearly moved. */
  private growBox(pointer: Point): void {
    const box = this.box;
    if (!box) {
      return;
    }
    box.end = this.view.toBoard(pointer);
    box.grown = true;
    const unit = 1 / this.view.scale;
    const { left, top, right, bottom } = boxRect(box.start, box.end);
    this.selectionBox
      .clear()
      .rect(left, top, right - left, bottom - top)
      .fill({ color: SELECTION_COLOR, alpha: 0.08 })
      .stroke({ width: 1.5 * unit, color: SELECTION_COLOR });
    this.requestRender();
  }

  /**
   * The Shift+drag box is let go: the objects it touches are selected (with Ctrl/Cmd, along with those already).
   * One that never grew was a Shift+click: on the empty board it clears the selection, as a click does; on a locked
   * object ({@code onLocked}) it leaves that to the object.
   */
  private endBox(onLocked: boolean): void {
    const box = this.box;
    this.box = null;
    this.selectionBox.clear();
    if (!box) {
      return;
    }
    if (box.grown) {
      this.callbacks.selectObjects(this.objects.idsTouching(boxRect(box.start, box.end)), box.add);
    } else if (!onLocked && !box.add) {
      this.callbacks.selectToken(null);
    }
  }

  private readonly onPointerLeave = (): void => {
    this.eraser.leave();
  };

  /** The GM clicked a door with the move tool: opens or closes it, or reveals a secret one. Returns whether it did. */
  private clickDoor(e: FederatedPointerEvent): boolean {
    if (e.button !== 0 || this.viewer.tool !== 'select' || !this.viewer.isGm) {
      return false;
    }
    const walls = this.lastState?.walls ?? [];
    const door = doorAt(walls, this.view.toBoard(e.global), 10 / this.view.scale);
    if (!door) {
      return false;
    }
    if (door.kind === 'SECRET_DOOR' && !door.revealed) {
      this.callbacks.revealSecretDoor(door.id);
    } else {
      this.callbacks.toggleDoor(door.id);
    }
    return true;
  }

  private updateCursor(): void {
    const { tool, canDraw, isGm } = this.viewer;
    let cursor = 'default';
    if (this.mode === 'pan') {
      cursor = 'grabbing';
    } else if (this.mode === 'box') {
      cursor = 'crosshair';
    } else if (
      ((tool === 'pen' || isLineTool(tool)) && canDraw) ||
      (isWallTool(tool) && isGm) ||
      (isFloorTool(tool) && tool !== 'floor-edit' && isGm) ||
      (tool === 'note' && isGm)
    ) {
      cursor = 'crosshair';
    } else if (this.eraser.active()) {
      // The eraser ring drawn at the pointer stands in for the cursor.
      cursor = 'none';
    } else if (tool === 'select' || (tool === 'floor-edit' && isGm)) {
      cursor = 'grab';
    }
    this.app.canvas.style.cursor = cursor;
  }

  /** A press stayed put: it is a ping, and whatever it started (pan, drag, note click) is dropped. */
  private pingFromHold(press: HeldPress): void {
    if (this.destroyed) {
      return;
    }
    this.mode = 'none';
    this.lockedPress = null;
    this.view.endPan();
    this.tokens.cancelDrag();
    this.notes.cancel();
    this.objects.cancelDrag();
    this.updateCursor();
    this.callbacks.ping(press.x, press.y, press.shift || this.viewer.shiftHeld);
  }

  /**
   * Alt snaps a token or object being dragged (and turns an object in steps): pressing or releasing it takes effect
   * without moving the pointer. Held from the press, it counts from when the press has moved enough to be a drag (a
   * press that has not is an Alt+click, which pings if short). The wall part eraser marks half squares with it. Returns
   * whether it took effect.
   */
  private altChanged(alt: boolean): boolean {
    const marked = this.eraser.setAlt(alt);
    if (this.dragPointer && this.isDragging()) {
      this.dragOrTurn(this.dragPointer, alt);
      return true;
    }
    return marked;
  }

  // ---- tokens, objects and notes ----

  private isDragging(): boolean {
    return this.mode === 'drag' || this.mode === 'objectDrag' || this.mode === 'turn';
  }

  /** Follows the pointer (in screen coordinates) with the token or object being dragged or turned. */
  private dragOrTurn(pointer: Point, snap: boolean): void {
    this.dragPointer = pointer.clone();
    if (this.mode === 'drag') {
      this.tokens.dragTo(pointer, snap);
    } else if (this.mode === 'objectDrag') {
      this.objects.dragTo(pointer, snap);
    } else if (this.mode === 'turn') {
      this.turning.turnTo(pointer, snap);
    }
    this.updateOverhead();
  }

  /** The pictures over the tokens follow their objects, and turn see-through over the tokens shown. */
  private updateOverhead(): void {
    this.objects.updateOverhead([...this.tokens.views.values()].map((v) => v.container.position));
  }

  /** The token or object being dragged or turned is gone: the turn, and whatever the pointer was doing, end. */
  private lostGrip(): void {
    this.turning.cancel();
    this.mode = 'none';
  }

  /** Not while a token is dragged or turned: the list would follow the pointer around. */
  private onTokenHover(id: string): void {
    if (this.mode === 'none') {
      this.tokens.hover(id);
    }
  }

  private onTokenPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    this.callbacks.hoverToken(null, 0, 0, 0);
    const view = this.tokens.views.get(id);
    if (!view || !this.tokens.canDrag(view.token)) {
      return; // not the viewer's to move: the board pans as if the token were not there
    }
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      this.callbacks.selectToken(id);
      const centre = this.view.toScreen(view.container.position);
      this.callbacks.openHitPoints(id, centre.x, centre.y);
      return;
    }
    const target = this.viewer.rotateHeld ? this.turning.turnable(id) : null;
    if (target) {
      this.callbacks.selectToken(id);
      this.startTurn(target, e);
      return;
    }
    if (this.pingHold.altPress(e, (press) => this.grabToken(id, container, press))) {
      return;
    }
    this.pingHold.start(e);
    this.grabToken(id, container, e);
  }

  private grabToken(id: string, container: Container, press: Press): void {
    if (container.destroyed) {
      return; // gone, or drawn anew, since the Alt press
    }
    this.mode = 'drag';
    this.dragPointer = null;
    this.tokens.startDrag(id, container, press);
    this.callbacks.selectToken(id);
    this.app.canvas.style.cursor = 'grabbing';
  }

  private onObjectPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button === 2 && this.viewer.isGm) {
      this.objectMenuPress = { id, start: e.global.clone() };
    }
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    if (this.viewer.isGm && (e.ctrlKey || e.metaKey)) {
      e.stopPropagation();
      this.callbacks.toggleObject(id);
      return;
    }
    if (this.objects.isLocked(id)) {
      // Bubbles up, so the board pans as if the object were not there; a click selects it.
      this.lockedPress = { id, start: e.global.clone() };
      return;
    }
    e.stopPropagation();
    const target = this.viewer.rotateHeld ? this.turning.turnable(id) : null;
    if (target) {
      this.callbacks.selectObject(id);
      this.startTurn(target, e);
      return;
    }
    // Doors are drawn above objects, so a door over an object still opens with a click.
    if (
      this.pingHold.altPress(e, (press) => this.grabObject(id, container, press)) ||
      this.clickDoor(e)
    ) {
      return;
    }
    this.pingHold.start(e);
    this.grabObject(id, container, e);
  }

  private grabObject(id: string, container: Container, press: Press): void {
    if (container.destroyed) {
      return; // gone, or drawn anew, since the Alt press
    }
    this.mode = 'objectDrag';
    this.dragPointer = null;
    this.objects.startDrag(id, container, press);
    const { selectedObjectIds } = this.viewer;
    if (selectedObjectIds.size > 1 && selectedObjectIds.has(id)) {
      this.groupPressId = id; // a drag moves them all; a click, on release, selects just it
    } else {
      this.callbacks.selectObject(id);
    }
    this.app.canvas.style.cursor = 'grabbing';
  }

  private onNotePointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up so the board can still be panned
    }
    e.stopPropagation();
    if (this.pingHold.altPress(e, (press) => this.grabNote(id, container, press))) {
      return;
    }
    this.pingHold.start(e);
    this.grabNote(id, container, e);
  }

  private grabNote(id: string, container: Container, press: Press): void {
    if (container.destroyed) {
      return; // gone, or drawn anew, since the Alt press
    }
    if (this.viewer.isGm) {
      this.mode = 'noteDrag';
      this.notes.startDrag(id, container, press);
      this.app.canvas.style.cursor = 'grabbing';
    } else {
      this.mode = 'notePress';
      this.notes.press(id);
    }
  }

  /** The GM pressed a placement area being edited, or one of its corners: it follows the pointer. */
  private onAreaPointerDown(kind: PlacementKind, grip: AreaGrip, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up so the board can still be panned
    }
    e.stopPropagation();
    this.pingHold.cancel();
    this.mode = 'areaDrag';
    this.areas.startDrag(kind, grip, e);
  }

  private readonly onRotateHandlePointerDown = (e: FederatedPointerEvent): void => {
    const target = this.turning.turnable(this.viewer.selectedId);
    if (e.button !== 0 || !target) {
      return;
    }
    e.stopPropagation();
    this.startTurn(target, e);
  };

  private startTurn(target: Turnable, e: FederatedPointerEvent): void {
    this.pingHold.cancel();
    this.mode = 'turn';
    this.dragPointer = null;
    this.turning.start(target, e.global);
    this.app.canvas.style.cursor = 'grabbing';
  }

  // ---- helpers ----

  /**
   * Draws the board on the next animation frame. Everything that changes what is drawn asks for it: the board is
   * only drawn when asked (or while pings animate), and asking several times before the frame draws it once.
   */
  private requestRender(): void {
    this.renderScheduler.request();
  }

  /**
   * The picture at the URL as a texture. Fetched with the session cookie and decoded here: image URLs have no file
   * extension for Pixi to sniff. Kept out of Pixi's own global cache (the `true`), which would hold it after the
   * board is gone: {@link TextureCache} keeps it instead.
   */
  private loadTexture(url: string): Promise<Texture> {
    return this.textures.get(url, async () => {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const bitmap = await createImageBitmap(await response.blob());
      return { texture: Texture.from(bitmap, true), bitmap };
    });
  }

  /**
   * The picture at the URL as a floor's texture: one that repeats, with smaller copies of itself so it does not shimmer
   * zoomed out, and no larger than a floor needs. Apart from the same picture as a map's or token's, which Pixi would make
   * repeat as well, and its edges run into each other.
   */
  private loadFloorTexture(url: string): Promise<Texture> {
    return this.textures.get(textureKey(url), async () => {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const whole = await createImageBitmap(await response.blob());
      const longest = Math.max(whole.width, whole.height);
      let bitmap = whole;
      if (longest > MAX_FLOOR_TEXTURE) {
        const scale = MAX_FLOOR_TEXTURE / longest;
        bitmap = await createImageBitmap(whole, {
          resizeWidth: Math.max(1, Math.round(whole.width * scale)),
          resizeHeight: Math.max(1, Math.round(whole.height * scale)),
          resizeQuality: 'high',
        });
        whole.close();
      }
      const source = new ImageSource({
        resource: bitmap,
        autoGenerateMipmaps: true,
        addressMode: 'repeat',
      });
      return { texture: new Texture({ source }), bitmap };
    });
  }
}

/** Whether the pointer has clearly moved from where it was pressed, so the press is a pan rather than a click. */
function movedFrom(start: Point, pointer: Point): boolean {
  return Math.hypot(pointer.x - start.x, pointer.y - start.y) > PING_HOLD_SLOP_PX;
}

/** The rectangle between two corners, whichever way it was drawn. */
function boxRect(
  a: PointData,
  b: PointData,
): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}
