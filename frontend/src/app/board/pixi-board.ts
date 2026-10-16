import {
  Application,
  Circle,
  Container,
  FederatedPointerEvent,
  Graphics,
  Point,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import {Fog, Note, Stroke, Token, Wall, WallKind} from '../core/models';
import {Bounds} from './board-growth';
import {decodeSights, FogMask} from './fog-mask';
import {distanceToPolyline, distanceToSegment, initials, parseColor} from './geometry';

export type Tool =
  | 'select'
  | 'pen'
  | 'line'
  | 'grid-line'
  | 'eraser'
  | 'wall'
  | 'door'
  | 'secret'
  | 'wall-eraser'
  | 'note';

export interface BoardCallbacks {
  moveToken(id: string, x: number, y: number, done: boolean): void;

  addStroke(points: number[]): void;

  eraseStroke(id: string): void;

  selectToken(id: string | null): void;

  addWall(kind: WallKind, x1: number, y1: number, x2: number, y2: number): void;

  toggleDoor(id: string): void;

  revealSecretDoor(id: string): void;

  removeWall(id: string): void;

  /** GM dropped the note tool on an empty spot: create a note there. */
  placeNote(x: number, y: number): void;

  /** GM drags a note's booklet. */
  moveNote(id: string, x: number, y: number, done: boolean): void;

  /** A booklet was clicked: open its window (reader for players, editor for the GM). */
  openNote(id: string): void;

  /** The pointer entered a booklet (id + page coordinates) or left it (null), for a title tooltip. */
  hoverNote(id: string | null, clientX: number, clientY: number): void;
}

export interface RenderState {
  /** Which map is shown. Switching maps resets the view and drops anything half done. */
  mapId: string;
  /** The board's top left corner in pixels; negative once it has grown up or left. */
  originX: number;
  originY: number;
  /** Size of the board in pixels (70 per square); independent of the picture. */
  worldWidth: number;
  worldHeight: number;
  /** Whether the square grid is drawn over the picture. */
  showGrid: boolean;
  /** Color of the grid lines, #rrggbb. */
  gridColor: string;
  /** How strongly the grid shows, 0.05 to 1. It also fades out by itself when zoomed far out. */
  gridOpacity: number;
  /** The picture is drawn at this multiple of its natural size, from the top left corner of the board. */
  imageScale: number;
  /** Where the top left corner of the picture is, in board pixels. */
  imageOffsetX: number;
  imageOffsetY: number;
  tokens: readonly Token[];
  strokes: readonly Stroke[];
  /** Vision blockers. The GM has all of them; with fog on, players only get the ones they have explored. */
  walls: readonly Wall[];
  /** GM gets every note; players only the revealed ones. */
  notes: readonly Note[];
  /** Null when fog of war is off. */
  fog: Fog | null;
  /** Image URL of the map, or null for an empty board. */
  mapUrl: string | null;

  /** Resolves a token image id to a URL. */
  tokenImageUrl(imageId: string): string;

  myParticipantId: string;
  isGm: boolean;
  /** GM option: players may draw. */
  playersDraw: boolean;
  /** GM option: players may move all PC tokens, not just their own. */
  playersMoveAnyPc: boolean;
  /** GM option: how thick (board pixels) doors are drawn as rectangles. */
  doorThickness: number;
}

interface TokenView {
  container: Container;
  token: Token;
  signature: string;
  selection: Graphics;
}

interface NoteView {
  container: Container;
  note: Note;
}

const TOKEN_RADIUS = 28;
const NOTE_WIDTH = 30;
const NOTE_HEIGHT = 38;
/** How far (board pixels) the pointer must travel before a note press counts as a drag rather than a click. */
const NOTE_DRAG_THRESHOLD = 4;
const GRID_SIZE = 70;
/** Walls snap to half squares so they line up with the grid and with each other. */
const WALL_SNAP = GRID_SIZE / 2;
/** How close (screen pixels) the pointer must be to a line's end for Ctrl to snap onto it. */
const LINE_END_SNAP_PX = 12;
const SNAP_RING_COLOR = 0x4a90d9;
const DEFAULT_WORLD = {x: 0, y: 0, width: 2100, height: 1400};
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const DRAG_SEND_INTERVAL_MS = 40;
const MAX_STROKE_POINTS = 1800;

const WALL_COLOR = 0xff4d4d;
/** The darkness of the fog of war. */
const FOG_COLOR = 0x08080c;
/** Longest side, in texture pixels, of the fog picture with the sharp fields of vision cut out. */
const MAX_FOG_TEXTURE = 2048;
/** Players see the plain walls as brown lines (the GM keeps the red ones). */
const PLAYER_WALL_COLOR = 0x8b5a2b;
const DOOR_COLOR = 0xffa500;
const OPEN_DOOR_COLOR = 0x7ee081;
const SECRET_COLOR = 0xd36bff;
const DASH = 12;
const GAP = 9;

/** Adds a dashed line to the path of {@code g}; the caller strokes it. */
function dashedLine(g: Graphics, x1: number, y1: number, x2: number, y2: number): void {
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (length === 0) {
    return;
  }
  const ux = (x2 - x1) / length;
  const uy = (y2 - y1) / length;
  for (let at = 0; at < length; at += DASH + GAP) {
    const end = Math.min(at + DASH, length);
    g.moveTo(x1 + ux * at, y1 + uy * at).lineTo(x1 + ux * end, y1 + uy * end);
  }
}

/** Cosmetic gap, in world pixels, left at each end of a drawn door so it clearly does not touch the walls. */
const DOOR_END_INSET = 6;

/**
 * The four corners of a door drawn as a rectangle: centred on the segment, as thick as {@code thickness}, and trimmed
 * by {@link DOOR_END_INSET} at each end (purely cosmetic; vision and exploration still use the full segment). Returned
 * flat as [x0,y0, x1,y1, x2,y2, x3,y3] for {@link Graphics.poly}.
 */
function doorRectangle(x1: number, y1: number, x2: number, y2: number, thickness: number): number[] {
  const length = Math.hypot(x2 - x1, y2 - y1);
  // Unit vector along the segment; zero-length doors collapse to a point so there is nothing to trim.
  const ux = length === 0 ? 0 : (x2 - x1) / length;
  const uy = length === 0 ? 0 : (y2 - y1) / length;
  // Pull each end in by the inset, but never past the midpoint of a very short door.
  const inset = Math.min(DOOR_END_INSET, length / 2);
  const ax = x1 + ux * inset;
  const ay = y1 + uy * inset;
  const bx = x2 - ux * inset;
  const by = y2 - uy * inset;
  // Perpendicular unit vector, scaled to half the thickness.
  const hx = -uy * (thickness / 2);
  const hy = ux * (thickness / 2);
  return [ax + hx, ay + hy, bx + hx, by + hy, bx - hx, by - hy, ax - hx, ay - hy];
}

/** Adds the four edges of a rectangle (flat corners) as dashed lines to the path of {@code g}; caller strokes. */
function dashedRectangle(g: Graphics, c: number[]): void {
  dashedLine(g, c[0], c[1], c[2], c[3]);
  dashedLine(g, c[2], c[3], c[4], c[5]);
  dashedLine(g, c[4], c[5], c[6], c[7]);
  dashedLine(g, c[6], c[7], c[0], c[1]);
}

/**
 * Marks a (revealed) secret door so it stands apart from an ordinary door: a thick purple dashed outline around
 * the given door rectangle and a small purple diamond at its centre. Both are in {@link SECRET_COLOR}, independent
 * of the door's open/closed fill, so the "secret" cue reads at any zoom. Caller has already filled the body.
 */
function secretDoorMark(g: Graphics, corners: number[], thickness: number): void {
  dashedRectangle(g, corners);
  g.stroke({width: 3, color: SECRET_COLOR, alpha: 1});
  const cx = (corners[0] + corners[2] + corners[4] + corners[6]) / 4;
  const cy = (corners[1] + corners[3] + corners[5] + corners[7]) / 4;
  const r = Math.max(5, thickness * 0.45);
  g.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]).fill({color: SECRET_COLOR, alpha: 1});
}

type Mode = 'none' | 'pan' | 'draw' | 'erase' | 'drag' | 'wall' | 'noteDrag' | 'notePress';

/**
 * PixiJS renderer for the shared board. It is deliberately independent of Angular: it receives plain state via
 * {@link render} and reports user intent through {@link BoardCallbacks}.
 *
 * Layers, bottom to top: backdrop, map, grid, strokes, fog, tokens, walls, live preview. Walls sit above the fog so
 * they keep a sharp edge where the soft fog fades out.
 *
 * The fog only darkens the map; what players must not know (NPC tokens in the dark, unexplored drawings, walls
 * and doors) is never sent to them by the server in the first place.
 */
export class PixiBoard {
  private readonly fogLayer = new Container();
  private readonly wallLayer = new Graphics();

  private readonly world = new Container();
  private readonly backdrop = new Graphics();
  private readonly grid = new Graphics();
  private readonly mapLayer = new Container();
  /** The picture is cut off at the edge of the board, so it never shows outside the fog. */
  private readonly mapMask = new Graphics();
  private readonly strokeLayer = new Container();
  private readonly tokenLayer = new Container();
  private readonly noteLayer = new Container();
  private readonly preview = new Graphics();

  private readonly tokenViews = new Map<string, TokenView>();
  private readonly noteViews = new Map<string, NoteView>();
  private readonly strokeViews = new Map<string, Graphics>();
  private readonly pendingStrokes = new Set<Graphics>();
  private readonly erasing = new Set<string>();
  private readonly textures = new Map<string, Promise<Texture>>();

  private fogMask: FogMask | null = null;
  private fogSprite: Sprite | null = null;
  private wallSignature = '';
  private wallDraft: { x1: number; y1: number; x2: number; y2: number } | null = null;
  /**
   * The running end of a wall or straight-line polyline: each click drops a connected segment from here, so the
   * chain keeps going without re-clicking the start. Null when no chain is in progress. Escape or Space ends it.
   */
  private wallAnchor: { x: number; y: number } | null = null;
  /** The line end the next straight-line point snaps to while Ctrl is held; ringed in the preview. */
  private lineSnap: { x: number; y: number } | null = null;

  /** Zoom the grid lines were drawn for. */
  private gridScale = 0;
  private gridColor = '#ffffff';
  private gridOpacity = 0.5;
  private worldSize = {...DEFAULT_WORLD};
  private mapUrl: string | null = null;
  private mapRequest = 0;
  private mapId: string | null = null;

  private tool: Tool = 'select';
  private penColor = '#ff3b30';
  private wallColor = '#000000';
  private penWidth = 4;
  private isGm = false;
  private canDraw = false;
  private canMoveAnyToken = false;
  private playersMoveAnyPc = false;
  private myParticipantId = '';
  /** GM option: how thick (board pixels) doors are drawn as rectangles. */
  private doorThickness = 16;
  private selectedId: string | null = null;

  private mode: Mode = 'none';
  private panStart: { pointer: Point; position: Point } | null = null;
  private drawing: number[] = [];
  private drag: { id: string; offset: Point; lastSent: number; x: number; y: number } | null = null;
  private noteDrag: {
    id: string;
    offset: Point;
    lastSent: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;
  private noteClickId: string | null = null;
  /** A shared view waiting for its map to be shown; applied at the end of render() so a map switch cannot discard it. */
  private pendingView: { mapId: string; centerX: number; centerY: number; scale: number } | null = null;
  private lastState: RenderState | null = null;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
    private readonly callbacks: BoardCallbacks,
  ) {
  }

  static async create(host: HTMLElement, callbacks: BoardCallbacks): Promise<PixiBoard> {
    const app = new Application();
    await app.init({
      resizeTo: host,
      background: 0x16171c,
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
   * Ends the running wall or line polyline, dropping the dangling preview without adding a segment. Returns whether a chain
   * was actually open, so the caller can decide to swallow the key press that triggered it.
   */
  endWallChain(): boolean {
    if (!this.wallAnchor) {
      return false;
    }
    this.wallAnchor = null;
    this.wallDraft = null;
    this.lineSnap = null;
    this.preview.clear();
    return true;
  }

  setTool(tool: Tool): void {
    const changed = tool !== this.tool;
    this.tool = tool;
    if (changed || !this.isChainTool()) {
      this.endWallChain();
    }
    if (changed && this.lineSnap) {
      this.lineSnap = null;
      this.preview.clear();
    }
    this.updateCursor();
    this.tokenViews.forEach((view) => this.applyInteractivity(view));
    this.noteViews.forEach((view) => this.applyNoteInteractivity(view));
  }

  setPen(color: string, width: number): void {
    this.penColor = color;
    this.penWidth = width;
  }

  setWallColor(color: string): void {
    this.wallColor = color;
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    this.tokenViews.forEach((view) => (view.selection.visible = view.token.id === id));
  }

  /** Centre of the visible area in map coordinates; where newly added tokens appear. */
  viewCenter(): { x: number; y: number } {
    const p = this.world.toLocal(new Point(this.app.screen.width / 2, this.app.screen.height / 2));
    return {x: Math.round(this.clampX(p.x)), y: Math.round(this.clampY(p.y))};
  }

  /**
   * The area covered by everything on the board: tokens, notes, walls, drawings and the picture as it is scaled and
   * placed. Null when the board is empty.
   */
  contentBounds(): Bounds | null {
    const state = this.lastState;
    if (!state) {
      return null;
    }
    let bounds: Bounds | null = null;
    const add = (minX: number, minY: number, maxX: number, maxY: number): void => {
      bounds = bounds
        ? {
          minX: Math.min(bounds.minX, minX),
          minY: Math.min(bounds.minY, minY),
          maxX: Math.max(bounds.maxX, maxX),
          maxY: Math.max(bounds.maxY, maxY),
        }
        : {minX, minY, maxX, maxY};
    };
    for (const token of state.tokens) {
      add(token.x - TOKEN_RADIUS, token.y - TOKEN_RADIUS, token.x + TOKEN_RADIUS, token.y + TOKEN_RADIUS);
    }
    for (const note of state.notes) {
      add(note.x - NOTE_WIDTH / 2, note.y - NOTE_HEIGHT / 2, note.x + NOTE_WIDTH / 2, note.y + NOTE_HEIGHT / 2);
    }
    for (const wall of state.walls) {
      add(Math.min(wall.x1, wall.x2), Math.min(wall.y1, wall.y2), Math.max(wall.x1, wall.x2), Math.max(wall.y1, wall.y2));
    }
    for (const stroke of state.strokes) {
      for (let i = 0; i + 1 < stroke.points.length; i += 2) {
        add(stroke.points[i], stroke.points[i + 1], stroke.points[i], stroke.points[i + 1]);
      }
    }
    const picture = this.mapLayer.children[0];
    if (picture instanceof Sprite) {
      const x = state.imageOffsetX;
      const y = state.imageOffsetY;
      add(x, y, x + picture.texture.width * state.imageScale, y + picture.texture.height * state.imageScale);
    }
    return bounds;
  }

  /** The current view: the map point at the centre of the window and the zoom. */
  getView(): { centerX: number; centerY: number; scale: number } {
    const p = this.world.toLocal(new Point(this.app.screen.width / 2, this.app.screen.height / 2));
    return {centerX: p.x, centerY: p.y, scale: this.world.scale.x};
  }

  /**
   * Shows a shared view (the GM's, when a player follows). If it is for the map already shown it is applied at once;
   * otherwise it is remembered and applied right after the pending map switch, so the default fit does not win the
   * race. This avoids the "camera moved but stayed on my map" glitch of applying the view on a timer.
   */
  showView(mapId: string, centerX: number, centerY: number, scale: number): void {
    if (mapId === this.mapId) {
      this.pendingView = null;
      this.applyView(centerX, centerY, scale);
    } else {
      this.pendingView = {mapId, centerX, centerY, scale};
    }
  }

  /** Moves and zooms the view so that {@code (centerX, centerY)} sits at the centre of the window. */
  applyView(centerX: number, centerY: number, scale: number): void {
    const {width, height} = this.app.screen;
    if (width === 0 || height === 0) {
      return;
    }
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
    this.world.scale.set(clamped);
    this.world.position.set(width / 2 - centerX * clamped, height / 2 - centerY * clamped);
    this.drawGrid();
  }

  resetView(): void {
    const {width, height} = this.app.screen;
    if (width === 0 || height === 0) {
      return;
    }
    const board = this.worldSize;
    const scale = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, Math.min(width / board.width, height / board.height) * 0.95),
    );
    this.world.scale.set(scale);
    this.world.position.set(
      (width - board.width * scale) / 2 - board.x * scale,
      (height - board.height * scale) / 2 - board.y * scale,
    );
    this.drawGrid();
  }

  render(state: RenderState): void {
    if (this.destroyed) {
      return;
    }
    this.lastState = state;
    this.isGm = state.isGm;
    this.canDraw = state.isGm || state.playersDraw;
    this.canMoveAnyToken = state.isGm;
    this.playersMoveAnyPc = state.playersMoveAnyPc;
    this.doorThickness = state.doorThickness;
    this.myParticipantId = state.myParticipantId;
    if (state.mapId !== this.mapId) {
      this.switchMap(state.mapId);
    }
    this.syncWorldSize(state);
    this.grid.visible = state.showGrid;
    this.setGridColor(state.gridColor);
    this.setGridOpacity(state.gridOpacity);
    this.mapLayer.scale.set(state.imageScale);
    this.mapLayer.position.set(state.imageOffsetX, state.imageOffsetY);
    this.syncMap(state);
    this.syncStrokes(state);
    this.syncFog(state);
    this.syncWalls(state);
    this.syncTokens(state);
    this.syncNotes(state);
    this.updateCursor();
    // Apply a shared view last, so it overrides the fit that switchMap/syncWorldSize may have just done. If the
    // window has no size yet (applyView is a no-op) it stays pending and is applied on the next render.
    if (
      this.pendingView &&
      this.pendingView.mapId === state.mapId &&
      this.app.screen.width > 0 &&
      this.app.screen.height > 0
    ) {
      const {centerX, centerY, scale} = this.pendingView;
      this.pendingView = null;
      this.applyView(centerX, centerY, scale);
    }
  }

  /** Another map is shown: forget what the user was in the middle of and fit the new board in the window. */
  private switchMap(mapId: string): void {
    // A shared view queued for a different map is stale once we switch elsewhere (e.g. the user picked another tab).
    if (this.pendingView && this.pendingView.mapId !== mapId) {
      this.pendingView = null;
    }
    this.mapId = mapId;
    this.mode = 'none';
    this.panStart = null;
    this.drag = null;
    this.noteDrag = null;
    this.noteClickId = null;
    this.drawing = [];
    this.wallDraft = null;
    this.wallAnchor = null;
    this.preview.clear();
    [...this.pendingStrokes].forEach((g) => this.dropPending(g));
    this.erasing.clear();
    this.resetView();
  }

  destroy(): void {
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.host.removeEventListener('wheel', this.onWheel);
    this.host.removeEventListener('contextmenu', this.preventContextMenu);
    this.app.destroy(true, {children: true});
  }

  // ---- setup & input ----

  private setup(): void {
    const {app, world} = this;
    world.addChild(
      this.backdrop,
      this.mapMask,
      this.mapLayer,
      this.grid,
      this.strokeLayer,
      this.fogLayer,
      this.tokenLayer,
      this.wallLayer,
      this.noteLayer,
      this.preview,
    );
    this.tokenLayer.sortableChildren = false;
    this.noteLayer.sortableChildren = false;
    app.stage.addChild(world);
    app.stage.eventMode = 'static';
    app.stage.hitArea = app.screen;
    app.stage.on('pointerdown', this.onPointerDown);
    app.stage.on('globalpointermove', this.onPointerMove);
    app.stage.on('pointerup', this.onPointerUp);
    app.stage.on('pointerupoutside', this.onPointerUp);
    this.host.addEventListener('wheel', this.onWheel, {passive: false});
    this.host.addEventListener('contextmenu', this.preventContextMenu);
    this.drawWorldBackground();
    this.resetView();
    // When the board gets more or less room (a tab bar appears, the window changes) the middle of the view stays
    // put instead of the top left corner.
    let previous = {width: app.screen.width, height: app.screen.height};
    app.renderer.on('resize', (width: number, height: number) => {
      world.position.x += (width - previous.width) / 2;
      world.position.y += (height - previous.height) / 2;
      previous = {width, height};
    });
    // Pixi's resizeTo only reacts to window resizes; watch the host too so folding the side panel (or showing the
    // tab bar) lets the board reclaim the freed space instead of leaving it blank.
    this.resizeObserver = new ResizeObserver(() => app.resize());
    this.resizeObserver.observe(this.host);
  }

  private readonly preventContextMenu = (e: Event): void => e.preventDefault();

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.app.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const oldScale = this.world.scale.x;
    const newScale = Math.max(
      MIN_ZOOM,
      Math.min(MAX_ZOOM, oldScale * Math.exp(-e.deltaY * 0.0015)),
    );
    const ratio = newScale / oldScale;
    this.world.position.set(px - (px - this.world.x) * ratio, py - (py - this.world.y) * ratio);
    this.world.scale.set(newScale);
    this.drawGrid();
  };

  private readonly onPointerDown = (e: FederatedPointerEvent): void => {
    const panButton = e.button === 1 || e.button === 2;
    if (e.button === 0 && this.tool === 'select' && this.isGm) {
      const door = this.doorAt(this.world.toLocal(e.global));
      if (door) {
        if (door.kind === 'SECRET_DOOR' && !door.revealed) {
          this.callbacks.revealSecretDoor(door.id);
        } else {
          this.callbacks.toggleDoor(door.id);
        }
        return;
      }
    }
    if (panButton || (this.tool === 'select' && e.button === 0)) {
      if (this.tool === 'select' && e.button === 0) {
        this.callbacks.selectToken(null);
      }
      this.mode = 'pan';
      this.panStart = {pointer: e.global.clone(), position: this.world.position.clone()};
      this.updateCursor();
    } else if (e.button === 0 && this.tool === 'pen' && this.canDraw) {
      const p = this.world.toLocal(e.global);
      this.mode = 'draw';
      this.drawing = [p.x, p.y];
      this.drawPreview();
    } else if (e.button === 0 && this.isLineTool() && this.canDraw) {
      // Like a wall chain: each click drops a straight segment from the previous point (grid-snapped for Grid line).
      const p = this.linePoint(e);
      const minLength = this.tool === 'grid-line' ? WALL_SNAP / 2 : 4 / this.world.scale.x;
      if (this.wallAnchor && Math.hypot(p.x - this.wallAnchor.x, p.y - this.wallAnchor.y) >= minLength) {
        this.drawing = [this.wallAnchor.x, this.wallAnchor.y, p.x, p.y];
        this.drawPreview();
        this.finishStroke();
      }
      this.wallAnchor = p;
      this.wallDraft = {x1: p.x, y1: p.y, x2: p.x, y2: p.y};
      this.drawWallDraft();
    } else if (e.button === 0 && this.tool === 'wall' && this.isGm) {
      // A wall is a connected chain: each click drops a segment from the previous point and keeps going until the
      // GM presses Escape or Space. No drag mode, so the chain survives the pointer release.
      const p = this.snapToWallGrid(this.world.toLocal(e.global), e.altKey);
      if (this.wallAnchor && Math.hypot(p.x - this.wallAnchor.x, p.y - this.wallAnchor.y) >= WALL_SNAP / 2) {
        this.callbacks.addWall('WALL', this.wallAnchor.x, this.wallAnchor.y, p.x, p.y);
      }
      this.wallAnchor = p;
      this.wallDraft = {x1: p.x, y1: p.y, x2: p.x, y2: p.y};
      this.drawWallDraft();
    } else if (e.button === 0 && this.isWallTool() && this.isGm) {
      const p = this.snapToWallGrid(this.world.toLocal(e.global), e.altKey);
      this.mode = 'wall';
      this.wallDraft = {x1: p.x, y1: p.y, x2: p.x, y2: p.y};
      this.drawWallDraft();
    } else if (e.button === 0 && this.tool === 'note' && this.isGm) {
      const p = this.world.toLocal(e.global);
      this.callbacks.placeNote(Math.round(this.clampX(p.x)), Math.round(this.clampY(p.y)));
    } else if (
      e.button === 0 &&
      ((this.tool === 'eraser' && this.canDraw) || (this.tool === 'wall-eraser' && this.isGm))
    ) {
      this.mode = 'erase';
      this.eraseAt(this.world.toLocal(e.global));
    }
  };

  private readonly onPointerMove = (e: FederatedPointerEvent): void => {
    // While a wall chain is open the preview rubber-bands from the last point to the cursor, with no button held.
    if (this.mode === 'none' && this.isChainTool() && this.wallAnchor) {
      const p = this.isLineTool() ? this.linePoint(e) : this.snapToWallGrid(this.world.toLocal(e.global), e.altKey);
      this.wallDraft = {x1: this.wallAnchor.x, y1: this.wallAnchor.y, x2: p.x, y2: p.y};
      this.drawWallDraft();
      return;
    }
    // Before the first point of a line, still show which end Ctrl would start it from.
    if (this.mode === 'none' && this.isLineTool() && this.canDraw) {
      this.linePoint(e);
      this.preview.clear();
      this.drawSnapRing();
      return;
    }
    switch (this.mode) {
      case 'pan':
        if (this.panStart) {
          this.world.position.set(
            this.panStart.position.x + e.global.x - this.panStart.pointer.x,
            this.panStart.position.y + e.global.y - this.panStart.pointer.y,
          );
        }
        break;
      case 'draw': {
        const p = this.world.toLocal(e.global);
        const n = this.drawing.length;
        const minDistance = 2 / this.world.scale.x;
        if (Math.hypot(p.x - this.drawing[n - 2], p.y - this.drawing[n - 1]) >= minDistance) {
          this.drawing.push(p.x, p.y);
          this.drawPreview();
          if (this.drawing.length / 2 >= MAX_STROKE_POINTS) {
            this.finishStroke();
            this.mode = 'draw';
            this.drawing = [p.x, p.y];
          }
        }
        break;
      }
      case 'erase':
        this.eraseAt(this.world.toLocal(e.global));
        break;
      case 'wall':
        if (this.wallDraft) {
          const p = this.snapToWallGrid(this.world.toLocal(e.global), e.altKey);
          this.wallDraft.x2 = p.x;
          this.wallDraft.y2 = p.y;
          this.drawWallDraft();
        }
        break;
      case 'drag':
        this.dragTo(e);
        break;
      case 'noteDrag':
        this.dragNoteTo(e);
        break;
      default:
        break;
    }
  };

  private readonly onPointerUp = (): void => {
    if (this.mode === 'draw') {
      this.finishStroke();
    } else if (this.mode === 'wall' && this.wallDraft) {
      const {x1, y1, x2, y2} = this.wallDraft;
      if (Math.hypot(x2 - x1, y2 - y1) >= WALL_SNAP / 2) {
        this.callbacks.addWall(this.wallKindOfTool(), x1, y1, x2, y2);
      }
      this.wallDraft = null;
      this.preview.clear();
    } else if (this.mode === 'drag' && this.drag) {
      const {id, x, y} = this.drag;
      this.callbacks.moveToken(id, x, y, true);
      this.drag = null;
    } else if (this.mode === 'noteDrag' && this.noteDrag) {
      // A click (no real movement) opens the note; an actual drag settles its new position.
      const {id, x, y, moved} = this.noteDrag;
      if (moved) {
        this.callbacks.moveNote(id, x, y, true);
      } else {
        this.callbacks.openNote(id);
      }
      this.noteDrag = null;
    } else if (this.mode === 'notePress') {
      if (this.noteClickId) {
        this.callbacks.openNote(this.noteClickId);
      }
      this.noteClickId = null;
    }
    this.mode = 'none';
    this.panStart = null;
    this.updateCursor();
  };

  private updateCursor(): void {
    let cursor = 'default';
    if (this.mode === 'pan') {
      cursor = 'grabbing';
    } else if (
      ((this.tool === 'pen' || this.isLineTool()) && this.canDraw) ||
      (this.isWallTool() && this.isGm) ||
      (this.tool === 'note' && this.isGm)
    ) {
      cursor = 'crosshair';
    } else if (
      (this.tool === 'eraser' && this.canDraw) ||
      (this.tool === 'wall-eraser' && this.isGm)
    ) {
      cursor = 'cell';
    } else if (this.tool === 'select') {
      cursor = 'grab';
    }
    this.app.canvas.style.cursor = cursor;
  }

  // ---- drawing ----

  private drawPreview(): void {
    this.preview.clear();
    this.paintStroke(this.preview, this.penColor, this.penWidth, this.drawing);
  }

  private finishStroke(): void {
    if (this.drawing.length >= 2) {
      this.callbacks.addStroke(this.drawing.map((v) => Math.round(v * 100) / 100));
      // Keep the preview on screen until the server echo arrives, so the line does not flicker away.
      const finished = this.preview.clone();
      this.strokeLayer.addChild(finished);
      this.pendingStrokes.add(finished);
      setTimeout(() => this.dropPending(finished), 3000);
    }
    this.preview.clear();
    this.drawing = [];
  }

  private dropPending(graphics: Graphics): void {
    if (this.pendingStrokes.delete(graphics) && !graphics.destroyed) {
      graphics.destroy();
    }
  }

  private paintStroke(
    g: Graphics,
    colorHex: string,
    width: number,
    points: readonly number[],
  ): void {
    const {color, alpha} = parseColor(colorHex);
    if (points.length === 2) {
      g.circle(points[0], points[1], width / 2).fill({color, alpha});
      return;
    }
    g.moveTo(points[0], points[1]);
    for (let i = 2; i + 1 < points.length; i += 2) {
      g.lineTo(points[i], points[i + 1]);
    }
    g.stroke({width, color, alpha, cap: 'round', join: 'round'});
  }

  private eraseAt(p: Point): void {
    const slack = 8 / this.world.scale.x;
    if (this.tool === 'wall-eraser') {
      for (const wall of this.lastState?.walls ?? []) {
        if (distanceToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2) <= slack) {
          this.callbacks.removeWall(wall.id);
        }
      }
      return;
    }

    // Players only erase drawings made by players.
    this.strokeViews.forEach((view, id) => {
      const stroke = this.lastState?.strokes.find((s) => s.id === id);
      if (!stroke || this.erasing.has(id) || (!this.isGm && !stroke.playerDrawn)) {
        return;
      }
      if (distanceToPolyline(p.x, p.y, stroke.points) <= stroke.width / 2 + slack) {
        this.erasing.add(id);
        view.visible = false;
        this.callbacks.eraseStroke(id);
        // If the server rejects the erase, bring the stroke back.
        setTimeout(() => {
          this.erasing.delete(id);
          const existing = this.strokeViews.get(id);
          if (existing && !existing.destroyed) {
            existing.visible = true;
          }
        }, 2500);
      }
    });
  }

  // ---- walls ----

  private snapToWallGrid(p: Point, free: boolean): { x: number; y: number } {
    const snap = (v: number) => (free ? Math.round(v) : Math.round(v / WALL_SNAP) * WALL_SNAP);
    return {x: this.clampX(snap(p.x)), y: this.clampY(snap(p.y))};
  }

  /** Tools that build a connected chain of segments, one click per point. */
  private isChainTool(): boolean {
    return this.tool === 'wall' || this.isLineTool();
  }

  private isLineTool(): boolean {
    return this.tool === 'line' || this.tool === 'grid-line';
  }

  /**
   * Where a straight line point lands. Ctrl (Cmd on a Mac) puts it exactly on the end of a nearby line, before any
   * other snapping. Alt flips the tool's snapping: Line snaps to the half-square grid while it is held, Grid line
   * places freely. A point that is not snapped keeps the segment horizontal, vertical or at 45° while Shift is held;
   * snapping wins when both apply.
   */
  private linePoint(e: FederatedPointerEvent): { x: number; y: number } {
    const p = this.world.toLocal(e.global);
    this.lineSnap =
      e.ctrlKey || e.metaKey ? this.nearestLineEnd(p, LINE_END_SNAP_PX / this.world.scale.x) : null;
    if (this.lineSnap) {
      return this.lineSnap;
    }
    const snap = (this.tool === 'grid-line') !== e.altKey;
    if (!snap && e.shiftKey && this.wallAnchor) {
      return this.lockAngle(this.wallAnchor, p);
    }
    return this.snapToWallGrid(p, !snap);
  }

  /** The end of a drawn line within {@code radius} of {@code p}, nearest first; never the point being drawn from. */
  private nearestLineEnd(p: Point, radius: number): { x: number; y: number } | null {
    const anchor = this.wallAnchor;
    let best: { x: number; y: number } | null = null;
    let bestDistance = radius;
    for (const stroke of this.lastState?.strokes ?? []) {
      const n = stroke.points.length;
      for (const i of [0, n - 2]) {
        const x = stroke.points[i];
        const y = stroke.points[i + 1];
        if (anchor && Math.hypot(x - anchor.x, y - anchor.y) < 0.5) {
          continue;
        }
        const distance = Math.hypot(p.x - x, p.y - y);
        if (distance <= bestDistance) {
          best = {x, y};
          bestDistance = distance;
        }
      }
    }
    return best;
  }

  /** Rings the line end the next point will snap to, on top of whatever the preview shows. */
  private drawSnapRing(): void {
    if (this.lineSnap) {
      const scale = this.world.scale.x;
      this.preview
        .circle(this.lineSnap.x, this.lineSnap.y, 8 / scale)
        .stroke({width: 2 / scale, color: SNAP_RING_COLOR});
    }
  }

  /** {@code p} moved onto the nearest horizontal, vertical or 45° line through {@code from}. */
  private lockAngle(from: { x: number; y: number }, p: { x: number; y: number }): { x: number; y: number } {
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step;
    const length = (p.x - from.x) * Math.cos(angle) + (p.y - from.y) * Math.sin(angle);
    return {
      x: this.clampX(Math.round(from.x + Math.cos(angle) * length)),
      y: this.clampY(Math.round(from.y + Math.sin(angle) * length)),
    };
  }

  private isWallTool(): boolean {
    return this.tool === 'wall' || this.tool === 'door' || this.tool === 'secret';
  }

  private wallKindOfTool(): WallKind {
    return this.tool === 'door' ? 'DOOR' : this.tool === 'secret' ? 'SECRET_DOOR' : 'WALL';
  }

  private drawWallDraft(): void {
    const d = this.wallDraft;
    this.preview.clear();
    if (!d) {
      return;
    }
    if (this.isLineTool()) {
      this.paintStroke(this.preview, this.penColor, this.penWidth, [d.x1, d.y1, d.x2, d.y2]);
      this.drawSnapRing();
      return;
    }
    // A door is previewed as the rectangle it will become; a secret door as the revealed-door look it takes on
    // (so its distinctive marking is clear up front); a plain wall stays a line.
    const color = this.wallColor;
    if (this.tool === 'door') {
      const corners = doorRectangle(d.x1, d.y1, d.x2, d.y2, this.doorThickness);
      this.preview.poly(corners).fill({color, alpha: 0.5});
      this.preview.poly(corners).stroke({width: 2, color, alpha: 0.85});
      return;
    }
    if (this.tool === 'secret') {
      const corners = doorRectangle(d.x1, d.y1, d.x2, d.y2, this.doorThickness);
      this.preview.poly(corners).fill({color, alpha: 0.5});
      secretDoorMark(this.preview, corners, this.doorThickness);
      return;
    }
    this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
    this.preview.stroke({width: 5, color, alpha: 0.8, cap: 'round'});
  }

  private doorAt(p: Point): Wall | undefined {
    const slack = 10 / this.world.scale.x;
    return this.lastState?.walls.find(
      (w) => w.kind !== 'WALL' && distanceToSegment(p.x, p.y, w.x1, w.y1, w.x2, w.y2) <= slack,
    );
  }

  /**
   * Walls, doors and secret doors in the color the GM drew them in: a wall as a solid line, a door as a rectangle
   * (filled when closed, a faint fill with a solid outline when open) and a secret door as a dashed line while
   * hidden; once revealed, as a door marked with a purple dashed outline and a centre diamond. Walls drawn before
   * colors existed keep the old look: red for the GM and brown for players, doors orange when closed and green when
   * open, hidden secret doors purple. The game master gets all of them and can click a door to open or close it, or
   * a hidden secret door to reveal it. With fog of war on, players receive the walls they have explored and the
   * doors (also revealed secret doors) whose centre they have seen; a secret door they have not found arrives as a
   * plain wall.
   */
  private syncWalls(state: RenderState): void {
    // The door thickness is part of the signature so changing it in the rules redraws the doors.
    const signature = JSON.stringify({walls: state.walls, doorThickness: state.doorThickness});
    if (signature === this.wallSignature) {
      return;
    }
    this.wallSignature = signature;
    const g = this.wallLayer.clear();
    for (const wall of state.walls) {
      const secret = wall.kind === 'SECRET_DOOR';
      if (wall.kind === 'WALL') {
        g.moveTo(wall.x1, wall.y1)
          .lineTo(wall.x2, wall.y2)
          .stroke({
            width: 5,
            color: wall.color ?? (this.isGm ? WALL_COLOR : PLAYER_WALL_COLOR),
            alpha: wall.color || !this.isGm ? 1 : 0.9,
            cap: 'round',
          });
      } else if (secret && !wall.revealed) {
        // A hidden secret door blocks like a wall and is shown to the GM as a dashed line.
        dashedLine(g, wall.x1, wall.y1, wall.x2, wall.y2);
        g.stroke({width: 5, color: wall.color ?? SECRET_COLOR, alpha: 0.95});
      } else {
        // A door (or a revealed secret door) is a rectangle: as long as the opening, as thick as the GM chose.
        // In its own color an open door is only outlined, so open and closed still tell apart.
        const color = wall.color ?? (wall.doorOpen ? OPEN_DOOR_COLOR : DOOR_COLOR);
        const corners = doorRectangle(wall.x1, wall.y1, wall.x2, wall.y2, state.doorThickness);
        g.poly(corners).fill({color, alpha: wall.color && wall.doorOpen ? 0.25 : 0.9});
        if (secret) {
          // A revealed secret door keeps the open/closed fill, but a purple dashed outline and a purple diamond
          // at its centre set it apart from an ordinary door, for everybody.
          secretDoorMark(g, corners, state.doorThickness);
        } else {
          g.poly(corners).stroke({width: 2, color, alpha: 0.95});
        }
      }
    }
  }

  // ---- fog of war ----

  /**
   * Draws the fog over the board. The explored and unexplored shades come from a small picture with a pixel per
   * fog cell, stretched so the edge between them is soft. The PCs' fields of vision are then cut out exactly along
   * their polygons, so the view ends sharply at the walls instead of fading out a cell short of them. Players get
   * opaque darkness over unexplored areas; the game master sees through it.
   */
  private syncFog(state: RenderState): void {
    const fog = state.fog;
    if (fog === this.fogMask?.fog || (fog === null && this.fogMask === null)) {
      return;
    }
    this.fogSprite?.destroy({texture: true, textureSource: true});
    this.fogSprite = null;
    this.fogMask = fog ? new FogMask(fog) : null;
    if (!fog || !this.fogMask) {
      return;
    }
    const unexplored = state.isGm ? 0.55 : 1;
    const explored = state.isGm ? 0.25 : 0.6;
    // Fog saved before the exact fields of vision existed has none: then the visible cells are cleared instead.
    const sights = decodeSights(fog.sight);
    const cells = document.createElement('canvas');
    cells.width = fog.cols;
    cells.height = fog.rows;
    const context = cells.getContext('2d');
    if (!context) {
      return;
    }
    const image = context.createImageData(fog.cols, fog.rows);
    for (let row = 0; row < fog.rows; row++) {
      for (let col = 0; col < fog.cols; col++) {
        const alpha = this.fogMask.isVisibleCell(col, row) && sights.length === 0
          ? 0
          : this.fogMask.isExploredCell(col, row)
            ? explored
            : unexplored;
        const offset = (row * fog.cols + col) * 4;
        image.data[offset] = (FOG_COLOR >> 16) & 0xff;
        image.data[offset + 1] = (FOG_COLOR >> 8) & 0xff;
        image.data[offset + 2] = FOG_COLOR & 0xff;
        image.data[offset + 3] = Math.round(alpha * 255);
      }
    }
    context.putImageData(image, 0, 0);
    if (sights.length === 0) {
      const texture = Texture.from(cells);
      texture.source.scaleMode = 'linear';
      const sprite = new Sprite(texture);
      sprite.scale.set(fog.cellSize);
      sprite.position.set(fog.originX, fog.originY);
      this.fogLayer.addChild(sprite);
      this.fogSprite = sprite;
      return;
    }

    const width = fog.cols * fog.cellSize;
    const height = fog.rows * fog.cellSize;
    const scale = Math.min(1, MAX_FOG_TEXTURE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const board = canvas.getContext('2d');
    if (!board) {
      return;
    }
    board.imageSmoothingEnabled = true;
    board.drawImage(cells, 0, 0, canvas.width, canvas.height);
    board.globalCompositeOperation = 'destination-out';
    board.scale(scale, scale);
    board.translate(-fog.originX, -fog.originY);
    for (const sight of sights) {
      board.save();
      board.beginPath();
      board.arc(sight.x, sight.y, sight.radius, 0, Math.PI * 2);
      board.clip();
      board.beginPath();
      for (let i = 0; i + 1 < sight.polygon.length; i += 2) {
        board.lineTo(sight.polygon[i], sight.polygon[i + 1]);
      }
      board.closePath();
      board.fill();
      board.restore();
    }
    const texture = Texture.from(canvas);
    texture.source.scaleMode = 'linear';
    const sprite = new Sprite(texture);
    sprite.scale.set(1 / scale);
    sprite.position.set(fog.originX, fog.originY);
    this.fogLayer.addChild(sprite);
    this.fogSprite = sprite;
  }

  // ---- state sync ----

  /** The board is as large as the server says, whatever the picture is; a new size is fitted in the window. */
  private syncWorldSize(state: RenderState): void {
    const board = this.worldSize;
    if (
      state.originX === board.x &&
      state.originY === board.y &&
      state.worldWidth === board.width &&
      state.worldHeight === board.height
    ) {
      return;
    }
    this.worldSize = {x: state.originX, y: state.originY, width: state.worldWidth, height: state.worldHeight};
    this.drawWorldBackground();
    this.resetView();
  }

  private syncMap(state: RenderState): void {
    if (state.mapUrl === this.mapUrl) {
      return;
    }
    this.mapUrl = state.mapUrl;
    const request = ++this.mapRequest;
    if (!state.mapUrl) {
      this.mapLayer.removeChildren().forEach((child) => child.destroy());
      return;
    }
    this.loadTexture(state.mapUrl)
      .then((texture) => {
        if (this.destroyed || request !== this.mapRequest) {
          return;
        }
        this.mapLayer.removeChildren().forEach((child) => child.destroy());
        this.mapLayer.addChild(new Sprite(texture));
      })
      .catch((error) => console.error('Could not load map image', error));
  }

  private syncStrokes(state: RenderState): void {
    const seen = new Set<string>();
    let added = false;
    for (const stroke of state.strokes) {
      seen.add(stroke.id);
      if (!this.strokeViews.has(stroke.id)) {
        const g = new Graphics();
        this.paintStroke(g, stroke.color, stroke.width, stroke.points);
        this.strokeLayer.addChild(g);
        this.strokeViews.set(stroke.id, g);
        added = true;
      }
    }
    for (const [id, view] of this.strokeViews) {
      if (!seen.has(id)) {
        view.destroy();
        this.strokeViews.delete(id);
        this.erasing.delete(id);
      }
    }
    if (added) {
      // The authoritative strokes have arrived; drop the local stand-ins.
      [...this.pendingStrokes].forEach((g) => this.dropPending(g));
    }
  }

  private syncTokens(state: RenderState): void {
    const seen = new Set<string>();
    for (const token of state.tokens) {
      seen.add(token.id);
      let view = this.tokenViews.get(token.id);
      const signature = `${token.type}|${token.label}|${token.color}|${token.imageId ?? ''}`;
      if (!view || view.signature !== signature) {
        view?.container.destroy({children: true});
        view = this.createTokenView(token, signature, state);
        this.tokenViews.set(token.id, view);
        this.tokenLayer.addChild(view.container);
      }
      view.token = token;
      // The game master sees every token, but dims the ones the players cannot see.
      view.container.alpha =
        state.isGm &&
        this.fogMask &&
        token.type === 'NPC' &&
        !this.fogMask.isVisibleAt(token.x, token.y)
          ? 0.45
          : 1;
      if (this.drag?.id !== token.id) {
        view.container.position.set(token.x, token.y);
      }
      this.applyInteractivity(view);
    }
    for (const [id, view] of this.tokenViews) {
      if (!seen.has(id)) {
        view.container.destroy({children: true});
        this.tokenViews.delete(id);
        if (this.selectedId === id) {
          this.callbacks.selectToken(null);
        }
      }
    }
  }

  private createTokenView(token: Token, signature: string, state: RenderState): TokenView {
    const {color, alpha} = parseColor(token.color);
    const container = new Container();
    container.hitArea = new Circle(0, 0, TOKEN_RADIUS);
    container.interactiveChildren = false;

    const body = new Graphics()
      .circle(0, 0, TOKEN_RADIUS)
      .fill({color, alpha})
      .stroke({width: 4, color: token.type === 'PC' ? 0xffffff : 0x1a1a1a, alpha: 0.95});
    container.addChild(body);

    const initialsText = new Text({
      text: initials(token.label),
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 20,
        fontWeight: '700',
        fill: 0xffffff,
        stroke: {color: 0x000000, width: 3},
      },
    });
    initialsText.anchor.set(0.5);
    container.addChild(initialsText);

    if (token.imageId) {
      this.addTokenImage(container, state.tokenImageUrl(token.imageId), initialsText);
    }

    const name = new Text({
      text: token.label,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 14,
        fontWeight: '600',
        fill: 0xffffff,
        stroke: {color: 0x000000, width: 4},
      },
    });
    name.anchor.set(0.5, 0);
    name.position.set(0, TOKEN_RADIUS + 4);
    container.addChild(name);

    const selection = new Graphics()
      .circle(0, 0, TOKEN_RADIUS + 6)
      .stroke({width: 3, color: 0xffd60a});
    selection.visible = token.id === this.selectedId;
    container.addChild(selection);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.onTokenPointerDown(token.id, container, e),
    );
    return {container, token, signature, selection};
  }

  private addTokenImage(container: Container, url: string, initialsText: Text): void {
    this.loadTexture(url)
      .then((texture) => {
        if (container.destroyed) {
          return;
        }
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.scale.set((TOKEN_RADIUS * 2) / Math.min(texture.width, texture.height));
        const mask = new Graphics().circle(0, 0, TOKEN_RADIUS - 2).fill(0xffffff);
        sprite.mask = mask;
        container.addChildAt(mask, 1);
        container.addChildAt(sprite, 2);
        initialsText.visible = false;
      })
      .catch((error) => console.error('Could not load token image', error));
  }

  private canDrag(token: Token): boolean {
    return (
      this.canMoveAnyToken ||
      (token.type === 'PC' &&
        (this.playersMoveAnyPc || token.ownerParticipantId === this.myParticipantId))
    );
  }

  private applyInteractivity(view: TokenView): void {
    const interactive = this.tool === 'select' && this.canDrag(view.token);
    view.container.eventMode = interactive ? 'static' : 'none';
    view.container.cursor = interactive ? 'grab' : 'default';
  }

  private onTokenPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    e.stopPropagation();
    const pointer = this.world.toLocal(e.global);
    this.mode = 'drag';
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      x: container.x,
      y: container.y,
    };
    this.tokenLayer.addChild(container); // bring to front
    this.callbacks.selectToken(id);
    this.app.canvas.style.cursor = 'grabbing';
  }

  private dragTo(e: FederatedPointerEvent): void {
    if (!this.drag) {
      return;
    }
    const view = this.tokenViews.get(this.drag.id);
    if (!view) {
      return;
    }
    const pointer = this.world.toLocal(e.global);
    const x = Math.round(this.clampX(pointer.x + this.drag.offset.x));
    const y = Math.round(this.clampY(pointer.y + this.drag.offset.y));
    this.drag.x = x;
    this.drag.y = y;
    view.container.position.set(x, y);
    const now = performance.now();
    if (now - this.drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      this.drag.lastSent = now;
      this.callbacks.moveToken(this.drag.id, x, y, false);
    }
  }

  // ---- notes ----

  private syncNotes(state: RenderState): void {
    const seen = new Set<string>();
    for (const note of state.notes) {
      seen.add(note.id);
      let view = this.noteViews.get(note.id);
      if (!view) {
        view = this.createNoteView(note);
        this.noteViews.set(note.id, view);
        this.noteLayer.addChild(view.container);
      }
      view.note = note;
      // The GM sees notes that are still hidden from the players dimmed; players only ever receive revealed ones.
      view.container.alpha = !note.revealed && state.isGm ? 0.5 : 1;
      if (this.noteDrag?.id !== note.id) {
        view.container.position.set(note.x, note.y);
      }
      this.applyNoteInteractivity(view);
    }
    for (const [id, view] of this.noteViews) {
      if (!seen.has(id)) {
        view.container.destroy({children: true});
        this.noteViews.delete(id);
      }
    }
  }

  private createNoteView(note: Note): NoteView {
    const container = new Container();
    container.hitArea = new Rectangle(-NOTE_WIDTH / 2, -NOTE_HEIGHT / 2, NOTE_WIDTH, NOTE_HEIGHT);
    container.interactiveChildren = false;
    this.drawBooklet(container);
    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.onNotePointerDown(note.id, container, e),
    );
    container.on('pointerover', (e: FederatedPointerEvent) => this.onNoteHover(note.id, e));
    container.on('pointerout', () => this.callbacks.hoverNote(null, 0, 0));
    return {container, note};
  }

  /** Draws a booklet icon, with a dark outline so it stands out on any map. */
  private drawBooklet(container: Container): void {
    const w = NOTE_WIDTH;
    const h = NOTE_HEIGHT;
    const outline = new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .stroke({width: 4, color: 0x000000, alpha: 0.35});
    container.addChild(outline);
    const book = new Graphics();
    book.roundRect(-w / 2, -h / 2, w, h, 4).fill({color: 0xf4e9c1}).stroke({width: 2, color: 0x6b4f1d});
    book.moveTo(-w / 2 + 6, -h / 2 + 1).lineTo(-w / 2 + 6, h / 2 - 1).stroke({width: 2, color: 0x6b4f1d, alpha: 0.7});
    for (let i = 0; i < 3; i++) {
      const y = -h / 2 + 12 + i * 7;
      book.moveTo(-w / 2 + 11, y).lineTo(w / 2 - 5, y).stroke({width: 1.5, color: 0x6b4f1d, alpha: 0.6});
    }
    container.addChild(book);
  }

  private applyNoteInteractivity(view: NoteView): void {
    // Notes are clickable (and, for the GM, draggable) with the select tool. The note tool is only for placing new ones.
    const interactive = this.tool === 'select';
    view.container.eventMode = interactive ? 'static' : 'none';
    view.container.cursor = interactive ? 'pointer' : 'default';
  }

  private onNotePointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up so the board can still be panned
    }
    e.stopPropagation();
    if (this.isGm) {
      const pointer = this.world.toLocal(e.global);
      this.mode = 'noteDrag';
      this.noteDrag = {
        id,
        offset: new Point(container.x - pointer.x, container.y - pointer.y),
        lastSent: 0,
        x: container.x,
        y: container.y,
        moved: false,
      };
      this.noteLayer.addChild(container); // bring to front
      this.app.canvas.style.cursor = 'grabbing';
    } else {
      this.mode = 'notePress';
      this.noteClickId = id;
    }
  }

  private dragNoteTo(e: FederatedPointerEvent): void {
    if (!this.noteDrag) {
      return;
    }
    const view = this.noteViews.get(this.noteDrag.id);
    if (!view) {
      return;
    }
    const pointer = this.world.toLocal(e.global);
    const x = Math.round(this.clampX(pointer.x + this.noteDrag.offset.x));
    const y = Math.round(this.clampY(pointer.y + this.noteDrag.offset.y));
    if (
      !this.noteDrag.moved &&
      Math.hypot(x - this.noteDrag.x, y - this.noteDrag.y) >= NOTE_DRAG_THRESHOLD
    ) {
      this.noteDrag.moved = true;
    }
    this.noteDrag.x = x;
    this.noteDrag.y = y;
    view.container.position.set(x, y);
    const now = performance.now();
    if (this.noteDrag.moved && now - this.noteDrag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      this.noteDrag.lastSent = now;
      this.callbacks.moveNote(this.noteDrag.id, x, y, false);
    }
  }

  private onNoteHover(id: string, e: FederatedPointerEvent): void {
    const rect = this.app.canvas.getBoundingClientRect();
    this.callbacks.hoverNote(id, rect.left + e.global.x, rect.top + e.global.y);
  }

  // ---- helpers ----

  /** Keeps a board x coordinate on the board. */
  private clampX(x: number): number {
    return Math.max(this.worldSize.x, Math.min(this.worldSize.x + this.worldSize.width, x));
  }

  private clampY(y: number): number {
    return Math.max(this.worldSize.y, Math.min(this.worldSize.y + this.worldSize.height, y));
  }

  private drawWorldBackground(): void {
    const {x, y, width, height} = this.worldSize;
    this.backdrop.clear().rect(x, y, width, height).fill(0x2b2d36);
    this.mapMask.clear().rect(x, y, width, height).fill(0xffffff);
    this.mapLayer.mask = this.mapMask;
    this.gridScale = 0;
    this.drawGrid();
  }

  private setGridOpacity(opacity: number): void {
    this.gridOpacity = opacity;
    this.updateGridAlpha();
  }

  /**
   * The chosen opacity, faded out further when the squares get small on screen (zoomed out): below about 6 px per
   * square the lines would only be noise, and they are fully shown from about 32 px.
   */
  private updateGridAlpha(): void {
    const squareOnScreen = GRID_SIZE * this.world.scale.x;
    const fade = Math.max(0, Math.min(1, (squareOnScreen - 6) / 26));
    this.grid.alpha = this.gridOpacity * fade;
  }

  private setGridColor(color: string): void {
    if (color !== this.gridColor) {
      this.gridColor = color;
      this.gridScale = 0;
      this.drawGrid();
    }
  }

  /**
   * Draws the grid in the chosen color with a contrasting outline (dark for light colors, light for dark ones), so
   * it shows on any map. The widths are in screen pixels: the grid is redrawn when the zoom changes so the lines
   * never fade away or get fat.
   */
  private drawGrid(): void {
    const scale = this.world.scale.x;
    this.updateGridAlpha();
    if (scale === this.gridScale) {
      return;
    }
    this.gridScale = scale;
    const lines = (): void => {
      const {x: left, y: top, width, height} = this.worldSize;
      for (let x = left; x <= left + width; x += GRID_SIZE) {
        this.grid.moveTo(x, top).lineTo(x, top + height);
      }
      for (let y = top; y <= top + height; y += GRID_SIZE) {
        this.grid.moveTo(left, y).lineTo(left + width, y);
      }
    };
    this.grid.clear();
    lines();
    const {color} = parseColor(this.gridColor);
    const luminance =
      (0.299 * ((color >> 16) & 0xff) + 0.587 * ((color >> 8) & 0xff) + 0.114 * (color & 0xff)) /
      255;
    this.grid.stroke({
      width: 3 / scale,
      color: luminance > 0.5 ? 0x000000 : 0xffffff,
      alpha: 0.35,
    });
    lines();
    this.grid.stroke({width: 1 / scale, color, alpha: 0.7});
  }

  /** Fetches with the session cookie and decodes manually: image URLs have no file extension for Pixi to sniff. */
  private loadTexture(url: string): Promise<Texture> {
    let texture = this.textures.get(url);
    if (!texture) {
      texture = fetch(url, {credentials: 'same-origin'})
        .then((response) => {
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          return response.blob();
        })
        .then((blob) => createImageBitmap(blob))
        .then((bitmap) => Texture.from(bitmap));
      texture.catch(() => this.textures.delete(url));
      this.textures.set(url, texture);
    }
    return texture;
  }
}
