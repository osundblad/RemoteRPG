import {
  Application,
  Container,
  GlProgram,
  Graphics,
  ImageSource,
  Rectangle,
  Texture,
} from 'pixi.js';
import { fetchPicture } from '../core/picture-fetch';
import { DEFAULT_ERASE_COLORS, EraseColors } from '../core/settings.service';
import type { AreaTemplate, Measure, WallCap, WallThickness } from '../core/models';
import type { ShownWay } from '../pages/board/board-journey';
import type { Brush } from '../travel/brush';
import { LandLayer } from './pixi/land-layer';
import { LandPicture } from './pixi/land-picture';
import { hexCenter, hexCorners } from '../core/hexes';
import { LandTool } from './pixi/land-tool';
import { HexTool } from './pixi/hex-tool';
import { SiteTool } from './pixi/site-tool';
import { drawWay, outlineHex, TravelLayer } from './pixi/travel-layer';
// Pixi compiles shader code with new Function unless this is loaded; the Content-Security-Policy forbids that.
import 'pixi.js/unsafe-eval';
import { PlacementAreas } from './placement-areas';
import { AreaLayer } from './pixi/area-layer';
import { BoardCallbacks, RenderState } from './pixi/board-api';
import { BoardContext, Viewer } from './pixi/board-context';
import { CanvasMoves } from './pixi/canvas-moves';
import { contentBoundsOf } from './pixi/content-bounds';
import { Eraser } from './pixi/eraser';
import { FloorEditor } from './pixi/floor-editor';
import { FloorLayer, textureKey } from './pixi/floor-layer';
import { FloorTool } from './pixi/floor-tool';
import { FogLayer } from './pixi/fog-layer';
import { HatchingLayer } from './pixi/hatching-layer';
import { LightLayer } from './pixi/light-layer';
import { MapLayer } from './pixi/map-layer';
import { MeasureContext, MeasureLayer } from './pixi/measure-layer';
import { ModifierKeys } from './pixi/modifier-keys';
import { NoteLayer } from './pixi/note-layer';
import { ObjectLayer } from './pixi/object-layer';
import { PingHold } from './pixi/ping-hold';
import { PingLayer } from './pixi/ping-layer';
import { Ruler } from './pixi/ruler';
import { MY_TEMPLATE, TemplateContext, TemplateLayer } from './pixi/template-layer';
import { TemplateTool } from './pixi/template-tool';
import { FreehandTool } from './pixi/freehand-tool';
import { SegmentTool } from './pixi/segment-tool';
import { StairsLayer } from './pixi/stairs-layer';
import { StrokeLayer } from './pixi/stroke-layer';
import { TokenLayer } from './pixi/token-layer';
import { isChainTool, Tool } from './pixi/tools';
import { Turning } from './pixi/turning';
import { BoardPointer } from './pixi/board-pointer';
import { BoxSelect } from './pixi/box-select';
import { Covered } from './pixi/view-maths';
import { Viewport } from './pixi/viewport';
import { WallLayer } from './pixi/wall-layer';
import { hideUi, markUi } from './pixi/picture';
import { DEFAULT_SKETCH_OPTIONS, SketchOptions } from './sketch-options';
import { StrokeDrag } from './pixi/stroke-drag';
import { WallDrag } from './pixi/wall-drag';
import { DEFAULT_WALL_WIDTHS } from './pixi/wall-shapes';
import { RenderScheduler } from './render-scheduler';
import { TextureCache } from './texture-cache';
import type { BoardBox, Rect } from './rect';
import { DEFAULT_FADED_NAME_OPACITY, MoveDistances } from '../core/settings.service';

export type { BoardCallbacks, RenderState } from './pixi/board-api';
export { TOKEN_IMAGE_SIZE } from './pixi/board-api';
export type { Tool } from './pixi/tools';
export { catchesWallEnds, ctrlSnapTarget, snapsToGridByDefault } from './pixi/tools';
export { normalizeDegrees } from './pixi/turn-angle';

/** The longest side a floor's texture is kept at, in pixels. */
const MAX_FLOOR_TEXTURE = 2048;

// Pixi's shaders ask for medium precision, which some tablets take for 16 bits: too little for a texture that repeats many times.
GlProgram.defaultOptions.preferredFragmentPrecision = 'highp';

/**
 * PixiJS renderer for the shared board. It is deliberately independent of Angular: it receives plain state via
 * {@link render} and reports user intent through {@link BoardCallbacks}.
 *
 * Layers, bottom to top: backdrop, map, floors, the land of a travel map (which has none of what follows), grid, strokes, objects, light, fog, the map's Dyson hatching (over the
 * fog as the walls are, see {@link HatchingLayer}), tokens, walls, the objects' pictures over the
 * tokens, notes, rotate handle, live preview, and the placement areas or a floor while the GM edits them. Walls sit above the fog
 * so they keep a sharp edge where the soft fog fades out. Objects sit below the fog, so it darkens them just like the
 * map they stand on; a picture over the tokens (a tree's crown, a roof) has the darkness and the fog drawn over it again, and turns
 * see-through while a token is under it.
 *
 * The fog only darkens the map; what players must not know (NPC tokens in the dark, unexplored drawings, walls
 * and doors) is never sent to them by the server in the first place.
 *
 * Each layer, the view and the tools are pieces of their own (in {@code pixi/}). The board creates them, hands them
 * the state to draw, and frees them when it is destroyed; the pointer, fingers and wheel are routed to them by its
 * {@link BoardPointer}.
 */
export class PixiBoard {
  private readonly world = new Container();
  /** The line the pen is drawing, and the segment a line, wall or door tool is about to place. */
  private readonly preview = new Graphics();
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
    playersFrozen: false,
    myParticipantId: '',
    doorThickness: 16,
    wallThickness: 'THIN',
    wallCap: 'ROUND',
    mediumWallThickness: DEFAULT_WALL_WIDTHS.medium,
    thickWallThickness: DEFAULT_WALL_WIDTHS.thick,
    tokenSnap: 'FREE',
    wallsStop: false,
    wallsRoute: false,
    wallsStopMyDrags: false,
    gridShape: 'SQUARES',
    selectedId: null,
    selectedObjectIds: new Set(),
    rotateHeld: false,
    pingOnHold: true,
    fadedNameOpacity: DEFAULT_FADED_NAME_OPACITY,
    moveDistances: 'NONE',
    shiftHeld: false,
  };
  private readonly textures = new TextureCache();
  private readonly view: Viewport;
  private readonly map: MapLayer;
  private readonly land = new LandLayer();
  private readonly landPicture: LandPicture;
  /** How strong the land painted is to show over the picture it is painted over; null while that is not to show. */
  private landShare: number | null = null;
  private readonly landTool: LandTool;
  private readonly hexTool: HexTool;
  private readonly siteTool: SiteTool;
  private readonly travel: TravelLayer;
  /** The hex of a travel map picked, outlined. */
  private readonly pickedOutline = new Graphics();
  private pickedHex: number | null = null;
  private ways: readonly ShownWay[] = [];
  private readonly floors: FloorLayer;
  private readonly floorEditor: FloorEditor;
  private readonly floorTool: FloorTool;
  private readonly strokes: StrokeLayer;
  private readonly objects: ObjectLayer;
  private readonly fog = new FogLayer();
  private readonly hatching: HatchingLayer;
  private readonly light = new LightLayer();
  private readonly stairs: StairsLayer;
  private readonly tokens: TokenLayer;
  private readonly walls: WallLayer;
  private readonly eraser: Eraser;
  private readonly notes: NoteLayer;
  private readonly areas: AreaLayer;
  private readonly turning: Turning;
  private readonly segments: SegmentTool;
  private readonly freehand: FreehandTool;
  private readonly pings: PingLayer;
  private readonly measures: MeasureLayer;
  private readonly ruler: Ruler;
  private readonly templateLayer: TemplateLayer;
  private readonly templateTool: TemplateTool;
  /** The next tool change keeps the viewer's measure: the held ruler key let go of gives the tool back. */
  private keepMeasure = false;
  private readonly pingHold: PingHold;
  private readonly keys: ModifierKeys;
  private readonly canvasMoves: CanvasMoves;
  private readonly boxSelect: BoxSelect;
  private readonly pointer: BoardPointer;

  private landBrush: Brush | null = null;
  private mapId: string | null = null;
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
    this.templateLayer.draw();
    this.measures.draw();
    this.app.render();
    const { x, y, scale } = this.world;
    const { width, height } = this.app.screen;
    this.callbacks.viewShown({ x, y, scale: scale.x, width, height });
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
    this.landPicture = new LandPicture(board, () => this.showLandPicture());
    this.landTool = new LandTool(board, this.land);
    this.hexTool = new HexTool(board, this.land);
    this.travel = new TravelLayer(board);
    this.siteTool = new SiteTool(board, this.land, this.travel);
    this.pickedOutline.eventMode = 'none';
    this.floors = new FloorLayer(board);
    this.floorEditor = new FloorEditor(board, this.floors);
    this.floorTool = new FloorTool(board, this.preview);
    this.strokes = new StrokeLayer(board, this.preview);
    this.objects = new ObjectLayer(board, {
      pointerDown: (id, container, e) => this.pointer.onObjectPointerDown(id, container, e),
      moved: () => this.turning.updateHandle(),
      lost: () => this.pointer.lostGrip(),
    });
    this.stairs = new StairsLayer(board);
    this.tokens = new TokenLayer(board, {
      pointerDown: (id, container, e) => this.pointer.onTokenPointerDown(id, container, e),
      pointerOver: (id) => this.pointer.onTokenHover(id),
      lost: () => this.pointer.lostGrip(),
    });
    this.walls = new WallLayer(this.viewer);
    this.hatching = new HatchingLayer(board);
    this.eraser = new Eraser(board, this.strokes);
    this.notes = new NoteLayer(board, {
      pointerDown: (id, container, e) => this.pointer.onNotePointerDown(id, container, e),
    });
    this.areas = new AreaLayer(board, {
      pointerDown: (kind, grip, e) => this.pointer.onAreaPointerDown(kind, grip, e),
    });
    this.turning = new Turning(board, this.tokens, this.objects);
    this.segments = new SegmentTool(board, this.preview);
    this.freehand = new FreehandTool(board);
    this.pings = new PingLayer(this.view, this.renderScheduler, () => this.mapId);
    this.measures = new MeasureLayer(
      this.view,
      this.renderScheduler,
      () => this.mapId,
      () => this.measureContext(),
      () => this.ruler.showToPlayers(),
    );
    this.ruler = new Ruler(board, this.measures);
    this.templateLayer = new TemplateLayer(
      this.view,
      this.renderScheduler,
      () => this.mapId,
      () => this.templateContext(),
      {
        showMine: () => this.templateTool.showToPlayers(),
        clear: (key) => this.clearTemplateOf(key),
      },
    );
    this.templateTool = new TemplateTool(board, this.templateLayer, this.measures);
    this.pingHold = new PingHold(board, (press) => this.pointer.pingFromHold(press));
    this.keys = new ModifierKeys(host, this.viewer, {
      shiftChanged: () => {
        this.eraser.draw();
        this.segments.redraw();
        this.pointer.shiftChanged();
        this.tokens.modifiersChanged();
      },
      altChanged: (alt) => this.pointer.altChanged(alt),
    });
    this.canvasMoves = new CanvasMoves(app.canvas, app.renderer.events.features);
    this.boxSelect = new BoxSelect(board, this.objects);
    this.pointer = new BoardPointer(board, host, {
      strokes: this.strokes,
      floorTool: this.floorTool,
      floorEditor: this.floorEditor,
      segments: this.segments,
      freehand: this.freehand,
      eraser: this.eraser,
      pingHold: this.pingHold,
      tokens: this.tokens,
      objects: this.objects,
      notes: this.notes,
      areas: this.areas,
      turning: this.turning,
      boxSelect: this.boxSelect,
      wallDrag: new WallDrag(board, this.preview, this.walls),
      strokeDrag: new StrokeDrag(board, this.preview, this.strokes),
      ruler: this.ruler,
      measures: this.measures,
      templates: this.templateTool,
      templateLayer: this.templateLayer,
      stairs: this.stairs,
      land: this.landTool,
      hexes: this.hexTool,
      sites: this.siteTool,
      travel: this.travel,
      updateOverhead: () => this.updateOverhead(),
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
   * Ends the running wall or line polyline, dropping the dangling preview without adding a segment, or drops the freehand
   * wall or the outline of a floor under way. Returns whether there was one, so the caller can decide to swallow the key press that triggered it.
   */
  endWallChain(): boolean {
    return this.pointer.cancelFreehand() || this.segments.end() || this.floorTool.cancel();
  }

  /** Closes the outline of the floor under way back to its first corner. Whether there was one that could be. */
  finishFloor(): boolean {
    return this.floorTool.finish();
  }

  /** Takes back the last corner of the floor under way, or the marked corner of the one edited. Whether there was one. */
  deleteFloorCorner(): boolean {
    return this.floorTool.undoCorner() || this.floorEditor.deleteCorner();
  }

  /** GM: the + Stairs tool in hand, with where the foot was clicked; null when it is not. */
  setStairsInHand(inHand: { foot: { x: number; y: number } | null } | null): void {
    this.stairs.setInHand(inHand);
  }

  /** Whether a press is in progress (a stroke, drag, pan or erase), during which the tool must not change. */
  isBusy(): boolean {
    return this.pointer.busy();
  }

  setTool(tool: Tool): void {
    const changed = tool !== this.viewer.tool;
    this.viewer.tool = tool;
    // Releasing a held eraser ends its drag, and must not hand it a pen; a floor press under way ends too.
    if (changed) {
      this.pointer.toolChanged();
      // Another tool taken takes the viewer's measure away, unless it is the held ruler key giving the tool back.
      if (!this.keepMeasure) {
        this.ruler.clear();
      }
      this.keepMeasure = false;
    }
    if (changed || !isChainTool(tool)) {
      this.segments.end();
    }
    if (changed) {
      this.segments.dropSnap();
      this.floorTool.cancel();
      this.floorEditor.cancel();
    }
    this.floorEditor.draw();
    this.landTool.leave();
    this.hexTool.leave();
    this.siteTool.leave();
    this.showPainting();
    this.showHeights();
    this.pointer.updateCursor();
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
    if (!areas) {
      this.pointer.areasHidden();
    }
    this.requestRender();
  }

  /** The floor selected, for the edit tool; null for none. */
  setSelectedFloor(id: string | null): void {
    this.floorEditor.setSelected(id);
    this.requestRender();
  }

  /** What the GM paints the land of a travel map with; the heights stand in the hexes while those are painted. */
  setLandBrush(brush: Brush | null): void {
    this.landBrush = brush;
    this.landTool.setBrush(brush);
    this.siteTool.setBrush(brush);
    this.pointer.updateCursor();
    this.showHeights();
    this.requestRender();
  }

  /** How strong the land painted shows over the picture it is painted over, up to 1; null hides the picture. */
  setLandShare(share: number | null): void {
    this.landShare = share;
    this.showPainting();
    this.showLandPicture();
    this.requestRender();
  }

  /** The land is as the GM paints it, with no hexes darker, also while the picture under it shows. */
  private showPainting(): void {
    this.land.setPainting(this.viewer.tool === 'land' || this.landShare !== null);
  }

  /** Lets the picture show through the land once it has loaded. */
  private showLandPicture(): void {
    const share = this.landShare;
    this.landPicture.show(share !== null && share < 1);
    this.land.setOverPicture(this.landPicture.visible ? share : null);
  }

  /** The hex of a travel map picked, by its number; null for none. */
  setPickedHex(hex: number | null): void {
    this.pickedHex = hex;
    this.drawPickedHex();
    this.requestRender();
  }

  /** The ways drawn on a travel map, dotted from hex to hex, each in its color. */
  setWays(ways: readonly ShownWay[]): void {
    this.ways = ways;
    this.drawPickedHex();
    this.requestRender();
  }

  /** The hex picked, and the ways, which lie over the land and under the party. */
  private drawPickedHex(): void {
    const g = this.pickedOutline.clear();
    const grid = this.land.land?.grid;
    if (grid) {
      this.ways
        .filter(({ hexes }) => hexes.every((hex) => hex < grid.size))
        .forEach(({ hexes, color }, i) => {
          const middles = hexes.map((hex) => hexCenter(grid.shape, grid.hex(hex)));
          drawWay(g, middles, color, this.view.scale, i);
        });
    }
    if (grid && this.pickedHex !== null && this.pickedHex < grid.size) {
      outlineHex(g, hexCorners(grid.shape, grid.hex(this.pickedHex)), this.view.scale);
    }
  }

  /** Heights show only while they are being painted: with the land tool in hand. */
  private showHeights(): void {
    this.land.showHeights(this.viewer.tool === 'land' && this.landBrush?.what === 'height');
  }

  setPen(color: string, width: number): void {
    this.viewer.penColor = color;
    this.viewer.penWidth = width;
  }

  setWallColor(color: string): void {
    this.viewer.wallColor = color;
  }

  /** The thickness new walls are drawn with (and previewed at). */
  setWallThickness(thickness: WallThickness): void {
    this.viewer.wallThickness = thickness;
  }

  /** The drawings selected with the line select tool, which glow. */
  setSelectedStrokes(ids: readonly string[]): void {
    this.strokes.setSelected(ids);
    this.requestRender();
  }

  /** The walls, doors and windows selected with the wall select tool, which glow. */
  setSelectedWalls(ids: readonly string[]): void {
    this.walls.setSelected(ids);
    this.requestRender();
  }

  /** How new walls' free ends are drawn (and previewed). */
  setWallCap(cap: WallCap): void {
    this.viewer.wallCap = cap;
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

  /** Which dragged PCs/NPCs show how far they went: none, the viewer's own, or every one the viewer sees. */
  setMoveDistances(shown: MoveDistances): void {
    if (shown !== this.viewer.moveDistances) {
      this.viewer.moveDistances = shown;
      this.requestRender();
    }
  }

  /** Whether walls stop the tokens the GM drags, by their own choice. */
  setWallsStopMyDrags(stop: boolean): void {
    this.viewer.wallsStopMyDrags = stop;
    this.tokens.modifiersChanged();
  }

  /** How strongly a PC/NPC name partly covered by another shows, behind it, from 0 (left out) to 1. */
  setFadedNameOpacity(opacity: number): void {
    if (opacity !== this.viewer.fadedNameOpacity) {
      this.viewer.fadedNameOpacity = opacity;
      this.tokens.arrangeNames();
      this.requestRender();
    }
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

  /** Where the pointer is on the map (map coordinates), while it is over the board; null when it is not. */
  pointerOnBoard(): { x: number; y: number } | null {
    const p = this.eraser.pointerOnBoard;
    return p ? { x: p.x, y: p.y } : null;
  }

  /** Center of the visible area in map coordinates; where newly added tokens appear. */
  viewCenter(): { x: number; y: number } {
    return this.view.viewCenter();
  }

  /** The part of the map in the window, in map coordinates. */
  viewRect(): Rect {
    return this.view.viewRect();
  }

  /** The area covered by everything placed on the board, not its picture (see contentBoundsOf). Null when empty. */
  contentBounds(): BoardBox | null {
    const state = this.lastState;
    return state ? contentBoundsOf(state) : null;
  }

  /** The current view: the map point at the center of the window and the zoom. */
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
   * Shows another's measure on the map shown, in their color with their name, or takes it away (no points). One for
   * another map is left: it shows when it moves on after that map is shown.
   */
  showMeasure(mapId: string, measure: Measure, color: string, name: string): void {
    if (mapId !== this.mapId) {
      return;
    }
    const { fromX, fromY, toX, toY } = measure;
    if (fromX === null || fromY === null || toX === null || toY === null) {
      this.measures.remove(measure.participantId);
      return;
    }
    this.measures.set(measure.participantId, {
      mapId,
      line: {
        fromX,
        fromY,
        toX,
        toY,
        ...(measure.fromElevation || measure.toElevation
          ? { fromElevation: measure.fromElevation ?? 0, toElevation: measure.toElevation ?? 0 }
          : {}),
      },
      ended: measure.ended,
      shown: measure.shown,
      color,
      name,
    });
  }

  /**
   * Shows another's area template on the map shown, in their color with their name, or takes it away (no shape). One
   * for another map is left: it shows when it is said again after that map is shown.
   */
  showTemplate(mapId: string, template: AreaTemplate, color: string, name: string): void {
    const { shape, originX, originY, towardX, towardY, size } = template;
    if (
      shape === null ||
      originX === null ||
      originY === null ||
      towardX === null ||
      towardY === null ||
      size === null
    ) {
      this.templateLayer.remove(template.participantId);
      return;
    }
    if (mapId !== this.mapId) {
      return;
    }
    this.templateLayer.set(template.participantId, {
      mapId,
      template: {
        shape,
        origin: {
          x: originX,
          y: originY,
          ...(template.originSize ? { size: template.originSize } : {}),
          ...(template.originTokenId ? { tokenId: template.originTokenId } : {}),
          // From a PC/NPC, as high as its placer saw it; from a point, the ground.
          ...(template.originSize && template.originElevation
            ? { elevation: template.originElevation }
            : {}),
        },
        toward: { x: towardX, y: towardY },
        size,
        ...(template.towardElevation ? { towardElevation: template.towardElevation } : {}),
      },
      ended: template.ended,
      shown: template.shown,
      color,
      name,
    });
  }

  /** Takes the viewer's area template away, being placed or placed (Escape with a shape in hand). Whether there was one. */
  clearTemplate(): boolean {
    return this.pointer.clearTemplate();
  }

  /** A game master took the viewer's area template away, and told everybody: it goes, with nothing more said. */
  dropMyTemplate(): void {
    this.pointer.dropTemplate();
  }

  /** Esc: the viewer's token drag under way ends with the token back where it started. Whether there was one. */
  cancelTokenDrag(): boolean {
    return this.siteTool.cancel() || this.tokens.cancelDragBack();
  }

  /**
   * The waypoint key: where the viewer's dragged token would land now becomes a spot its way goes by. Whether a token
   * is dragged.
   */
  addTokenWaypoint(): boolean {
    return this.tokens.addWaypoint();
  }

  /** Backspace: the last waypoint of the viewer's token drag is taken back. Whether there was one. */
  removeTokenWaypoint(): boolean {
    return this.tokens.removeWaypoint();
  }

  /** Takes the viewer's measure away, under way or let go of (Escape). Whether there was one. */
  clearMeasure(): boolean {
    return this.pointer.clearMeasure();
  }

  /** How many measures the viewer started, so the held ruler key can tell a hold that measured from a tap. */
  measureStarts(): number {
    return this.ruler.starts();
  }

  /** The next tool change keeps the viewer's measure: the held ruler key, let go of, gives the tool back. */
  keepMeasureOnToolChange(): void {
    this.keepMeasure = true;
  }

  /**
   * Says how far the panels lie over the board from its left and right edges, so that what is centered or fitted from
   * now on is so in the part they leave in sight. The map stays where it is.
   */
  setCovered(covered: Covered): void {
    this.view.setCovered(covered);
  }

  /** Moves and zooms the view so that {@code (centerX, centerY)} sits at the center of the part in sight. */
  applyView(centerX: number, centerY: number, scale: number): void {
    this.view.applyView(centerX, centerY, scale);
  }

  /**
   * A picture of the part of the board in sight between the panels, as on the screen (tokens, notes, fog and light
   * too) but without what is only there to work it (see {@link markUi}): no selections, previews, handles, tools'
   * marks or pings, and no pointer, which the canvas never draws. When the grid shows, a hand-drawn one takes its place
   * (see {@link MapLayer.sketchGrid}), kept to the rooms if {@code options} say so; the walls are drawn by hand too,
   * the rock outside them hatched if they say so (the board's own hatching is left out); all in pencil or in pen, as they
   * say. At the screen's resolution, so as sharp as the board
   * looks.
   */
  sketch(options: SketchOptions = DEFAULT_SKETCH_OPTIONS): HTMLCanvasElement {
    const area = this.view.visibleArea();
    const showUi = hideUi(this.app.stage);
    const grid = this.map.grid;
    const gridShown = grid.visible;
    const resolution = this.app.renderer.resolution;
    // The same part of the map, in map pixels, and how many of the picture's pixels go to one.
    const mapArea = this.view.viewRect();
    const pixels = this.view.scale * resolution;
    const walls = this.walls.layer;
    const wallsShown = walls.visible;
    // The grid is rubbed out under the doors and windows, which the board fills over it.
    const openings = wallsShown ? this.walls.openings() : [];
    // The floors tell the rooms from the rock: for the grid kept to the rooms, and the hatching outside the walls.
    const floors = this.lastState?.floors ?? [];
    const sketch = gridShown
      ? this.map.sketchGrid(
          mapArea,
          pixels,
          openings,
          options.gridInRooms ? floors : null,
          options.drawnWith,
        )
      : null;
    grid.visible = false;
    const wallSketch = wallsShown
      ? this.walls.sketch(
          mapArea,
          pixels,
          options.hatching ? floors : [],
          options.drawnWith,
          this.lastState?.hatchingColor ?? null,
        )
      : null;
    walls.visible = false;
    // The board's own hatching is left out: the picture draws its own, in pencil or pen, when it is asked for.
    const hatching = this.hatching.layer;
    const hatchingShown = hatching.visible;
    hatching.visible = false;
    try {
      return this.app.renderer.extract.canvas({
        target: this.app.stage,
        frame: new Rectangle(area.x, area.y, area.width, area.height),
        resolution,
        clearColor: this.app.renderer.background.color,
      }) as HTMLCanvasElement;
    } finally {
      showUi();
      grid.visible = gridShown;
      walls.visible = wallsShown;
      hatching.visible = hatchingShown;
      sketch?.destroy({ texture: true, textureSource: true });
      wallSketch?.destroy({ children: true, texture: true, textureSource: true });
      this.requestRender();
    }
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
    this.pointer.dropMenuPress();
    this.pings.dropAll();
    // The map may be hidden from the viewer now: a word of a measure on it would be refused.
    this.ruler.forget();
    this.measures.dropAll();
    this.templateTool.forget();
    this.templateLayer.dropAll();
    this.mapId = null;
    this.lastState = null;
    this.hatching.sync(null);
    this.world.visible = false;
    this.pings.layer.visible = false;
    this.measures.layer.visible = false;
    this.templateLayer.layer.visible = false;
    this.requestRender();
  }

  render(state: RenderState): void {
    if (this.destroyed) {
      return;
    }
    this.world.visible = true;
    this.pings.layer.visible = true;
    this.measures.layer.visible = true;
    this.templateLayer.layer.visible = true;
    // In a fight, the area templates go when the turn passes: everybody's, as each browser sees the turn pass.
    if (this.lastState?.mapId === state.mapId && this.lastState.turn !== state.turn) {
      this.templateTool.clear();
      this.templateLayer.dropOthers();
    }
    this.lastState = state;
    const viewer = this.viewer;
    viewer.isGm = state.isGm;
    viewer.canDraw = state.isGm || state.playersDraw;
    viewer.canMoveAnyToken = state.isGm;
    viewer.playersMoveAnyPc = state.playersMoveAnyPc;
    viewer.playersFrozen = !state.isGm && state.playersFrozen;
    viewer.doorThickness = state.doorThickness;
    viewer.mediumWallThickness = state.mediumWallThickness;
    viewer.thickWallThickness = state.thickWallThickness;
    viewer.tokenSnap = state.tokenSnap;
    viewer.wallsStop = !state.isGm && state.wallsStopTokens;
    viewer.wallsRoute = viewer.wallsStop && state.wallsRouteTokens;
    viewer.gridShape = state.gridShape;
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
    this.land.sync(state);
    this.landPicture.sync(state);
    this.showLandPicture();
    this.travel.sync(state, this.land.land?.grid ?? null);
    this.drawPickedHex();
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
    this.freehand.sync();
    this.hatching.sync(state);
    this.stairs.sync();
    this.tokens.sync(state, this.fog.mask, this.turning.id);
    this.updateOverhead();
    // The rotate handle follows the selected token or object to where the state put it.
    this.turning.updateHandle();
    this.notes.sync(state);
    this.pointer.updateCursor();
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
    // A still ping's timer would otherwise come back to a board that is gone, and so would a measure's.
    this.pings.destroy();
    this.ruler.forget();
    this.measures.destroy();
    this.templateTool.forget();
    this.templateLayer.destroy();
    this.pingHold.cancel();
    this.keys.destroy();
    this.canvasMoves.destroy();
    this.pointer.destroy();
    this.app.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.view.destroy();
    // Destroying the app below leaves textures alone: the pictures, state icons and fog are freed here.
    this.textures.forgetAll();
    this.fog.destroy();
    this.light.destroy();
    this.map.destroy();
    this.floors.destroy();
    this.hatching.destroy();
    this.land.destroy();
    this.landPicture.destroy();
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
      this.pointer.finishDrags(); // while mapId is still the map they are on
      this.ruler.clear(); // the viewer's measure goes from the map it is on
      this.templateTool.clear(); // and so does their template
    }
    this.measures.dropOthers();
    this.templateLayer.dropOthers();
    this.mapId = mapId;
    this.pingHold.cancel();
    this.pointer.reset();
    this.pings.dropOtherMaps(mapId);
    this.view.endPan();
    this.tokens.cancelDrag();
    this.notes.cancel();
    this.objects.cancelDrag();
    this.turning.cancel();
    this.areas.cancel();
    this.strokes.reset();
    this.segments.reset();
    this.freehand.reset();
    this.floorTool.cancel();
    this.floorEditor.cancel();
    this.preview.clear();
    this.eraser.reset();
    this.view.resetView();
  }

  // ---- setup & input ----

  private setup(): void {
    const { app, world } = this;
    world.addChild(
      this.map.backdrop,
      this.map.mapMask,
      this.map.ground,
      this.landPicture.layer,
      this.land.layer,
      this.pickedOutline,
      this.travel.layer,
      this.map.grid,
      this.strokes.highlight,
      this.strokes.layer,
      this.objects.layer,
      this.light.layer,
      this.fog.layer,
      this.hatching.layer,
      this.templateLayer.fill,
      this.stairs.layer,
      this.tokens.layer,
      this.tokens.names,
      this.tokens.landing,
      this.tokens.front,
      this.walls.highlight,
      this.walls.layer,
      this.objects.overheadLayer,
      this.eraser.highlight,
      this.notes.layer,
      this.turning.handle,
      this.preview,
      this.freehand.layer,
      this.boxSelect.layer,
      this.areas.layer,
      this.floorEditor.layer,
      this.landTool.outline,
      this.hexTool.outline,
      this.siteTool.outline,
    );
    this.map.ground.addChild(this.floors.layer);
    // Only there to work the board: left out of its pictures (see sketch()).
    [
      this.eraser.highlight,
      this.walls.highlight,
      this.strokes.highlight,
      this.turning.handle,
      this.preview,
      this.freehand.layer,
      this.boxSelect.layer,
      this.areas.layer,
      this.floorEditor.layer,
      this.landTool.outline,
      this.hexTool.outline,
      this.siteTool.outline,
      this.pickedOutline,
      this.stairs.layer,
      this.pings.layer,
      this.measures.layer,
      this.templateLayer.fill,
      this.templateLayer.layer,
    ].forEach(markUi);
    // Under the interactive stage every visible shape catches the pointer; the preview only draws, so presses go
    // through to the objects and tokens beneath.
    this.preview.eventMode = 'none';
    app.stage.addChild(world, this.templateLayer.layer, this.measures.layer, this.pings.layer);
    // Pixi gets the graphics back after the browser took them away, but only draws again when asked.
    app.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.keys.listen();
    this.canvasMoves.listen();
    this.pointer.listen();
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
    this.travel.zoomed();
    this.drawPickedHex();
    this.tokens.fitNames();
    this.areas.fitToZoom();
    this.floorEditor.draw();
    this.freehand.draw();
    this.objects.fitToZoom();
    this.stairs.sync();
    this.map.drawGrid();
    this.hatching.fitToZoom();
    this.turning.updateHandle();
    this.requestRender();
  }

  /** The viewer's template, or (a GM) another's, taken away with the × on its plate. */
  private clearTemplateOf(key: string): void {
    if (key === MY_TEMPLATE) {
      this.templateTool.clear();
      return;
    }
    const template = this.templateLayer.get(key);
    if (template) {
      this.callbacks.clearTemplate(template.mapId, key, template.shown);
      this.templateLayer.remove(key);
    }
  }

  /** How distances count on the map shown, and the tokens shown, for the templates drawn; none without a map. */
  private templateContext(): TemplateContext | null {
    const state = this.lastState;
    if (!state) {
      return null;
    }
    return {
      square: state.square,
      rules: {
        diagonals: state.diagonals,
        coneDegrees: state.coneDegrees,
        shape: state.gridShape,
      },
      grid: state.tokenSnap === 'GRID',
      gm: state.measuresPrivate,
      tokens: state.tokens,
      walls: state.walls,
    };
  }

  /** How distances count on the map shown, and the tokens being dragged, for the measures drawn; none without a map. */
  private measureContext(): MeasureContext | null {
    const state = this.lastState;
    if (!state) {
      return null;
    }
    return {
      square: state.square,
      diagonals: state.diagonals,
      shape: state.gridShape,
      private: state.measuresPrivate,
      moves: this.tokens.moves(state.othersDrags, this.viewer.moveDistances),
      blocked: this.tokens.blocked(),
    };
  }

  /** The pictures over the tokens follow their objects, and turn see-through over the tokens shown. */
  private updateOverhead(): void {
    this.objects.updateOverhead([...this.tokens.views.values()].map((v) => v.container.position));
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
   * board is gone: {@link TextureCache} keeps it instead. A picture the server is too busy to send is asked for again
   * a few times ({@link fetchPicture}), until it is no longer shown.
   */
  private loadTexture(url: string): Promise<Texture> {
    return this.textures.get(url, async (signal) => {
      const bitmap = await createImageBitmap(await fetchPicture(url, { signal }));
      return { texture: Texture.from(bitmap, true), bitmap };
    });
  }

  /**
   * The picture at the URL as a floor's texture: one that repeats, with smaller copies of itself so it does not shimmer
   * zoomed out, and no larger than a floor needs. Apart from the same picture as a map's or token's, which Pixi would make
   * repeat as well, and its edges run into each other.
   */
  private loadFloorTexture(url: string): Promise<Texture> {
    return this.textures.get(textureKey(url), async (signal) => {
      const whole = await createImageBitmap(await fetchPicture(url, { signal }));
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
