import type { Application, Texture } from 'pixi.js';
import type { GridShape, TokenSnap, WallCap, WallThickness } from '../../core/models';
import type { EraseColors, MoveDistances } from '../../core/settings.service';
import type { TextureCache } from '../texture-cache';
import type { BoardCallbacks, RenderState } from './board-api';
import type { Tool } from './tools';
import type { Viewport } from './viewport';

/** Pixels per board square. */
export const GRID_SIZE = 70;
/** The radius of a token of one square, in board pixels. */
export const TOKEN_RADIUS = 28;

/** The radius of the disc of a token {@code size} squares across, in board pixels: 0.4 of its width. */
export function tokenRadius(size = 1): number {
  return TOKEN_RADIUS * size;
}
/** How far inside the edge of a token's disc its picture ends, in board pixels: the rim's inner half lies there. */
const TOKEN_PICTURE_INSET = 2;
/** The radius of the picture on a token whose disc has this radius: the whole picture shows, inside the rim. */
export function tokenPictureRadius(radius: number): number {
  return radius - TOKEN_PICTURE_INSET;
}
/** How wide the rim of a token is: as thick on every token of a square or more, thinner on a ½ token. */
export function tokenRimWidth(radius: number): number {
  return Math.min(2 * TOKEN_PICTURE_INSET, radius / 7);
}
/** The color of the rim of a PC and of an NPC. */
export const TOKEN_RIM_COLORS = { PC: 0xffffff, NPC: 0x1a1a1a } as const;
/** A note's booklet, in board pixels. */
export const NOTE_WIDTH = 30;
export const NOTE_HEIGHT = 38;
/** How often a drag or turn under way is sent to the others; the release always sends where it ended. */
export const DRAG_SEND_INTERVAL_MS = 40;
/** The outline of the selected token or object, and its rotate handle. */
export const SELECTION_COLOR = 0xffd60a;

/**
 * Who looks at the board and what they hold: the tool, their role and rights, the pen, what is selected and which
 * keys are held. The board (PixiBoard) keeps it up to date; its pieces read it to decide what to draw and what a press
 * may do.
 */
export interface Viewer {
  tool: Tool;
  penColor: string;
  penWidth: number;
  wallColor: string;
  /** The user's colors marking what the erasers would take. */
  eraseColors: EraseColors;
  isGm: boolean;
  canDraw: boolean;
  canMoveAnyToken: boolean;
  playersMoveAnyPc: boolean;
  /** The GM has paused the players' moves (never for the GM, who moves every token). */
  playersFrozen: boolean;
  myParticipantId: string;
  /** GM option: how thick (board pixels) doors are drawn as rectangles. */
  doorThickness: number;
  /** The thickness new walls are drawn with, and how wide medium and thick walls are (world pixels). */
  wallThickness: WallThickness;
  /** How new walls' free ends are drawn. */
  wallCap: WallCap;
  mediumWallThickness: number;
  thickWallThickness: number;
  /** GM option: where tokens may be put down. */
  tokenSnap: TokenSnap;
  /** GM option: walls stop the tokens the viewer drags across them (never the GM's). */
  wallsStop: boolean;
  /** GM option: where walls stop the viewer's tokens, a token dragged past one goes round the walls the viewer knows. */
  wallsRoute: boolean;
  /** The GM's own choice: walls stop the tokens they drag, which go round those they can; Shift held turns it round. */
  wallsStopMyDrags: boolean;
  /** GM option: whether the map's grid is squares or hexes. */
  gridShape: GridShape;
  /** The selected token or object (ids never clash); of several objects, the primary one. */
  selectedId: string | null;
  /** Every selected object (the GM may select several); empty while a token is selected. */
  selectedObjectIds: ReadonlySet<string>;
  /** The turn key is held: the selected token or object shows its rotate handle, and pressing one turns it. */
  rotateHeld: boolean;
  /** The user's choice: a press held still pings. */
  pingOnHold: boolean;
  /** The user's choice: how strongly a PC/NPC name partly covered by another shows, behind it (0 to 1). */
  fadedNameOpacity: number;
  /** The user's choice: which dragged PCs/NPCs show how far they went (none, the user's own, or all). */
  moveDistances: MoveDistances;
  /** Shift is held: whole erasers erase parts and the other way round, a held press pulls views along,
   * and walls count for the GM's drag when they do not without it, and the other way round. */
  shiftHeld: boolean;
}

/**
 * What the pieces of the board share: the application and the view, the viewer, the callbacks, the pictures, the
 * state last drawn, and the way to have the board drawn again.
 */
export interface BoardContext {
  readonly app: Application;
  readonly view: Viewport;
  readonly viewer: Viewer;
  readonly callbacks: BoardCallbacks;
  /** The board's textures; let go when the board is destroyed. */
  readonly textures: TextureCache;

  /** The picture at the URL as a texture, kept in {@link textures}. */
  loadTexture(url: string): Promise<Texture>;

  /**
   * The picture at the URL as a floor's texture, which repeats and stays smooth zoomed out, kept in {@link textures} under
   * a key of its own (see textureKey in floor-layer).
   */
  loadFloorTexture(url: string): Promise<Texture>;

  /** The state last drawn; null before the first one, and after the board was cleared. */
  state(): RenderState | null;

  /**
   * The map shown, which drags and turns are made on: their moves go to it, also the last one of a drag that showing
   * another map ends (by then the page may show the new map already). Null while no map is shown.
   */
  mapId(): string | null;

  /**
   * Draws the board on the next animation frame. Everything that changes what is drawn asks for it: the board is
   * only drawn when asked (or while pings animate), and asking several times before the frame draws it once.
   */
  requestRender(): void;
}
