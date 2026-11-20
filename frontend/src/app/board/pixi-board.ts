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
// Pixi compiles shader code with new Function unless this is loaded; the Content-Security-Policy forbids that.
import 'pixi.js/unsafe-eval';
import { CampaignState, Fog, MapObject, Note, Stroke, Token, Wall, WallKind } from '../core/models';
import { iconSvg, stateIcon } from '../ui/icons';
import { Bounds } from './board-growth';
import { decodeSights, FogMask } from './fog-mask';
import { objectAlpha } from './object-alpha';
import { orientationFlipped } from './orientation';
import { fingers, PinchStart, pinchView, Point2 } from './pinch';
import { PING_DURATION_MS, pingLook, prefersReducedMotion } from './ping-look';
import { RenderScheduler } from './render-scheduler';
import { StateBadge, stateBadges, stateBadgesSignature, statesById } from './state-badges';
import { TextureCache } from './texture-cache';
import { TOKEN_NAME_FONT_SIZE, tokenNameScale } from './token-name';
import {
  circleSegments,
  distanceToPolyline,
  distanceToSegment,
  initials,
  parseColor,
  Segment,
  snapObjectCentre,
  snapToHalfSquares,
  wallPieceAt,
} from './geometry';

export type Tool =
  | 'select'
  | 'pen'
  | 'line'
  | 'grid-line'
  | 'eraser'
  | 'wall'
  | 'circle-wall'
  | 'door'
  | 'secret'
  | 'window'
  | 'wall-eraser'
  | 'note';

/** Whether a line, wall or door point snaps to the grid unless Alt is held; Line is the other way round. */
export function snapsToGridByDefault(tool: Tool): boolean {
  return tool !== 'line';
}

/** What Ctrl snaps a line, wall or door point to: the end of a drawn line, or of a wall or door. */
export function ctrlSnapTarget(tool: Tool): 'line' | 'wall' {
  return tool === 'wall' ||
    tool === 'circle-wall' ||
    tool === 'door' ||
    tool === 'secret' ||
    tool === 'window'
    ? 'wall'
    : 'line';
}

export interface BoardCallbacks {
  /** A token dragged or turned; rotation in degrees, clockwise. */
  moveToken(id: string, x: number, y: number, rotation: number, done: boolean): void;

  addStroke(points: number[]): void;

  eraseStroke(id: string): void;

  selectToken(id: string | null): void;

  /** An object was pressed (selected), or the selected one disappeared (null). */
  selectObject(id: string | null): void;

  /** An object dragged or turned; rotation in degrees, clockwise. */
  moveObject(id: string, x: number, y: number, rotation: number, done: boolean): void;

  addWall(kind: WallKind, x1: number, y1: number, x2: number, y2: number): void;

  /** Several segments at once, such as a circle wall. */
  addWalls(kind: WallKind, segments: Segment[]): void;

  toggleDoor(id: string): void;

  revealSecretDoor(id: string): void;

  removeWall(id: string): void;

  /** Shift with the wall eraser: erase the stretch of a plain wall around (x, y), between the walls crossing it. */
  eraseWallPiece(id: string, x: number, y: number): void;

  /** GM dropped the note tool on an empty spot: create a note there. */
  placeNote(x: number, y: number): void;

  /** GM drags a note's booklet. */
  moveNote(id: string, x: number, y: number, done: boolean): void;

  /** A booklet was clicked: open its window (reader for players, editor for the GM). */
  openNote(id: string): void;

  /** A Shift+click on a PC or NPC: open its states menu at {@code x}, {@code y} (the token's centre, canvas pixels). */
  openStates(tokenId: string, x: number, y: number): void;

  /** A Ctrl+click (Cmd+click on a Mac) on a PC or NPC: show its hit points at its centre (canvas pixels). */
  openHitPoints(tokenId: string, x: number, y: number): void;

  /** The GM right-clicked an object without dragging: open its menu at {@code x}, {@code y} (canvas pixels). */
  openObjectMenu(objectId: string, x: number, y: number): void;

  /**
   * The pointer entered a PC or NPC (its id, centre and on-screen radius, canvas pixels) or left it (null), to list
   * its states.
   */
  hoverToken(id: string | null, x: number, y: number, radius: number): void;

  /** The pointer entered a booklet (id + page coordinates) or left it (null), for a title tooltip. */
  hoverNote(id: string | null, clientX: number, clientY: number): void;

  /** The background picture finished loading (its natural size in pixels) or was removed (null). */
  pictureChanged(size: { width: number; height: number } | null): void;

  /** Press and hold, or Alt+click, with the select tool: point at a spot for everybody. Shift asks to pull views along. */
  ping(x: number, y: number, pull: boolean): void;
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
  /** Color of the board (#rrggbb), shown wherever the picture does not cover it. */
  backgroundColor: string;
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
  /** GM gets every object; players only the revealed ones in explored areas. */
  objects: readonly MapObject[];
  /** Null when fog of war is off. */
  fog: Fog | null;
  /** Image URL of the map, or null for an empty board. */
  mapUrl: string | null;

  /**
   * Resolves a token's image id to the URL of a copy of the picture about as large as a token needs (see
   * {@link TOKEN_IMAGE_SIZE}).
   */
  tokenImageUrl(imageId: string): string;
  /** Resolves an object's image id to the URL of the whole picture: an object may cover many squares. */
  objectImageUrl(imageId: string): string;

  myParticipantId: string;
  isGm: boolean;
  /** GM option: players may draw. */
  playersDraw: boolean;
  /** GM option: players may move all PC tokens, not just their own. */
  playersMoveAnyPc: boolean;
  /** GM option: how thick (board pixels) doors are drawn as rectangles. */
  doorThickness: number;
  /** Whether the map tracks turns, so tokens that have acted are dimmed and ticked. */
  turnsEnabled: boolean;
  /** Whether the map shows the PCs' and NPCs' states, as badges on the tokens. */
  statesEnabled: boolean;
  /** The campaign's states, for the icons of the badges. */
  campaignStates: readonly CampaignState[];
  /** Whether the badges show how many turns the states have left. */
  showStateTurns: boolean;
}

interface TokenView {
  container: Container;
  /** The disc, picture and initials, turned the way the token faces; the name below stays upright. */
  face: Container;
  /** Marks the way a turned token faces, also when its picture does not show it. */
  pointer: Graphics;
  token: Token;
  signature: string;
  selection: Graphics;
  /** The name under it, kept upright and enlarged when zoomed out (see {@link tokenNameScale}). */
  name: Text;
  /** The tick shown while the token has acted this turn. */
  actedBadge: Graphics;
  /** The badges of the states it is in, rebuilt when {@code statesSignature} changes. */
  stateBadges: Container;
  statesSignature: string;
}

/** A token or object that can be turned: {@code turned} around the centre of {@code container}. */
interface Turnable {
  kind: 'token' | 'object';
  id: string;
  container: Container;
  turned: Container;
  rotation: number;
  /** From the centre to just above the top edge before turning, in board pixels; where the rotate handle starts. */
  top: number;
  /** Whether the viewer may turn it. */
  movable: boolean;
}

interface NoteView {
  container: Container;
  note: Note;
}

interface ObjectView {
  container: Container;
  object: MapObject;
  signature: string;
  selection: Graphics;
}

const TOKEN_RADIUS = 28;
/**
 * How large a copy of a token's picture is asked for (its shorter side, in pixels). A token is drawn 56 pixels across,
 * so this is about four times that: sharp when zoomed in and on high density screens, and one of the sizes the server
 * hands out. The whole picture may be thousands of pixels across, all of it decoded and kept in graphics memory.
 */
export const TOKEN_IMAGE_SIZE = 256;
/** Screen pixels from an object's top edge to the centre of its rotate handle, and the handle's radius. */
const ROTATE_HANDLE_DISTANCE_PX = 26;
const ROTATE_HANDLE_RADIUS_PX = 8;
/** Turning an object by dragging is free; with Alt held it snaps to this many degrees. */
const ROTATE_SNAP_DEGREES = 15;
const SELECTION_COLOR = 0xffd60a;
const NOTE_WIDTH = 30;
const NOTE_HEIGHT = 38;
/** How far (board pixels) the pointer must travel before a note press counts as a drag rather than a click. */
const NOTE_DRAG_THRESHOLD = 4;
const GRID_SIZE = 70;
/** Walls snap to half squares so they line up with the grid and with each other. */
const WALL_SNAP = GRID_SIZE / 2;
/** How a token that has acted this turn is shown: its face dimmed, a tick in the corner. */
const ACTED_ALPHA = 0.45;
const ACTED_BADGE_RADIUS = 10;
/** State badges: at most this many on a token (the last one then counts the rest), placed along the rim. */
const MAX_STATE_BADGES = 4;
const STATE_BADGE_RADIUS = 9;
const STATE_ICON_SIZE = 12;
const STATE_BADGE_COLOR = 0x5b2a86;
/** Degrees clockwise from the right: the first badge sits at the lower left, the next ones further up. */
const STATE_BADGE_FIRST_ANGLE = 145;
const STATE_BADGE_STEP = 40;
/** How far from the pointer, in screen pixels, the drawing and wall erasers reach. */
const ERASE_RADIUS_PX = 8;
const ERASE_HIGHLIGHT_COLOR = 0xff4d4d;
/** About how long each segment of a circle wall is: half a square. */
const CIRCLE_SEGMENT_LENGTH = GRID_SIZE / 2;
/** How close (screen pixels) the pointer must be to a line's end for Ctrl to snap onto it. */
const LINE_END_SNAP_PX = 12;
const SNAP_RING_COLOR = 0x4a90d9;
const DEFAULT_WORLD = { x: 0, y: 0, width: 2100, height: 1400 };
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 5;
const DRAG_SEND_INTERVAL_MS = 40;
const MAX_STROKE_POINTS = 1800;
/** How long a press must stay put to become a ping, and how far (screen pixels) it may wander meanwhile. */
const PING_HOLD_MS = 500;
const PING_HOLD_SLOP_PX = 6;
/** Distance (screen pixels) from the window edge for the arrow that points at a ping outside the view. */
const PING_EDGE_MARGIN = 26;
const MAX_PINGS = 12;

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
function doorRectangle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
): number[] {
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
  g.stroke({ width: 3, color: SECRET_COLOR, alpha: 1 });
  const cx = (corners[0] + corners[2] + corners[4] + corners[6]) / 4;
  const cy = (corners[1] + corners[3] + corners[5] + corners[7]) / 4;
  const r = Math.max(5, thickness * 0.45);
  g.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]).fill({ color: SECRET_COLOR, alpha: 1 });
}

/** Windows drawn before colors existed: steel blue. */
const WINDOW_COLOR = 0x5b8db8;
/** The pale blue of the glass seen in an open window. */
const WINDOW_GLASS = 0x9fd8ff;
/** Distance, in world pixels, between the slats drawn across a closed window's shutters. */
const WINDOW_SLAT_SPACING = 8;

/** A window is drawn half as thick as a door, so it reads as part of the wall rather than a slab. */
function windowThickness(doorThickness: number): number {
  return Math.max(4, doorThickness / 2);
}

/** A darker shade of a light color or a lighter shade of a dark one, so lines on top of it always show. */
function contrastTone(color: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 140;
  const shade = (c: number) => Math.round(light ? c * 0.45 : c + (255 - c) * 0.55);
  return (shade(r) << 16) | (shade(g) << 8) | shade(b);
}

/**
 * A window as on a floor plan: a thin rectangle along the wall. Open, it is pale glass with a pane line down the
 * middle; closed, it is filled in its color with slats across, for the shutters or curtains. {@code alpha} fades the
 * whole mark, for the preview.
 */
function windowMark(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  color: number,
  open: boolean,
  alpha = 1,
): void {
  const c = doorRectangle(x1, y1, x2, y2, thickness);
  if (open) {
    g.poly(c).fill({ color: WINDOW_GLASS, alpha: 0.35 * alpha });
    g.moveTo((c[0] + c[6]) / 2, (c[1] + c[7]) / 2)
      .lineTo((c[2] + c[4]) / 2, (c[3] + c[5]) / 2)
      .stroke({ width: 1.5, color, alpha: alpha });
  } else {
    g.poly(c).fill({ color, alpha: 0.95 * alpha });
    const length = Math.hypot(c[2] - c[0], c[3] - c[1]);
    const slats = Math.max(2, Math.round(length / WINDOW_SLAT_SPACING));
    for (let i = 1; i < slats; i++) {
      const t = i / slats;
      g.moveTo(c[0] + (c[2] - c[0]) * t, c[1] + (c[3] - c[1]) * t).lineTo(
        c[6] + (c[4] - c[6]) * t,
        c[7] + (c[5] - c[7]) * t,
      );
    }
    g.stroke({ width: 1.5, color: contrastTone(color), alpha: alpha });
  }
  g.poly(c).stroke({ width: 2, color, alpha: 0.95 * alpha });
}

/** A {@code #rrggbb} color as a number. */
function colorNumber(color: string): number {
  return parseInt(color.slice(1), 16);
}

/** An angle in degrees as 0 (inclusive) to 360 (exclusive). */
export function normalizeDegrees(degrees: number): number {
  const normalized = degrees % 360;
  return normalized < 0 ? normalized + 360 : normalized + 0;
}

/** Half the width and height of the box around an object as it is turned, in board pixels. */
function rotatedHalfExtents(object: MapObject): { halfWidth: number; halfHeight: number } {
  const radians = (object.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const w = (object.width * GRID_SIZE) / 2;
  const h = (object.height * GRID_SIZE) / 2;
  return { halfWidth: w * cos + h * sin, halfHeight: w * sin + h * cos };
}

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
  | 'pinch';

interface ActivePing {
  mapId: string;
  x: number;
  y: number;
  color: number;
  started: number;
  rings: Graphics;
  label: Text;
  /** Drawn still, for a viewer who asked for less motion: it is drawn with the board, and a timer takes it away. */
  still: boolean;
  /** The timer that takes a still ping away at the end of its life; null for a moving one, which the frames end. */
  removal: ReturnType<typeof setTimeout> | null;
}

/**
 * PixiJS renderer for the shared board. It is deliberately independent of Angular: it receives plain state via
 * {@link render} and reports user intent through {@link BoardCallbacks}.
 *
 * Layers, bottom to top: backdrop, map, grid, strokes, objects, fog, tokens, walls, notes, rotate handle, live
 * preview. Walls sit above the fog so they keep a sharp edge where the soft fog fades out. Objects sit below the fog,
 * so it darkens them just like the map they stand on.
 *
 * The fog only darkens the map; what players must not know (NPC tokens in the dark, unexplored drawings, walls
 * and doors) is never sent to them by the server in the first place.
 */
export class PixiBoard {
  private readonly fogLayer = new Container();
  private readonly wallLayer = new Graphics();
  /** What the wall eraser would take under the pointer: whole walls, or with Shift the stretch between crossings. */
  private readonly eraseHighlight = new Graphics();
  /** Where the pointer last was on the board, for drawing the eraser highlight; null once it has left the canvas. */
  private pointerOnBoard: Point | null = null;

  private readonly world = new Container();
  private readonly backdrop = new Graphics();
  private readonly grid = new Graphics();
  private readonly mapLayer = new Container();
  /** The picture is cut off at the edge of the board, so it never shows outside the fog. */
  private readonly mapMask = new Graphics();
  private readonly strokeLayer = new Container();
  private readonly objectLayer = new Container();
  private readonly tokenLayer = new Container();
  private readonly noteLayer = new Container();
  /** Turns the selected object; above everything, so it can be grabbed even where tokens or fog cover the object. */
  private readonly rotateHandle = new Graphics();
  private readonly preview = new Graphics();
  /** Pings are drawn in screen space, above the board, so they keep their size at any zoom. */
  private readonly pingLayer = new Container();
  private pings: ActivePing[] = [];
  /** A left press with the select tool that becomes a ping if it stays put long enough. */
  private hold: {
    timer: ReturnType<typeof setTimeout>;
    start: Point;
    x: number;
    y: number;
    shift: boolean;
  } | null = null;
  private shiftHeld = false;
  /** The GM's right press on an object: a menu for it if released before it moves, else just a pan. */
  private objectMenuPress: { id: string; start: Point } | null = null;

  private readonly tokenViews = new Map<string, TokenView>();
  private readonly noteViews = new Map<string, NoteView>();
  private readonly objectViews = new Map<string, ObjectView>();
  private readonly strokeViews = new Map<string, Graphics>();
  private readonly pendingStrokes = new Set<Graphics>();
  private readonly erasing = new Set<string>();
  /** Walls asked to be removed and not yet gone, so an erase drag does not ask the server twice. */
  private readonly erasingWalls = new Set<string>();
  private readonly textures = new TextureCache();
  /** The URL of the map picture on the board now: the one texture let go when another picture replaces it. */
  private shownMapUrl: string | null = null;

  private fogMask: FogMask | null = null;
  private fogSprite: Sprite | null = null;
  /**
   * What the walls were last drawn from. The board's state is never changed in place, so the same walls array means
   * the same walls: comparing it is enough, where serialising every wall on each render (as often as every 40 ms
   * while someone drags) was not cheap on a map of many walls.
   */
  private wallsDrawn: { walls: RenderState['walls']; doorThickness: number; isGm: boolean } | null =
    null;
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
  private backgroundColor = '#2b2d36';
  private gridOpacity = 0.5;
  private worldSize = { ...DEFAULT_WORLD };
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
  /** The fingers on the board, by pointer id, where they are (canvas pixels): two of them pinch to zoom. */
  private readonly touches = new Map<number, Point2>();
  /** How the pinch under way began; null while fewer than two fingers are on the board. */
  private pinch: PinchStart | null = null;
  private drag: {
    id: string;
    offset: Point;
    lastSent: number;
    x: number;
    y: number;
    /** Pressed with Shift: released without moving, it opens the token's states instead. */
    states: boolean;
  } | null = null;
  private noteDrag: {
    id: string;
    offset: Point;
    lastSent: number;
    x: number;
    y: number;
    moved: boolean;
  } | null = null;
  private noteClickId: string | null = null;
  private objectDrag: {
    id: string;
    offset: Point;
    lastSent: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
  } | null = null;
  /** {@code grab} is the pointer's angle around the token's or object's centre when the turn started. */
  private turn: {
    id: string;
    start: number;
    grab: number;
    rotation: number;
    lastSent: number;
  } | null = null;
  /** The turn key is held: the selected token or object shows its rotate handle, and pressing one turns it. */
  private rotateHeld = false;
  /** Where the pointer last was (screen coordinates) while dragging or turning, to re-apply when Alt changes. */
  private dragPointer: Point | null = null;
  /** Alt was held while using the board, so releasing it must not open the browser's menu bar. */
  private altUsed = false;
  /** A shared view waiting for its map to be shown; applied at the end of render() so a map switch cannot discard it. */
  private pendingView: { mapId: string; centerX: number; centerY: number; scale: number } | null =
    null;
  private lastState: RenderState | null = null;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  /**
   * Draws the board when it changed (see {@link requestRender}), and frame after frame only while pings move. The
   * pings are laid over it first, so a still one follows the view too. Pixi's own ticker is never started: it would
   * draw the whole board 60 times a second for as long as it is open.
   */
  private readonly renderScheduler = new RenderScheduler(() => {
    this.drawPings();
    this.app.render();
  });

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
    private readonly callbacks: BoardCallbacks,
  ) {}

  static async create(host: HTMLElement, callbacks: BoardCallbacks): Promise<PixiBoard> {
    const app = new Application();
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
    this.requestRender();
    return true;
  }

  /** Whether a press is in progress (a stroke, drag, pan or erase), during which the tool must not change. */
  isBusy(): boolean {
    return this.mode !== 'none';
  }

  setTool(tool: Tool): void {
    const changed = tool !== this.tool;
    this.tool = tool;
    // An erase drag keeps reading the tool to know what to erase; releasing a held eraser must not hand it a pen.
    if (changed && this.mode === 'erase') {
      this.mode = 'none';
    }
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
    this.objectViews.forEach((view) => this.applyObjectInteractivity(view));
    this.updateRotateHandle();
    this.drawEraseHighlight();
    this.requestRender();
  }

  setPen(color: string, width: number): void {
    this.penColor = color;
    this.penWidth = width;
  }

  setWallColor(color: string): void {
    this.wallColor = color;
  }

  /** The selected token or object (ids never clash), outlined, with its rotate handle while the turn key is held. */
  setSelected(id: string | null): void {
    this.selectedId = id;
    this.tokenViews.forEach((view) => (view.selection.visible = view.token.id === id));
    this.objectViews.forEach((view) => (view.selection.visible = view.object.id === id));
    this.updateRotateHandle();
    this.requestRender();
  }

  /** Centre of the visible area in map coordinates; where newly added tokens appear. */
  viewCenter(): { x: number; y: number } {
    const p = this.world.toLocal(new Point(this.app.screen.width / 2, this.app.screen.height / 2));
    return { x: Math.round(this.clampX(p.x)), y: Math.round(this.clampY(p.y)) };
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
        : { minX, minY, maxX, maxY };
    };
    for (const token of state.tokens) {
      add(
        token.x - TOKEN_RADIUS,
        token.y - TOKEN_RADIUS,
        token.x + TOKEN_RADIUS,
        token.y + TOKEN_RADIUS,
      );
    }
    for (const note of state.notes) {
      add(
        note.x - NOTE_WIDTH / 2,
        note.y - NOTE_HEIGHT / 2,
        note.x + NOTE_WIDTH / 2,
        note.y + NOTE_HEIGHT / 2,
      );
    }
    for (const object of state.objects) {
      const { halfWidth, halfHeight } = rotatedHalfExtents(object);
      add(object.x - halfWidth, object.y - halfHeight, object.x + halfWidth, object.y + halfHeight);
    }
    for (const wall of state.walls) {
      add(
        Math.min(wall.x1, wall.x2),
        Math.min(wall.y1, wall.y2),
        Math.max(wall.x1, wall.x2),
        Math.max(wall.y1, wall.y2),
      );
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
      add(
        x,
        y,
        x + picture.texture.width * state.imageScale,
        y + picture.texture.height * state.imageScale,
      );
    }
    return bounds;
  }

  /** The current view: the map point at the centre of the window and the zoom. */
  getView(): { centerX: number; centerY: number; scale: number } {
    const p = this.world.toLocal(new Point(this.app.screen.width / 2, this.app.screen.height / 2));
    return { centerX: p.x, centerY: p.y, scale: this.world.scale.x };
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
      this.pendingView = { mapId, centerX, centerY, scale };
    }
  }

  /**
   * Shows a pulse at a map point, in the pinger's colour with their name. A ping for a map that is not shown yet (a pull
   * that switches maps) waits for it. Outside the view an arrow at the window edge points the way. For a viewer who
   * asked for less motion it is a still ring for the same time instead (see {@link pingLook}).
   */
  showPing(mapId: string, x: number, y: number, color: string, name: string): void {
    const rings = new Graphics();
    const label = new Text({
      text: name,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 13,
        fontWeight: '600',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    label.anchor.set(0.5, 0);
    this.pingLayer.addChild(rings, label);
    const ping: ActivePing = {
      mapId,
      x,
      y,
      color: parseColor(color).color,
      started: performance.now(),
      rings,
      label,
      still: prefersReducedMotion(),
      removal: null,
    };
    this.pings.push(ping);
    while (this.pings.length > MAX_PINGS) {
      this.dropPing(this.pings[0]);
    }
    if (ping.still) {
      // Nothing moves, so no frame after frame: it is drawn with the board, and taken away when its time is up.
      ping.removal = setTimeout(() => {
        this.dropPing(ping);
        this.requestRender();
      }, PING_DURATION_MS);
      this.requestRender();
    } else {
      this.renderScheduler.animate(this.animatePings);
    }
  }

  /** Moves and zooms the view so that {@code (centerX, centerY)} sits at the centre of the window. */
  applyView(centerX: number, centerY: number, scale: number): void {
    const { width, height } = this.app.screen;
    if (width === 0 || height === 0) {
      return;
    }
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, scale));
    this.world.scale.set(clamped);
    this.world.position.set(width / 2 - centerX * clamped, height / 2 - centerY * clamped);
    this.fitTokenNames();
    this.drawGrid();
    this.updateRotateHandle();
    this.requestRender();
  }

  resetView(): void {
    const { width, height } = this.app.screen;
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
    this.fitTokenNames();
    this.drawGrid();
    this.updateRotateHandle();
    this.requestRender();
  }

  /**
   * Shows no map: when the one shown is gone (a player's only revealed map was hidden), nothing of it, its picture,
   * tokens, walls or explored fog, may stay on the screen. The next {@link render} shows a map again, fitted anew.
   */
  clear(): void {
    if (this.destroyed || this.mapId === null) {
      return;
    }
    this.cancelHold();
    this.objectMenuPress = null;
    this.pings.forEach((ping) => this.dropPing(ping));
    this.mapId = null;
    this.lastState = null;
    this.world.visible = false;
    this.pingLayer.visible = false;
    this.requestRender();
  }

  render(state: RenderState): void {
    if (this.destroyed) {
      return;
    }
    this.world.visible = true;
    this.pingLayer.visible = true;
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
    this.setBackgroundColor(state.backgroundColor);
    this.grid.visible = state.showGrid;
    this.setGridColor(state.gridColor);
    this.setGridOpacity(state.gridOpacity);
    this.mapLayer.scale.set(state.imageScale);
    this.mapLayer.position.set(state.imageOffsetX, state.imageOffsetY);
    this.syncMap(state);
    this.syncStrokes(state);
    this.syncFog(state);
    this.syncObjects(state);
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
      const { centerX, centerY, scale } = this.pendingView;
      this.pendingView = null;
      this.applyView(centerX, centerY, scale);
    }
    // Whatever changed (tokens, walls, fog, the picture's place, a switched map) shows on the next frame.
    this.requestRender();
  }

  /** Another map is shown: forget what the user was in the middle of and fit the new board in the window. */
  private switchMap(mapId: string): void {
    // A shared view queued for a different map is stale once we switch elsewhere (e.g. the user picked another tab).
    if (this.pendingView && this.pendingView.mapId !== mapId) {
      this.pendingView = null;
    }
    this.mapId = mapId;
    this.cancelHold();
    this.objectMenuPress = null;
    this.pings.filter((ping) => ping.mapId !== mapId).forEach((ping) => this.dropPing(ping));
    this.mode = 'none';
    this.panStart = null;
    this.drag = null;
    this.noteDrag = null;
    this.noteClickId = null;
    this.objectDrag = null;
    this.turn = null;
    this.drawing = [];
    this.wallDraft = null;
    this.wallAnchor = null;
    this.preview.clear();
    [...this.pendingStrokes].forEach((g) => this.dropPending(g));
    this.erasing.clear();
    this.erasingWalls.clear();
    this.pointerOnBoard = null;
    this.drawEraseHighlight();
    this.resetView();
  }

  destroy(): void {
    this.destroyed = true;
    this.renderScheduler.destroy();
    // A still ping's timer would otherwise come back to a board that is gone.
    for (const ping of this.pings) {
      if (ping.removal !== null) {
        clearTimeout(ping.removal);
      }
    }
    this.cancelHold();
    window.removeEventListener('keydown', this.onModifierKey);
    window.removeEventListener('keyup', this.onModifierKey);
    window.removeEventListener('blur', this.forgetAlt);
    this.host.removeEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.removeEventListener('pointermove', this.noteAlt, { capture: true });
    this.app.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    // Destroying the app below leaves textures alone: the pictures, state icons and fog are freed here.
    this.textures.forgetAll();
    this.fogSprite?.destroy({ texture: true, textureSource: true });
    this.fogSprite = null;
    this.host.removeEventListener('wheel', this.onWheel);
    this.host.removeEventListener('pointerdown', this.onTouchDown, { capture: true });
    this.host.removeEventListener('pointermove', this.onTouchMove, { capture: true });
    this.host.removeEventListener('pointerup', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointercancel', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointerleave', this.onPointerLeave);
    this.host.removeEventListener('contextmenu', this.preventContextMenu);
    this.app.destroy(true, { children: true });
  }

  // ---- setup & input ----

  private setup(): void {
    const { app, world } = this;
    world.addChild(
      this.backdrop,
      this.mapMask,
      this.mapLayer,
      this.grid,
      this.strokeLayer,
      this.objectLayer,
      this.fogLayer,
      this.tokenLayer,
      this.wallLayer,
      this.eraseHighlight,
      this.noteLayer,
      this.rotateHandle,
      this.preview,
    );
    this.tokenLayer.sortableChildren = false;
    this.noteLayer.sortableChildren = false;
    // Under the interactive stage every visible shape catches the pointer; these only draw, so presses go through
    // to the objects and tokens beneath (the fog covers the whole board).
    this.fogLayer.eventMode = 'none';
    this.wallLayer.eventMode = 'none';
    this.eraseHighlight.eventMode = 'none';
    this.preview.eventMode = 'none';
    this.rotateHandle.visible = false;
    this.rotateHandle.eventMode = 'none';
    this.rotateHandle.cursor = 'grab';
    this.rotateHandle.on('pointerdown', this.onRotateHandlePointerDown);
    this.pingLayer.eventMode = 'none';
    app.stage.addChild(world, this.pingLayer);
    // Pixi gets the graphics back after the browser took them away, but only draws again when asked.
    app.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    window.addEventListener('keydown', this.onModifierKey);
    window.addEventListener('keyup', this.onModifierKey);
    window.addEventListener('blur', this.forgetAlt);
    this.host.addEventListener('pointerdown', this.noteAlt, { capture: true });
    this.host.addEventListener('pointermove', this.noteAlt, { capture: true });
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
    this.drawWorldBackground();
    this.resetView();
    // When a side panel opens or closes, or the tab bar appears, the map stays where it is on the screen; when the
    // window changes size, the middle of the view stays put instead of the top left corner.
    const placement = () => {
      const rect = this.host.getBoundingClientRect();
      return {
        left: rect.left,
        top: rect.top,
        width: app.screen.width,
        height: app.screen.height,
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight,
      };
    };
    let previous = placement();
    // Pixi draws right after a resize too; asking keeps the board drawn should that ever change.
    app.renderer.on('resize', () => {
      this.requestRender();
      const now = placement();
      if (now.windowWidth === previous.windowWidth && now.windowHeight === previous.windowHeight) {
        world.position.x -= now.left - previous.left;
        world.position.y -= now.top - previous.top;
      } else {
        world.position.x += (now.width - previous.width) / 2;
        world.position.y += (now.height - previous.height) / 2;
      }
      const turned = orientationFlipped(previous, now);
      previous = now;
      if (turned) {
        this.resetView(); // a tablet or phone turned: fit the board to its new shape
      }
    });
    // Pixi's resizeTo only reacts to window resizes; watch the host too so folding the side panel (or showing the
    // tab bar) lets the board reclaim the freed space instead of leaving it blank.
    this.resizeObserver = new ResizeObserver(() => app.resize());
    this.resizeObserver.observe(this.host);
    this.requestRender();
  }

  private readonly preventContextMenu = (e: Event): void => e.preventDefault();

  private readonly onContextRestored = (): void => this.requestRender();

  /** Where a pointer event is on the canvas, in its pixels (as Pixi's screen coordinates). */
  private canvasPoint(e: PointerEvent): Point2 {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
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
    this.touches.set(e.pointerId, this.canvasPoint(e));
    if (this.touches.size < 2) {
      return;
    }
    e.stopPropagation();
    if (this.mode !== 'pinch') {
      if (this.mode === 'draw') {
        this.drawing = [];
        this.preview.clear();
        this.mode = 'none';
      }
      this.onPointerUp();
      this.mode = 'pinch';
      this.requestRender();
    }
    this.startPinch();
  };

  /** Two fingers on the board: where they are now is where the pinch starts from. */
  private startPinch(): void {
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    const local = this.world.toLocal(middle);
    this.pinch = { distance, boardPoint: { x: local.x, y: local.y }, scale: this.world.scale.x };
  }

  private readonly onTouchMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' || !this.touches.has(e.pointerId)) {
      return;
    }
    this.touches.set(e.pointerId, this.canvasPoint(e));
    if (this.mode !== 'pinch' || !this.pinch || this.touches.size < 2) {
      return;
    }
    const [a, b] = [...this.touches.values()];
    const { distance, middle } = fingers(a, b);
    const view = pinchView(this.pinch, distance, middle, MIN_ZOOM, MAX_ZOOM);
    this.world.scale.set(view.scale);
    this.world.position.set(view.x, view.y);
    this.fitTokenNames();
    this.drawGrid();
    this.updateRotateHandle();
    this.requestRender();
  };

  /** A finger left the board: the pinch waits for two again, and is over once none are left. */
  private readonly onTouchUp = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') {
      return;
    }
    this.touches.delete(e.pointerId);
    if (this.mode !== 'pinch') {
      return;
    }
    if (this.touches.size >= 2) {
      this.startPinch();
    } else {
      this.pinch = null;
    }
    if (this.touches.size === 0) {
      this.mode = 'none';
      this.updateCursor();
    }
  };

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
    this.fitTokenNames();
    this.drawGrid();
    this.updateRotateHandle();
    this.drawEraseHighlight();
    this.requestRender();
  };

  private readonly onPointerDown = (e: FederatedPointerEvent): void => {
    if (this.mode === 'pinch') {
      return;
    }
    const panButton = e.button === 1 || e.button === 2;
    if (this.pingAtOnce(e)) {
      return;
    }
    if (this.clickDoor(e)) {
      return;
    }
    if (panButton || (this.tool === 'select' && e.button === 0)) {
      if (this.tool === 'select' && e.button === 0) {
        this.callbacks.selectToken(null);
        this.startHold(e);
      }
      this.mode = 'pan';
      this.panStart = { pointer: e.global.clone(), position: this.world.position.clone() };
      this.updateCursor();
    } else if (e.button === 0 && this.tool === 'pen' && this.canDraw) {
      const p = this.world.toLocal(e.global);
      this.mode = 'draw';
      this.drawing = [p.x, p.y];
      this.drawPreview();
    } else if (e.button === 0 && this.isLineTool() && this.canDraw) {
      const minLength = this.tool === 'grid-line' ? WALL_SNAP / 2 : 4 / this.world.scale.x;
      this.placeSegmentPoint(e, minLength, true, (from, to) => {
        this.drawing = [from.x, from.y, to.x, to.y];
        this.drawPreview();
        this.finishStroke();
      });
    } else if (e.button === 0 && this.tool === 'wall' && this.isGm) {
      this.placeSegmentPoint(e, WALL_SNAP / 2, true, (from, to) =>
        this.callbacks.addWall('WALL', from.x, from.y, to.x, to.y),
      );
    } else if (e.button === 0 && this.isDoorTool() && this.isGm) {
      this.placeSegmentPoint(e, WALL_SNAP / 2, false, (from, to) =>
        this.callbacks.addWall(this.wallKindOfTool(), from.x, from.y, to.x, to.y),
      );
    } else if (e.button === 0 && this.tool === 'circle-wall' && this.isGm) {
      this.placeSegmentPoint(e, WALL_SNAP / 2, false, (centre, edge) =>
        this.callbacks.addWalls('WALL', this.circleOf(centre, edge)),
      );
    } else if (e.button === 0 && this.tool === 'note' && this.isGm) {
      const p = this.world.toLocal(e.global);
      this.callbacks.placeNote(Math.round(this.clampX(p.x)), Math.round(this.clampY(p.y)));
    } else if (
      e.button === 0 &&
      ((this.tool === 'eraser' && this.canDraw) || (this.tool === 'wall-eraser' && this.isGm))
    ) {
      this.mode = 'erase';
      this.shiftHeld = e.shiftKey;
      this.eraseAt(this.world.toLocal(e.global));
    }
    this.requestRender();
  };

  private readonly onPointerMove = (e: FederatedPointerEvent): void => {
    if (this.mode === 'pinch') {
      return; // the fingers zoom and pan (onTouchMove)
    }
    // Tracked with every tool, so a held eraser key shows what it would erase before the pointer moves again.
    this.pointerOnBoard = this.world.toLocal(e.global);
    this.shiftHeld = e.shiftKey;
    if (this.activeEraser() && this.mode !== 'erase') {
      this.drawEraseHighlight();
    }
    if (
      this.objectMenuPress &&
      Math.hypot(
        e.global.x - this.objectMenuPress.start.x,
        e.global.y - this.objectMenuPress.start.y,
      ) > PING_HOLD_SLOP_PX
    ) {
      this.objectMenuPress = null;
    }
    // A press that may still become a ping does not pan or drag until it has clearly moved.
    if (this.hold) {
      if (
        Math.hypot(e.global.x - this.hold.start.x, e.global.y - this.hold.start.y) <=
        PING_HOLD_SLOP_PX
      ) {
        this.hold.shift ||= e.shiftKey;
        return;
      }
      this.cancelHold();
    }
    // While a wall chain is open the preview rubber-bands from the last point to the cursor, with no button held.
    if (this.mode === 'none' && this.isChainTool() && this.wallAnchor) {
      const p = this.linePoint(e);
      this.wallDraft = { x1: this.wallAnchor.x, y1: this.wallAnchor.y, x2: p.x, y2: p.y };
      this.drawWallDraft();
      return;
    }
    // Before the first point of a line, wall or door, still show which end Ctrl would start it from.
    if (
      this.mode === 'none' &&
      ((this.isLineTool() && this.canDraw) || (this.isWallTool() && this.isGm))
    ) {
      this.linePoint(e);
      this.preview.clear();
      this.drawSnapRing();
      this.requestRender();
      return;
    }
    switch (this.mode) {
      case 'pan':
        if (this.panStart) {
          this.world.position.set(
            this.panStart.position.x + e.global.x - this.panStart.pointer.x,
            this.panStart.position.y + e.global.y - this.panStart.pointer.y,
          );
          this.requestRender();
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
      case 'drag':
      case 'objectDrag':
      case 'turn':
        this.dragOrTurn(e.global, e.altKey);
        break;
      case 'noteDrag':
        this.dragNoteTo(e);
        break;
      default:
        break;
    }
  };

  private readonly onPointerUp = (): void => {
    if (this.mode === 'pinch') {
      return; // ends once every finger has left (onTouchUp)
    }
    this.cancelHold();
    if (this.objectMenuPress) {
      const { id, start } = this.objectMenuPress;
      this.objectMenuPress = null;
      if (this.objectViews.has(id)) {
        this.callbacks.openObjectMenu(id, start.x, start.y);
      }
    }
    if (this.mode === 'draw') {
      this.finishStroke();
    } else if (this.mode === 'drag' && this.drag) {
      const { id, x, y, states } = this.drag;
      const view = this.tokenViews.get(id);
      if (states && view && x === view.token.x && y === view.token.y) {
        const centre = this.world.toGlobal(view.container.position);
        this.callbacks.openStates(id, centre.x, centre.y);
      } else {
        this.callbacks.moveToken(id, x, y, view?.token.rotation ?? 0, true);
      }
      this.drag = null;
    } else if (this.mode === 'noteDrag' && this.noteDrag) {
      // A click (no real movement) opens the note; an actual drag settles its new position.
      const { id, x, y, moved } = this.noteDrag;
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
    } else if (this.mode === 'objectDrag' && this.objectDrag) {
      const { id, x, y, startX, startY } = this.objectDrag;
      const view = this.objectViews.get(id);
      if (view && (x !== startX || y !== startY)) {
        this.callbacks.moveObject(id, x, y, view.object.rotation, true);
      }
      this.objectDrag = null;
    } else if (this.mode === 'turn' && this.turn) {
      const { id, start, rotation } = this.turn;
      const target = this.turnable(id);
      if (target && rotation !== start) {
        this.sendTurn(target, rotation, true);
      }
      this.turn = null;
      this.updateRotateHandle();
    }
    this.mode = 'none';
    this.dragPointer = null;
    this.panStart = null;
    this.updateCursor();
    this.requestRender();
  };

  /** The GM clicked a door with the move tool: opens or closes it, or reveals a secret one. Returns whether it did. */
  private clickDoor(e: FederatedPointerEvent): boolean {
    if (e.button !== 0 || this.tool !== 'select' || !this.isGm) {
      return false;
    }
    const door = this.doorAt(this.world.toLocal(e.global));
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

  // ---- ping ----

  /** Alt+click with the select tool pings right away (Shift+Alt also pulls). Returns whether it did. */
  private pingAtOnce(e: FederatedPointerEvent): boolean {
    if (e.button !== 0 || this.tool !== 'select' || !e.altKey) {
      return false;
    }
    const p = this.world.toLocal(e.global);
    this.callbacks.ping(Math.round(this.clampX(p.x)), Math.round(this.clampY(p.y)), e.shiftKey);
    return true;
  }

  private startHold(e: FederatedPointerEvent): void {
    this.cancelHold();
    const p = this.world.toLocal(e.global);
    this.hold = {
      timer: setTimeout(() => this.pingFromHold(), PING_HOLD_MS),
      start: e.global.clone(),
      x: Math.round(this.clampX(p.x)),
      y: Math.round(this.clampY(p.y)),
      shift: e.shiftKey,
    };
  }

  private cancelHold(): void {
    if (this.hold) {
      clearTimeout(this.hold.timer);
      this.hold = null;
    }
  }

  /** The press stayed put: it is a ping, and whatever it started (pan, drag, note click) is dropped. */
  private pingFromHold(): void {
    const hold = this.hold;
    if (!hold || this.destroyed) {
      return;
    }
    this.hold = null;
    this.mode = 'none';
    this.panStart = null;
    this.drag = null;
    this.noteDrag = null;
    this.noteClickId = null;
    this.objectDrag = null;
    this.updateCursor();
    this.callbacks.ping(hold.x, hold.y, hold.shift || this.shiftHeld);
  }

  private readonly onModifierKey = (e: KeyboardEvent): void => {
    if (this.shiftHeld !== e.shiftKey) {
      this.shiftHeld = e.shiftKey;
      this.drawEraseHighlight();
    }
    if (e.key !== 'Alt') {
      return;
    }
    // Alt snaps a token or object being dragged (and turns an object in steps): pressing or releasing it takes effect
    // without moving the pointer. Holding it from the press would ping instead, so it only counts mid-drag.
    if (this.dragPointer && this.isDragging()) {
      this.altUsed = true;
      this.dragOrTurn(this.dragPointer, e.altKey);
    }
    // Firefox on Windows and Linux opens its menu bar when Alt is released, unless the release is cancelled.
    if (this.altUsed) {
      e.preventDefault();
      if (e.type === 'keyup') {
        this.altUsed = false;
      }
    }
  };

  private readonly noteAlt = (e: PointerEvent): void => {
    this.altUsed ||= e.altKey;
  };

  private readonly forgetAlt = (): void => {
    this.altUsed = false;
  };

  private isDragging(): boolean {
    return this.mode === 'drag' || this.mode === 'objectDrag' || this.mode === 'turn';
  }

  /** Follows the pointer (in screen coordinates) with the token or object being dragged or turned. */
  private dragOrTurn(pointer: Point, snap: boolean): void {
    this.dragPointer = pointer.clone();
    if (this.mode === 'drag') {
      this.dragTo(pointer, snap);
    } else if (this.mode === 'objectDrag') {
      this.dragObjectTo(pointer, snap);
    } else if (this.mode === 'turn') {
      this.turnTo(pointer, snap);
    }
  }

  private dropPing(ping: ActivePing): void {
    if (ping.removal !== null) {
      clearTimeout(ping.removal);
    }
    this.pings = this.pings.filter((p) => p !== ping);
    ping.rings.destroy();
    ping.label.destroy();
  }

  /**
   * Each frame while a moving ping is shown: takes away the moving pings whose time is up, and returns whether any are
   * left, so the board is drawn frame after frame only while there are. A still ping needs no frames (see showPing).
   */
  private readonly animatePings = (): boolean => {
    const now = performance.now();
    this.pings
      .filter((ping) => !ping.still && now - ping.started >= PING_DURATION_MS)
      .forEach((ping) => this.dropPing(ping));
    return this.pings.some((ping) => !ping.still);
  };

  /**
   * Before each drawing of the board: lays the pings over it as they look now (see {@link pingLook}), each on its map
   * point, or as an arrow at the window edge pointing at it.
   */
  private drawPings(): void {
    if (this.pings.length === 0) {
      return;
    }
    const now = performance.now();
    const { width, height } = this.app.screen;
    for (const ping of this.pings) {
      const age = now - ping.started;
      const { rings, label, color } = ping;
      const shown = ping.mapId === this.mapId;
      rings.visible = shown;
      label.visible = shown;
      if (!shown) {
        continue;
      }
      const look = pingLook(age, ping.still);
      const fade = look.fade;
      const s = this.world.toGlobal(new Point(ping.x, ping.y));
      rings.clear();
      if (s.x >= 0 && s.x <= width && s.y >= 0 && s.y <= height) {
        for (const ring of look.rings) {
          rings.circle(s.x, s.y, ring.radius).stroke({ width: 3, color, alpha: ring.alpha });
        }
        rings
          .circle(s.x, s.y, 5)
          .fill({ color, alpha: fade })
          .stroke({ width: 1.5, color: 0x000000, alpha: 0.6 * fade });
        label.anchor.set(0.5, 0);
        label.position.set(s.x, s.y + 12);
      } else {
        const cx = width / 2;
        const cy = height / 2;
        const dx = s.x - cx;
        const dy = s.y - cy;
        const k = Math.min(
          (cx - PING_EDGE_MARGIN) / Math.max(Math.abs(dx), 1e-6),
          (cy - PING_EDGE_MARGIN) / Math.max(Math.abs(dy), 1e-6),
        );
        const ax = cx + dx * k;
        const ay = cy + dy * k;
        const angle = Math.atan2(dy, dx);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        rings
          .poly([
            ax + cos * 14,
            ay + sin * 14,
            ax - cos * 8 - sin * 10,
            ay - sin * 8 + cos * 10,
            ax - cos * 8 + sin * 10,
            ay - sin * 8 - cos * 10,
          ])
          .fill({ color, alpha: fade * look.pulse })
          .stroke({ width: 2, color: 0x000000, alpha: 0.5 * fade });
        label.anchor.set(0.5, 0.5);
        label.position.set(ax - cos * 30, ay - sin * 30);
      }
      label.alpha = fade;
    }
  }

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
    } else if (this.activeEraser()) {
      // The eraser ring drawn at the pointer stands in for the cursor.
      cursor = 'none';
    } else if (this.tool === 'select') {
      cursor = 'grab';
    }
    this.app.canvas.style.cursor = cursor;
  }

  // ---- drawing ----

  private drawPreview(): void {
    this.preview.clear();
    this.paintStroke(this.preview, this.penColor, this.penWidth, this.drawing);
    this.requestRender();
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
    this.requestRender();
  }

  private dropPending(graphics: Graphics): void {
    if (this.pendingStrokes.delete(graphics) && !graphics.destroyed) {
      graphics.destroy();
      this.requestRender();
    }
  }

  private paintStroke(
    g: Graphics,
    colorHex: string,
    width: number,
    points: readonly number[],
  ): void {
    const { color, alpha } = parseColor(colorHex);
    if (points.length === 2) {
      g.circle(points[0], points[1], width / 2).fill({ color, alpha });
      return;
    }
    g.moveTo(points[0], points[1]);
    for (let i = 2; i + 1 < points.length; i += 2) {
      g.lineTo(points[i], points[i + 1]);
    }
    g.stroke({ width, color, alpha, cap: 'round', join: 'round' });
  }

  /**
   * What the wall eraser takes at {@code p}: every wall, door and window under it, whole. With Shift only the nearest
   * plain wall, and of that only the stretch between the walls crossing it (doors and windows are left alone).
   */
  private wallsToErase(p: Point): { wall: Wall; segment: Segment }[] {
    const slack = this.eraseRadius();
    const walls = this.lastState?.walls ?? [];
    const near = walls
      .filter((w) => !this.erasingWalls.has(w.id))
      .map((wall) => ({
        wall,
        distance: distanceToSegment(p.x, p.y, wall.x1, wall.y1, wall.x2, wall.y2),
      }))
      .filter(({ distance }) => distance <= slack);
    if (!this.shiftHeld) {
      return near.map(({ wall }) => ({ wall, segment: wall }));
    }
    const nearest = near
      .filter(({ wall }) => wall.kind === 'WALL')
      .sort((a, b) => a.distance - b.distance)[0]?.wall;
    if (!nearest) {
      return [];
    }
    const others = walls.filter((w) => w.id !== nearest.id);
    return [{ wall: nearest, segment: wallPieceAt(nearest, others, p.x, p.y) }];
  }

  /** The drawings the eraser takes at {@code p}: those its ring touches. Players only erase drawings made by players. */
  private strokesToErase(p: Point): Stroke[] {
    const radius = this.eraseRadius();
    return (this.lastState?.strokes ?? []).filter(
      (stroke) =>
        this.strokeViews.has(stroke.id) &&
        !this.erasing.has(stroke.id) &&
        (this.isGm || stroke.playerDrawn) &&
        distanceToPolyline(p.x, p.y, stroke.points) <= stroke.width / 2 + radius,
    );
  }

  /** How far from the pointer, in board pixels, the erasers reach: a fixed distance on screen. */
  private eraseRadius(): number {
    return ERASE_RADIUS_PX / this.world.scale.x;
  }

  /** The eraser in hand, if this user may use it. */
  private activeEraser(): 'eraser' | 'wall-eraser' | null {
    if (this.tool === 'eraser' && this.canDraw) {
      return 'eraser';
    }
    if (this.tool === 'wall-eraser' && this.isGm) {
      return 'wall-eraser';
    }
    return null;
  }

  /** Marks what the eraser would take at the pointer, and rings the pointer with the eraser's reach. */
  private drawEraseHighlight(): void {
    const g = this.eraseHighlight.clear();
    this.requestRender();
    const p = this.pointerOnBoard;
    const eraser = this.activeEraser();
    if (!p || !eraser) {
      return;
    }
    const scale = this.world.scale.x;
    if (eraser === 'wall-eraser') {
      // Wide enough to cover a door, and at least 10 screen pixels when zoomed out.
      const width = Math.max(this.doorThickness + 4, 10 / scale);
      for (const { segment } of this.wallsToErase(p)) {
        g.moveTo(segment.x1, segment.y1).lineTo(segment.x2, segment.y2);
      }
      g.stroke({ width, color: ERASE_HIGHLIGHT_COLOR, alpha: 0.55, cap: 'round' });
    } else {
      for (const stroke of this.strokesToErase(p)) {
        this.paintStroke(g, '#ff4d4d8c', stroke.width + 6 / scale, stroke.points);
      }
    }
    const radius = this.eraseRadius();
    g.circle(p.x, p.y, radius).stroke({ width: 3 / scale, color: 0x000000, alpha: 0.5 });
    g.circle(p.x, p.y, radius).stroke({ width: 1.5 / scale, color: 0xffffff });
  }

  private readonly onPointerLeave = (): void => {
    this.pointerOnBoard = null;
    this.drawEraseHighlight();
  };

  private eraseAt(p: Point): void {
    if (this.tool === 'wall-eraser') {
      for (const { wall } of this.wallsToErase(p)) {
        this.erasingWalls.add(wall.id);
        if (this.shiftHeld) {
          this.callbacks.eraseWallPiece(
            wall.id,
            Math.round(p.x * 100) / 100,
            Math.round(p.y * 100) / 100,
          );
        } else {
          this.callbacks.removeWall(wall.id);
        }
        // If the server rejects the removal, the wall can be erased again.
        setTimeout(() => this.erasingWalls.delete(wall.id), 2500);
      }
      this.drawEraseHighlight();
      return;
    }

    for (const { id } of this.strokesToErase(p)) {
      this.erasing.add(id);
      this.strokeViews.get(id)!.visible = false;
      this.callbacks.eraseStroke(id);
      // If the server rejects the erase, bring the stroke back.
      setTimeout(() => {
        this.erasing.delete(id);
        const existing = this.strokeViews.get(id);
        if (existing && !existing.destroyed) {
          existing.visible = true;
          this.requestRender();
        }
      }, 2500);
    }
    this.drawEraseHighlight();
  }

  // ---- walls ----

  private snapToWallGrid(p: Point, free: boolean): { x: number; y: number } {
    const snap = (v: number) => (free ? Math.round(v) : Math.round(v / WALL_SNAP) * WALL_SNAP);
    return { x: this.clampX(snap(p.x)), y: this.clampY(snap(p.y)) };
  }

  /**
   * Tools whose segments are placed click by click from an anchor: walls and lines as chains, doors one at a time,
   * and circle walls from the centre to a point on the edge.
   */
  private isChainTool(): boolean {
    return (
      this.tool === 'wall' || this.tool === 'circle-wall' || this.isLineTool() || this.isDoorTool()
    );
  }

  private isLineTool(): boolean {
    return this.tool === 'line' || this.tool === 'grid-line';
  }

  /** Tools that place a single segment: doors, secret doors and windows. */
  private isDoorTool(): boolean {
    return this.tool === 'door' || this.tool === 'secret' || this.tool === 'window';
  }

  /**
   * A click with a line, wall or door tool. The first click sets the anchor; each later one at least
   * {@code minLength} away commits a segment from the anchor. A chain (walls, lines) then carries on from the new
   * point, re-anchoring on a click that was too short; a single segment (doors) ends there and ignores a short click.
   * Escape or the end-line key ends either.
   */
  private placeSegmentPoint(
    e: FederatedPointerEvent,
    minLength: number,
    chain: boolean,
    commit: (from: { x: number; y: number }, to: { x: number; y: number }) => void,
  ): void {
    const p = this.linePoint(e);
    const anchor = this.wallAnchor;
    if (anchor) {
      const longEnough = Math.hypot(p.x - anchor.x, p.y - anchor.y) >= minLength;
      if (longEnough) {
        commit(anchor, p);
      }
      if (!chain) {
        if (longEnough) {
          this.endWallChain();
        }
        return;
      }
    }
    this.wallAnchor = p;
    this.wallDraft = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
    this.drawWallDraft();
  }

  /**
   * Where a straight line, wall or door point lands. Ctrl (Cmd on a Mac) puts it exactly on the end of a nearby line
   * (for walls and doors: of a wall or door), before any other snapping. Alt flips the tool's snapping: Line snaps to
   * the half-square grid while it is held, Grid line, walls and doors place freely. A point that is not snapped keeps
   * the segment horizontal, vertical or at 45° while Shift is held; snapping wins when both apply.
   */
  private linePoint(e: FederatedPointerEvent): { x: number; y: number } {
    const p = this.world.toLocal(e.global);
    this.lineSnap =
      e.ctrlKey || e.metaKey ? this.nearestLineEnd(p, LINE_END_SNAP_PX / this.world.scale.x) : null;
    if (this.lineSnap) {
      return this.lineSnap;
    }
    const snap = snapsToGridByDefault(this.tool) !== e.altKey;
    if (!snap && e.shiftKey && this.wallAnchor) {
      return this.lockAngle(this.wallAnchor, p);
    }
    return this.snapToWallGrid(p, !snap);
  }

  /**
   * The end of a drawn line (for the wall and door tools: of a wall or door) within {@code radius} of {@code p},
   * nearest first; never the point being drawn from.
   */
  private nearestLineEnd(p: Point, radius: number): { x: number; y: number } | null {
    const ends: [number, number][] =
      ctrlSnapTarget(this.tool) === 'wall'
        ? (this.lastState?.walls ?? []).flatMap((w): [number, number][] => [
            [w.x1, w.y1],
            [w.x2, w.y2],
          ])
        : (this.lastState?.strokes ?? []).flatMap((s): [number, number][] => {
            const n = s.points.length;
            return [
              [s.points[0], s.points[1]],
              [s.points[n - 2], s.points[n - 1]],
            ];
          });
    const anchor = this.wallAnchor;
    let best: { x: number; y: number } | null = null;
    let bestDistance = radius;
    for (const [x, y] of ends) {
      if (anchor && Math.hypot(x - anchor.x, y - anchor.y) < 0.5) {
        continue;
      }
      const distance = Math.hypot(p.x - x, p.y - y);
      if (distance <= bestDistance) {
        best = { x, y };
        bestDistance = distance;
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
        .stroke({ width: 2 / scale, color: SNAP_RING_COLOR });
    }
  }

  /** {@code p} moved onto the nearest horizontal, vertical or 45° line through {@code from}. */
  private lockAngle(
    from: { x: number; y: number },
    p: { x: number; y: number },
  ): { x: number; y: number } {
    const step = Math.PI / 4;
    const angle = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / step) * step;
    const length = (p.x - from.x) * Math.cos(angle) + (p.y - from.y) * Math.sin(angle);
    return {
      x: this.clampX(Math.round(from.x + Math.cos(angle) * length)),
      y: this.clampY(Math.round(from.y + Math.sin(angle) * length)),
    };
  }

  private isWallTool(): boolean {
    return this.tool === 'wall' || this.tool === 'circle-wall' || this.isDoorTool();
  }

  /** The ring of wall segments a circle wall from {@code centre} through {@code edge} is built from. */
  private circleOf(centre: { x: number; y: number }, edge: { x: number; y: number }): Segment[] {
    const radius = Math.hypot(edge.x - centre.x, edge.y - centre.y);
    return circleSegments(centre.x, centre.y, radius, CIRCLE_SEGMENT_LENGTH);
  }

  private wallKindOfTool(): WallKind {
    switch (this.tool) {
      case 'door':
        return 'DOOR';
      case 'secret':
        return 'SECRET_DOOR';
      case 'window':
        return 'WINDOW';
      default:
        return 'WALL';
    }
  }

  private drawWallDraft(): void {
    const d = this.wallDraft;
    this.preview.clear();
    this.requestRender();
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
      this.preview.poly(corners).fill({ color, alpha: 0.5 });
      this.preview.poly(corners).stroke({ width: 2, color, alpha: 0.85 });
      this.drawSnapRing();
      return;
    }
    if (this.tool === 'secret') {
      const corners = doorRectangle(d.x1, d.y1, d.x2, d.y2, this.doorThickness);
      this.preview.poly(corners).fill({ color, alpha: 0.5 });
      secretDoorMark(this.preview, corners, this.doorThickness);
      this.drawSnapRing();
      return;
    }
    if (this.tool === 'window') {
      const thickness = windowThickness(this.doorThickness);
      windowMark(this.preview, d.x1, d.y1, d.x2, d.y2, thickness, colorNumber(color), true, 0.85);
      this.drawSnapRing();
      return;
    }
    if (this.tool === 'circle-wall') {
      const scale = this.world.scale.x;
      const ring = this.circleOf({ x: d.x1, y: d.y1 }, { x: d.x2, y: d.y2 });
      ring.forEach((s) => this.preview.moveTo(s.x1, s.y1).lineTo(s.x2, s.y2));
      this.preview.stroke({ width: 5, color, alpha: 0.8, cap: 'round' });
      this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
      this.preview.stroke({ width: 1.5 / scale, color, alpha: 0.6 });
      this.preview.circle(d.x1, d.y1, 4 / scale).fill({ color, alpha: 0.8 });
      this.drawSnapRing();
      return;
    }
    this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
    this.preview.stroke({ width: 5, color, alpha: 0.8, cap: 'round' });
    this.drawSnapRing();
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
   * hidden; once revealed, as a door marked with a purple dashed outline and a centre diamond. A window is a thin
   * rectangle: pale glass with a pane line when open, filled with shutter slats when closed. Walls drawn before
   * colors existed keep the old look: red for the GM and brown for players, doors orange when closed and green when
   * open, hidden secret doors purple. The game master gets all of them and can click a door to open or close it, or
   * a hidden secret door to reveal it. With fog of war on, players receive the walls they have explored and the
   * doors (also revealed secret doors) whose centre they have seen; a secret door they have not found arrives as a
   * plain wall.
   */
  private syncWalls(state: RenderState): void {
    // The door thickness and the viewer's role change how the walls look, so they redraw them too.
    const drawn = this.wallsDrawn;
    if (
      drawn &&
      drawn.walls === state.walls &&
      drawn.doorThickness === state.doorThickness &&
      drawn.isGm === this.isGm
    ) {
      return;
    }
    this.wallsDrawn = { walls: state.walls, doorThickness: state.doorThickness, isGm: this.isGm };
    this.drawEraseHighlight();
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
        g.stroke({ width: 5, color: wall.color ?? SECRET_COLOR, alpha: 0.95 });
      } else if (wall.kind === 'WINDOW') {
        const color = wall.color ? colorNumber(wall.color) : WINDOW_COLOR;
        const thickness = windowThickness(state.doorThickness);
        windowMark(g, wall.x1, wall.y1, wall.x2, wall.y2, thickness, color, wall.doorOpen);
      } else {
        // A door (or a revealed secret door) is a rectangle: as long as the opening, as thick as the GM chose.
        // In its own color an open door is only outlined, so open and closed still tell apart.
        const color = wall.color ?? (wall.doorOpen ? OPEN_DOOR_COLOR : DOOR_COLOR);
        const corners = doorRectangle(wall.x1, wall.y1, wall.x2, wall.y2, state.doorThickness);
        g.poly(corners).fill({ color, alpha: wall.color && wall.doorOpen ? 0.25 : 0.9 });
        if (secret) {
          // A revealed secret door keeps the open/closed fill, but a purple dashed outline and a purple diamond
          // at its centre set it apart from an ordinary door, for everybody.
          secretDoorMark(g, corners, state.doorThickness);
        } else {
          g.poly(corners).stroke({ width: 2, color, alpha: 0.95 });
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
    this.fogSprite?.destroy({ texture: true, textureSource: true });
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
        const alpha =
          this.fogMask.isVisibleCell(col, row) && sights.length === 0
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
      const texture = Texture.from(cells, true); // not kept in Pixi's global cache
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
    const texture = Texture.from(canvas, true);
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
    this.worldSize = {
      x: state.originX,
      y: state.originY,
      width: state.worldWidth,
      height: state.worldHeight,
    };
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
      this.showingMapPicture(null);
      this.callbacks.pictureChanged(null);
      return;
    }
    this.callbacks.pictureChanged(null); // until the new picture has loaded
    const url = state.mapUrl;
    this.loadTexture(url)
      .then((texture) => {
        if (this.destroyed) {
          return;
        }
        if (request !== this.mapRequest) {
          // Another map was chosen while this picture loaded: let it go, unless it is wanted or shown after all.
          if (url !== this.mapUrl && url !== this.shownMapUrl) {
            this.forgetTexture(url);
          }
          return;
        }
        this.mapLayer.removeChildren().forEach((child) => child.destroy());
        this.mapLayer.addChild(new Sprite(texture));
        this.showingMapPicture(url);
        this.requestRender();
        this.callbacks.pictureChanged({ width: texture.width, height: texture.height });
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
    this.drawEraseHighlight();
  }

  private syncTokens(state: RenderState): void {
    const seen = new Set<string>();
    const campaignStates = statesById(state.campaignStates);
    for (const token of state.tokens) {
      seen.add(token.id);
      let view = this.tokenViews.get(token.id);
      const signature = `${token.type}|${token.label}|${token.color}|${token.imageId ?? ''}`;
      if (!view || view.signature !== signature) {
        view?.container.destroy({ children: true });
        view = this.createTokenView(token, signature, state);
        this.tokenViews.set(token.id, view);
        this.tokenLayer.addChild(view.container);
      }
      view.token = token;
      // The game master sees every token, but dims the ones the players cannot see.
      view.container.alpha =
        state.isGm &&
        token.type === 'NPC' &&
        (!token.revealed || (this.fogMask && !this.fogMask.isVisibleAt(token.x, token.y)))
          ? 0.45
          : 1;
      const acted = state.turnsEnabled && token.acted;
      view.face.alpha = acted ? ACTED_ALPHA : 1;
      view.actedBadge.visible = acted;
      this.syncStateBadges(
        view,
        stateBadges(token, campaignStates, state.statesEnabled, state.showStateTurns),
      );
      if (this.drag?.id !== token.id) {
        view.container.position.set(token.x, token.y);
      }
      if (this.turn?.id !== token.id) {
        this.faceToken(view, token.rotation ?? 0);
      }
      this.applyInteractivity(view);
    }
    for (const [id, view] of this.tokenViews) {
      if (!seen.has(id)) {
        view.container.destroy({ children: true });
        this.tokenViews.delete(id);
        if (this.drag?.id === id || this.turn?.id === id) {
          this.drag = null;
          this.turn = null;
          this.mode = 'none';
        }
        if (this.selectedId === id) {
          this.callbacks.selectToken(null);
        }
      }
    }
    this.updateRotateHandle();
  }

  /** Sizes the token names for the zoom, so they stay readable when zoomed out. */
  private fitTokenNames(): void {
    const scale = tokenNameScale(this.world.scale.x);
    this.tokenViews.forEach((view) => view.name.scale.set(scale));
  }

  /** Turns the token's face; the pointer shows once it faces any other way than up. */
  private faceToken(view: TokenView, rotation: number): void {
    view.face.angle = rotation;
    view.pointer.visible = rotation !== 0;
  }

  private createTokenView(token: Token, signature: string, state: RenderState): TokenView {
    const { color, alpha } = parseColor(token.color);
    const container = new Container();
    container.hitArea = new Circle(0, 0, TOKEN_RADIUS);
    container.interactiveChildren = false;
    const face = new Container();
    container.addChild(face);

    const rim = token.type === 'PC' ? 0xffffff : 0x1a1a1a;
    const body = new Graphics()
      .circle(0, 0, TOKEN_RADIUS)
      .fill({ color, alpha })
      .stroke({ width: 4, color: rim, alpha: 0.95 });
    face.addChild(body);

    const initialsText = new Text({
      text: initials(token.label),
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 20,
        fontWeight: '700',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 3 },
      },
    });
    initialsText.anchor.set(0.5);
    face.addChild(initialsText);

    if (token.imageId) {
      this.addTokenImage(face, state.tokenImageUrl(token.imageId), initialsText);
    }

    // A notch on the rim at the top of the face, so it points the way the token is turned.
    const pointer = new Graphics()
      .poly([0, -TOKEN_RADIUS - 9, -7, -TOKEN_RADIUS + 1, 7, -TOKEN_RADIUS + 1])
      .fill({ color: rim, alpha: 0.95 })
      .stroke({ width: 1.5, color: token.type === 'PC' ? 0x1a1a1a : 0xffffff, alpha: 0.8 });
    face.addChild(pointer);

    const name = new Text({
      text: token.label,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: TOKEN_NAME_FONT_SIZE,
        fontWeight: '600',
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 4 },
      },
    });
    name.anchor.set(0.5, 0);
    name.position.set(0, TOKEN_RADIUS + 4);
    name.scale.set(tokenNameScale(this.world.scale.x));
    container.addChild(name);

    const selection = new Graphics()
      .circle(0, 0, TOKEN_RADIUS + 6)
      .stroke({ width: 3, color: 0xffd60a });
    selection.visible = token.id === this.selectedId;
    // Under the face, so the pointer on the rim is drawn over the ring.
    container.addChildAt(selection, 0);

    // A green tick in the top right corner once the token has acted this turn; it stays put when the token turns.
    const corner = TOKEN_RADIUS * Math.SQRT1_2;
    const actedBadge = new Graphics()
      .circle(0, 0, ACTED_BADGE_RADIUS)
      .fill({ color: 0x2e9e4f })
      .stroke({ width: 2, color: 0xffffff })
      .moveTo(-4.5, 0.5)
      .lineTo(-1.5, 3.5)
      .lineTo(4.5, -3)
      .stroke({ width: 2.5, color: 0xffffff, cap: 'round', join: 'round' });
    actedBadge.position.set(corner, -corner);
    actedBadge.visible = false;
    container.addChild(actedBadge);

    const stateBadges = new Container();
    container.addChild(stateBadges);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.onTokenPointerDown(token.id, container, e),
    );
    container.on('pointerover', () => this.onTokenHover(token.id));
    container.on('pointerout', () => this.callbacks.hoverToken(null, 0, 0, 0));
    const view = {
      container,
      face,
      pointer,
      name,
      token,
      signature,
      selection,
      actedBadge,
      stateBadges,
      statesSignature: '',
    };
    this.faceToken(view, token.rotation ?? 0);
    return view;
  }

  /**
   * The badges of the token's states along the left of its rim, from the lower left up to the top; past
   * {@link MAX_STATE_BADGES} the last one counts the rest. A state set for some turns shows how many are left.
   */
  private syncStateBadges(view: TokenView, shown: readonly StateBadge[]): void {
    const signature = stateBadgesSignature(shown);
    if (signature === view.statesSignature) {
      return;
    }
    view.statesSignature = signature;
    view.stateBadges.removeChildren().forEach((child) => child.destroy({ children: true }));
    const overflow = shown.length > MAX_STATE_BADGES;
    const badges = overflow ? shown.slice(0, MAX_STATE_BADGES - 1) : shown;
    const place = (index: number): { x: number; y: number } => {
      const angle = ((STATE_BADGE_FIRST_ANGLE + index * STATE_BADGE_STEP) * Math.PI) / 180;
      const distance = TOKEN_RADIUS + 2;
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
    };
    badges.forEach(({ state: s, turnsLeft }, index) => {
      const badge = new Container();
      badge.position.copyFrom(place(index));
      badge.addChild(
        new Graphics()
          .circle(0, 0, STATE_BADGE_RADIUS)
          .fill({ color: STATE_BADGE_COLOR })
          .stroke({ width: 1.5, color: 0xffffff }),
      );
      this.loadStateIcon(s.icon)
        .then((texture) => {
          if (badge.destroyed) {
            return;
          }
          const icon = new Sprite(texture);
          icon.anchor.set(0.5);
          icon.scale.set(STATE_ICON_SIZE / texture.width);
          badge.addChildAt(icon, 1);
          this.requestRender();
        })
        .catch((error) => console.error('Could not draw a state icon', error));
      if (turnsLeft !== null) {
        const turns = new Text({
          text: String(turnsLeft),
          style: {
            fontFamily: 'system-ui, sans-serif',
            fontSize: 10,
            fontWeight: '700',
            fill: 0xffd60a,
            stroke: { color: 0x000000, width: 3 },
          },
        });
        turns.anchor.set(0.5);
        turns.position.set(-STATE_BADGE_RADIUS + 1, STATE_BADGE_RADIUS - 2);
        badge.addChild(turns);
      }
      view.stateBadges.addChild(badge);
    });
    if (overflow) {
      const more = new Container();
      more.position.copyFrom(place(MAX_STATE_BADGES - 1));
      more.addChild(
        new Graphics()
          .circle(0, 0, STATE_BADGE_RADIUS)
          .fill({ color: STATE_BADGE_COLOR })
          .stroke({ width: 1.5, color: 0xffffff }),
      );
      const count = new Text({
        text: `+${shown.length - badges.length}`,
        style: {
          fontFamily: 'system-ui, sans-serif',
          fontSize: 10,
          fontWeight: '700',
          fill: 0xffffff,
        },
      });
      count.anchor.set(0.5);
      more.addChild(count);
      view.stateBadges.addChild(more);
    }
  }

  /** A state icon drawn white, as a texture; made once per icon. */
  private loadStateIcon(icon: string): Promise<Texture> {
    return this.textures.get(`state:${icon}`, async () => {
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(stateIcon(icon), '#ffffff', 48))}`;
      await image.decode();
      return { texture: Texture.from(image, true) };
    });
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
        this.requestRender();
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

  /**
   * With the select tool every token can be hovered, to show its states and wounds; only those the viewer may move
   * take a press, the others leave it to the board (which pans).
   */
  private applyInteractivity(view: TokenView): void {
    const hoverable = this.tool === 'select';
    const draggable = hoverable && this.canDrag(view.token);
    view.container.eventMode = hoverable ? 'static' : 'none';
    view.container.cursor = !draggable ? 'default' : this.rotateHeld ? 'crosshair' : 'grab';
  }

  /** Not while a token is dragged or turned: the list would follow the pointer around. */
  private onTokenHover(id: string): void {
    const view = this.tokenViews.get(id);
    if (!view || this.mode !== 'none') {
      return;
    }
    const centre = this.world.toGlobal(view.container.position);
    this.callbacks.hoverToken(id, centre.x, centre.y, TOKEN_RADIUS * this.world.scale.x);
  }

  private onTokenPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    this.callbacks.hoverToken(null, 0, 0, 0);
    const view = this.tokenViews.get(id);
    if (!view || !this.canDrag(view.token)) {
      return; // not the viewer's to move: the board pans as if the token were not there
    }
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      this.callbacks.selectToken(id);
      const centre = this.world.toGlobal(view.container.position);
      this.callbacks.openHitPoints(id, centre.x, centre.y);
      return;
    }
    const target = this.rotateHeld ? this.turnable(id) : null;
    if (target) {
      this.callbacks.selectToken(id);
      this.startTurn(target, e);
      return;
    }
    if (this.pingAtOnce(e)) {
      return;
    }
    this.startHold(e);
    const pointer = this.world.toLocal(e.global);
    this.mode = 'drag';
    this.dragPointer = null;
    this.drag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      x: container.x,
      y: container.y,
      states: e.shiftKey,
    };
    this.tokenLayer.addChild(container); // bring to front
    this.requestRender();
    this.callbacks.selectToken(id);
    this.app.canvas.style.cursor = 'grabbing';
  }

  /** Moves the dragged token under the pointer; with {@code snap}, to the nearest half square like walls and lines. */
  private dragTo(screen: Point, snap: boolean): void {
    if (!this.drag) {
      return;
    }
    const view = this.tokenViews.get(this.drag.id);
    if (!view) {
      return;
    }
    const pointer = this.world.toLocal(screen);
    let target = { x: pointer.x + this.drag.offset.x, y: pointer.y + this.drag.offset.y };
    if (snap) {
      target = snapToHalfSquares(target.x, target.y, GRID_SIZE);
    }
    const x = Math.round(this.clampX(target.x));
    const y = Math.round(this.clampY(target.y));
    if (x === this.drag.x && y === this.drag.y) {
      return;
    }
    this.drag.x = x;
    this.drag.y = y;
    view.container.position.set(x, y);
    this.requestRender();
    const now = performance.now();
    if (now - this.drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      this.drag.lastSent = now;
      this.callbacks.moveToken(this.drag.id, x, y, view.token.rotation ?? 0, false);
    }
  }

  // ---- objects ----

  private syncObjects(state: RenderState): void {
    const seen = new Set<string>();
    const stack: Container[] = [];
    for (const object of state.objects) {
      seen.add(object.id);
      let view = this.objectViews.get(object.id);
      const signature = `${object.imageId}|${object.width}|${object.height}|${object.round}|${object.color}`;
      if (!view || view.signature !== signature) {
        view?.container.destroy({ children: true });
        view = this.createObjectView(object, signature, state);
        this.objectViews.set(object.id, view);
        this.objectLayer.addChild(view.container);
      }
      stack.push(view.container);
      view.object = object;
      view.container.alpha = objectAlpha(
        object,
        state.isGm,
        !this.fogMask || this.fogMask.isExploredAt(object.x, object.y),
      );
      if (this.objectDrag?.id !== object.id && this.turn?.id !== object.id) {
        view.container.position.set(object.x, object.y);
        view.container.angle = object.rotation;
      }
      this.applyObjectInteractivity(view);
    }
    for (const [id, view] of this.objectViews) {
      if (!seen.has(id)) {
        view.container.destroy({ children: true });
        this.objectViews.delete(id);
        if (this.objectDrag?.id === id || this.turn?.id === id) {
          this.objectDrag = null;
          this.turn = null;
          this.mode = 'none';
        }
        if (this.selectedId === id) {
          this.callbacks.selectObject(null);
        }
      }
    }
    // The state lists objects bottom first, so the child order follows it.
    stack.forEach((container, i) => {
      if (this.objectLayer.getChildAt(i) !== container) {
        this.objectLayer.setChildIndex(container, i);
      }
    });
    this.updateRotateHandle();
  }

  /**
   * The image stretched over width by height squares, centred on the object's position; in the object's color,
   * see-through until the image loads, or solid for good when the object has no image. A round object's image fills a disc as wide as the object, cut from the
   * middle like a token's.
   */
  private createObjectView(object: MapObject, signature: string, state: RenderState): ObjectView {
    const width = object.width * GRID_SIZE;
    const height = object.height * GRID_SIZE;
    const radius = width / 2;
    const container = new Container();
    container.hitArea = object.round
      ? new Circle(0, 0, radius)
      : new Rectangle(-width / 2, -height / 2, width, height);
    container.interactiveChildren = false;

    const placeholder = (
      object.round
        ? new Graphics().circle(0, 0, radius)
        : new Graphics().rect(-width / 2, -height / 2, width, height)
    )
      .fill({ color: object.color, alpha: object.imageId ? 0.6 : 1 })
      .stroke({ width: 2, color: 0x404040 });
    container.addChild(placeholder);
    if (object.imageId) {
      this.addObjectImage(container, placeholder, object, state.objectImageUrl(object.imageId));
    }

    const selection = (
      object.round
        ? new Graphics().circle(0, 0, radius + 3)
        : new Graphics().rect(-width / 2 - 3, -height / 2 - 3, width + 6, height + 6)
    ).stroke({ width: 3, color: SELECTION_COLOR });
    selection.visible = object.id === this.selectedId;
    container.addChild(selection);

    container.on('pointerdown', (e: FederatedPointerEvent) =>
      this.onObjectPointerDown(object.id, container, e),
    );
    return { container, object, signature, selection };
  }

  /** Puts the object's image over its colored placeholder once loaded. */
  private addObjectImage(
    container: Container,
    placeholder: Graphics,
    object: MapObject,
    url: string,
  ): void {
    const width = object.width * GRID_SIZE;
    const height = object.height * GRID_SIZE;
    const radius = width / 2;
    this.loadTexture(url)
      .then((texture) => {
        if (container.destroyed) {
          return;
        }
        const sprite = new Sprite(texture);
        sprite.anchor.set(0.5);
        if (object.round) {
          sprite.scale.set(width / Math.min(texture.width, texture.height));
          const mask = new Graphics().circle(0, 0, radius).fill(0xffffff);
          sprite.mask = mask;
          container.addChildAt(mask, 1);
          container.addChildAt(sprite, 2);
        } else {
          sprite.width = width;
          sprite.height = height;
          container.addChildAt(sprite, 1);
        }
        placeholder.visible = false;
        this.requestRender();
      })
      .catch((error) => console.error('Could not load object image', error));
  }

  /** The game master moves and turns every object; players only those the GM lets them move. */
  private canMoveObject(object: MapObject): boolean {
    return this.isGm || object.playersCanMove;
  }

  private applyObjectInteractivity(view: ObjectView): void {
    const interactive = this.tool === 'select' && this.canMoveObject(view.object);
    view.container.eventMode = interactive ? 'static' : 'none';
    view.container.cursor = !interactive ? 'default' : this.rotateHeld ? 'crosshair' : 'grab';
  }

  private onObjectPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button === 2 && this.isGm) {
      this.objectMenuPress = { id, start: e.global.clone() };
    }
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    e.stopPropagation();
    const target = this.rotateHeld ? this.turnable(id) : null;
    if (target) {
      this.callbacks.selectObject(id);
      this.startTurn(target, e);
      return;
    }
    // Doors are drawn above objects, so a door over an object still opens with a click.
    if (this.pingAtOnce(e) || this.clickDoor(e)) {
      return;
    }
    this.startHold(e);
    const pointer = this.world.toLocal(e.global);
    this.mode = 'objectDrag';
    this.dragPointer = null;
    this.objectDrag = {
      id,
      offset: new Point(container.x - pointer.x, container.y - pointer.y),
      lastSent: 0,
      startX: container.x,
      startY: container.y,
      x: container.x,
      y: container.y,
    };
    this.callbacks.selectObject(id);
    this.app.canvas.style.cursor = 'grabbing';
  }

  /** Moves the dragged object under the pointer; with {@code snap}, lined up with the grid. */
  private dragObjectTo(screen: Point, snap: boolean): void {
    const drag = this.objectDrag;
    const view = drag ? this.objectViews.get(drag.id) : undefined;
    if (!drag || !view) {
      return;
    }
    const pointer = this.world.toLocal(screen);
    let target = { x: pointer.x + drag.offset.x, y: pointer.y + drag.offset.y };
    if (snap) {
      const { width, height, rotation, round } = view.object;
      target = round
        ? snapToHalfSquares(target.x, target.y, GRID_SIZE)
        : snapObjectCentre(target.x, target.y, width, height, rotation, GRID_SIZE);
    }
    const x = Math.round(this.clampX(target.x));
    const y = Math.round(this.clampY(target.y));
    if (x === drag.x && y === drag.y) {
      return;
    }
    drag.x = x;
    drag.y = y;
    view.container.position.set(x, y);
    this.updateRotateHandle();
    this.requestRender();
    const now = performance.now();
    if (now - drag.lastSent >= DRAG_SEND_INTERVAL_MS) {
      drag.lastSent = now;
      this.callbacks.moveObject(drag.id, x, y, view.object.rotation, false);
    }
  }

  // ---- turning tokens and objects ----

  /** The token or object with this id as something to turn, or null when there is none. */
  private turnable(id: string | null): Turnable | null {
    const token = id ? this.tokenViews.get(id) : undefined;
    if (token) {
      return {
        kind: 'token',
        id: token.token.id,
        container: token.container,
        turned: token.face,
        rotation: token.token.rotation ?? 0,
        top: -(TOKEN_RADIUS + 9),
        movable: this.canDrag(token.token),
      };
    }
    const object = id ? this.objectViews.get(id) : undefined;
    if (object) {
      return {
        kind: 'object',
        id: object.object.id,
        container: object.container,
        turned: object.container,
        rotation: object.object.rotation,
        top: -(object.object.height * GRID_SIZE) / 2 - 3,
        movable: this.canMoveObject(object.object),
      };
    }
    return null;
  }

  /** Tells the server where the token or object is turned to, keeping it where it is. */
  private sendTurn(target: Turnable, rotation: number, done: boolean): void {
    const { x, y } = target.container;
    if (target.kind === 'token') {
      this.callbacks.moveToken(target.id, x, y, rotation, done);
    } else {
      this.callbacks.moveObject(target.id, x, y, rotation, done);
    }
  }

  private readonly onRotateHandlePointerDown = (e: FederatedPointerEvent): void => {
    const target = this.turnable(this.selectedId);
    if (e.button !== 0 || !target) {
      return;
    }
    e.stopPropagation();
    this.startTurn(target, e);
  };

  /** While the turn key is held, the whole token or object is a rotate handle. */
  setRotateHeld(held: boolean): void {
    this.rotateHeld = held;
    this.tokenViews.forEach((view) => this.applyInteractivity(view));
    this.objectViews.forEach((view) => this.applyObjectInteractivity(view));
    this.updateRotateHandle();
    this.requestRender();
  }

  private startTurn(target: Turnable, e: FederatedPointerEvent): void {
    this.cancelHold();
    this.mode = 'turn';
    this.dragPointer = null;
    const { rotation } = target;
    const grab = this.pointerAngle(target.container, e.global);
    this.turn = { id: target.id, start: rotation, grab, rotation, lastSent: 0 };
    this.app.canvas.style.cursor = 'grabbing';
  }

  /** The pointer's direction from the centre of {@code container}, in degrees clockwise from straight up. */
  private pointerAngle(container: Container, screen: Point): number {
    const pointer = this.world.toLocal(screen);
    const { x, y } = container;
    return (Math.atan2(pointer.y - y, pointer.x - x) * 180) / Math.PI + 90;
  }

  /**
   * Turns the token or object by as much as the pointer has gone round its centre since the press, in steps of
   * {@link ROTATE_SNAP_DEGREES} while Alt is held.
   */
  private turnTo(screen: Point, snap: boolean): void {
    const rotate = this.turn;
    const target = rotate ? this.turnable(rotate.id) : null;
    if (!rotate || !target) {
      return;
    }
    let angle = rotate.start + this.pointerAngle(target.container, screen) - rotate.grab;
    if (snap) {
      angle = Math.round(angle / ROTATE_SNAP_DEGREES) * ROTATE_SNAP_DEGREES;
    }
    angle = normalizeDegrees(Math.round(angle * 100) / 100);
    if (angle === rotate.rotation) {
      return;
    }
    rotate.rotation = angle;
    target.turned.angle = angle;
    const token = target.kind === 'token' ? this.tokenViews.get(target.id) : undefined;
    if (token) {
      // Shown all through the turn, so it does not blink when passing straight up.
      token.pointer.visible = true;
    }
    this.updateRotateHandle();
    this.requestRender();
    const now = performance.now();
    if (now - rotate.lastSent >= DRAG_SEND_INTERVAL_MS) {
      rotate.lastSent = now;
      this.sendTurn(target, angle, false);
    }
  }

  /**
   * Shows the rotate handle above the selected token's or object's top edge (turned with it) while the turn key is
   * held (or a turn is under way), the viewer may turn it and the move tool is chosen. Its size stays the same on
   * screen at any zoom.
   */
  private updateRotateHandle(): void {
    const handle = this.rotateHandle;
    const target = this.turnable(this.selectedId);
    const turning = !!target && this.turn?.id === target.id;
    const shown =
      !!target && this.tool === 'select' && target.movable && (this.rotateHeld || turning);
    handle.visible = shown;
    handle.eventMode = shown ? 'static' : 'none';
    this.requestRender();
    if (!target || !shown) {
      return;
    }
    const unit = 1 / this.world.scale.x;
    const top = target.top;
    const knobY = top - ROTATE_HANDLE_DISTANCE_PX * unit;
    const radius = ROTATE_HANDLE_RADIUS_PX * unit;
    handle.position.copyFrom(target.container.position);
    handle.angle = target.turned.angle;
    handle
      .clear()
      .moveTo(0, top)
      .lineTo(0, knobY + radius)
      .stroke({ width: 2 * unit, color: SELECTION_COLOR })
      .circle(0, knobY, radius)
      .fill({ color: SELECTION_COLOR })
      .stroke({ width: 1.5 * unit, color: 0x000000, alpha: 0.6 });
    handle.hitArea = new Circle(0, knobY, radius + 4 * unit);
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
        view.container.destroy({ children: true });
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
    return { container, note };
  }

  /** Draws a booklet icon, with a dark outline so it stands out on any map. */
  private drawBooklet(container: Container): void {
    const w = NOTE_WIDTH;
    const h = NOTE_HEIGHT;
    const outline = new Graphics()
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .stroke({ width: 4, color: 0x000000, alpha: 0.35 });
    container.addChild(outline);
    const book = new Graphics();
    book
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .fill({ color: 0xf4e9c1 })
      .stroke({ width: 2, color: 0x6b4f1d });
    book
      .moveTo(-w / 2 + 6, -h / 2 + 1)
      .lineTo(-w / 2 + 6, h / 2 - 1)
      .stroke({ width: 2, color: 0x6b4f1d, alpha: 0.7 });
    for (let i = 0; i < 3; i++) {
      const y = -h / 2 + 12 + i * 7;
      book
        .moveTo(-w / 2 + 11, y)
        .lineTo(w / 2 - 5, y)
        .stroke({ width: 1.5, color: 0x6b4f1d, alpha: 0.6 });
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
    if (this.pingAtOnce(e)) {
      return;
    }
    this.startHold(e);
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
      this.requestRender();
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
    this.requestRender();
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

  /**
   * Draws the board on the next animation frame. Everything that changes what is drawn asks for it: the board is
   * only drawn when asked (or while pings animate), and asking several times before the frame draws it once.
   */
  private requestRender(): void {
    this.renderScheduler.request();
  }

  /** Keeps a board x coordinate on the board. */
  private clampX(x: number): number {
    return Math.max(this.worldSize.x, Math.min(this.worldSize.x + this.worldSize.width, x));
  }

  private clampY(y: number): number {
    return Math.max(this.worldSize.y, Math.min(this.worldSize.y + this.worldSize.height, y));
  }

  private setBackgroundColor(color: string): void {
    if (color !== this.backgroundColor) {
      this.backgroundColor = color;
      this.app.renderer.background.color = parseColor(color).color;
      this.drawWorldBackground();
    }
  }

  private drawWorldBackground(): void {
    const { x, y, width, height } = this.worldSize;
    this.backdrop.clear().rect(x, y, width, height).fill(parseColor(this.backgroundColor).color);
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
      const { x: left, y: top, width, height } = this.worldSize;
      for (let x = left; x <= left + width; x += GRID_SIZE) {
        this.grid.moveTo(x, top).lineTo(x, top + height);
      }
      for (let y = top; y <= top + height; y += GRID_SIZE) {
        this.grid.moveTo(left, y).lineTo(left + width, y);
      }
    };
    this.grid.clear();
    lines();
    const { color } = parseColor(this.gridColor);
    const luminance =
      (0.299 * ((color >> 16) & 0xff) + 0.587 * ((color >> 8) & 0xff) + 0.114 * (color & 0xff)) /
      255;
    this.grid.stroke({
      width: 3 / scale,
      color: luminance > 0.5 ? 0x000000 : 0xffffff,
      alpha: 0.35,
    });
    lines();
    this.grid.stroke({ width: 1 / scale, color, alpha: 0.7 });
  }

  /** Fetches with the session cookie and decodes manually: image URLs have no file extension for Pixi to sniff. */
  /**
   * The map picture now on the board (null: none). The one it replaces is let go: a map picture may be 4096 pixels
   * across, some 64 MB of graphics memory, and a GM going through many maps would otherwise keep every one of them.
   * Coming back to a map loads its picture again (from the browser's cache, mostly).
   */
  private showingMapPicture(url: string | null): void {
    const previous = this.shownMapUrl;
    this.shownMapUrl = url;
    if (previous && previous !== url) {
      this.forgetTexture(previous);
    }
  }

  /** Frees a texture loaded from a URL and its decoded picture; the next use loads it again. */
  private forgetTexture(url: string): void {
    this.textures.forget(url);
  }

  /**
   * The picture at the URL as a texture. Kept out of Pixi's own global cache (the `true`), which would hold it after the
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
}
