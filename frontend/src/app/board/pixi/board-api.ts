import {
  CampaignState,
  Diagonals,
  Floor,
  Fog,
  Glow,
  GridShape,
  MapObject,
  Note,
  OthersDrag,
  PlacedTemplate,
  PlacementArea,
  SquareScale,
  Stroke,
  Token,
  TokenSnap,
  TravelHexes,
  TravelMap,
  Wall,
  WallKind,
} from '../../core/models';
import type { Brush } from '../../travel/brush';
import { Segment, Span } from '../geometry';
import type { MoveChoices } from '../../core/commands/token-commands';
import type { PlacementKind } from '../placement-areas';
import type { EraserTool } from './tools';

/**
 * How large a copy of a token's picture is asked for (its shorter side, in pixels). A token is drawn 56 pixels across,
 * so this is about four times that: sharp when zoomed in and on high density screens, and one of the sizes the server
 * hands out. The whole picture may be thousands of pixels across, all of it decoded and kept in graphics memory.
 */
export const TOKEN_IMAGE_SIZE = 256;

/** What goes of a wall erased in part. */
export interface WallPart {
  id: string;
  spans: Span[];
}

/** Where an object is put and how it is turned (degrees, clockwise), in a drag of several. */
export interface ObjectPlacement {
  id: string;
  x: number;
  y: number;
  rotation: number;
}

/**
 * What the board tells the page. The moves (of tokens, objects and notes) say which map they were made on, as
 * {@link BoardContext.mapId} has it: the map shown, or null while none is.
 */
export interface BoardCallbacks {
  /**
   * A token dragged or turned; rotation in degrees, clockwise. {@code waypoints} are the spots a drag goes by on its
   * way there, in order (missing or empty: straight there). {@code how} is what else a drop says.
   */
  moveToken(
    id: string,
    x: number,
    y: number,
    rotation: number,
    done: boolean,
    mapId: string | null,
    waypoints?: readonly { x: number; y: number }[],
    how?: MoveChoices,
  ): void;

  addStroke(points: number[]): void;

  /** GM: hexes of a travel map painted with the brush, as one stroke. */
  paintLand(mapId: string, hexes: TravelHexes): void;

  /** GM: hexes of a travel map marked as explored, or as not, in one stroke. */
  exploreHexes(mapId: string, hexes: number[], explored: boolean): void;

  /** GM: a site is to be put in a hex of the travel map shown, at a place in it (see travel/site-places). */
  placeSite(hex: number, place: number): void;

  /** GM: a site was dragged to a hex of the travel map shown, at a place in it. */
  moveSite(id: string, hex: number, place: number): void;

  /** GM: a site of the travel map shown is to be deleted. */
  removeSite(id: string): void;

  /** A hex of the travel map shown was clicked with the select tool, by its number; null: beside the map. */
  pickHex(hex: number | null): void;

  /** A hex of the travel map shown was double-clicked. */
  openHex(hex: number): void;

  /** GM: what a hex of a travel map has was taken up, to paint with. */
  pickUpLand(brush: Brush): void;

  eraseStroke(id: string): void;

  /** Erase the parts of drawings within {@code radius} of the path (x and y of each point in turn). */
  eraseAlong(path: number[], radius: number): void;

  selectToken(id: string | null): void;

  /**
   * GM, with the wall select tool: a wall, door or window was clicked (null: nothing near), with {@code add} (Ctrl/Cmd
   * held) to add it to those selected, or take it away.
   */
  selectWall(id: string | null, add: boolean): void;

  /**
   * With the line select tool: a drawing was clicked (null: none near), with {@code add} (Ctrl/Cmd held) to add it
   * to those selected, or take it away.
   */
  selectStroke(id: string | null, add: boolean): void;

  /** With the line select tool: a box selected these drawings; with {@code add} (Ctrl/Cmd held), along with those. */
  selectStrokes(ids: string[], add: boolean): void;

  /** With the line select tool: the drawings selected were dragged {@code dx} and {@code dy} (board pixels). */
  moveStrokes(ids: string[], dx: number, dy: number): void;

  /** GM, with the wall select tool: the walls selected were dragged {@code dx} and {@code dy} (board pixels). */
  moveWalls(ids: string[], dx: number, dy: number): void;

  /** GM, with the wall select tool: a box selected these walls; with {@code add} (Ctrl/Cmd held), along with those. */
  selectWalls(ids: string[], add: boolean): void;

  /** A token was let go of, dragged or just clicked, its place sent with {@link moveToken}. */
  releaseToken(id: string): void;

  /** The pointer came onto stairs that work, with Move in hand, or left them (null). */
  hoverStairs(objectId: string | null): void;

  /** GM, with the + Stairs tool: clicked the foot or the top of new stairs, in board pixels. */
  placeStairs(x: number, y: number): void;

  /** The board was drawn: how the view shows it, for what the page lays over a spot of it. */
  viewShown(view: ShownView): void;

  /** An object was pressed (selected), or the selected one disappeared (null). */
  selectObject(id: string | null): void;

  /** GM: Ctrl/Cmd+click on an object adds it to the selection, or takes it away; also when a selected one is gone. */
  toggleObject(id: string): void;

  /** GM: a box (Shift+drag, or Ctrl/Cmd+drag to add) selected these objects; with {@code add}, along with those. */
  selectObjects(ids: string[], add: boolean): void;

  /** An object dragged or turned; rotation in degrees, clockwise. */
  moveObject(
    id: string,
    x: number,
    y: number,
    rotation: number,
    done: boolean,
    mapId: string | null,
  ): void;

  /** Selected objects dragged together, each where it is now; {@code done} when let go. */
  moveObjects(moves: ObjectPlacement[], done: boolean, mapId: string | null): void;

  addWall(kind: WallKind, x1: number, y1: number, x2: number, y2: number): void;

  /** Several segments at once, such as a circle wall. */
  addWalls(kind: WallKind, segments: Segment[]): void;

  toggleDoor(id: string): void;

  revealSecretDoor(id: string): void;

  /** A found secret door hidden again (the GM's Ctrl/Cmd+click on it). */
  hideSecretDoor(id: string): void;

  removeWall(id: string): void;

  /** A click of the wall part eraser: erase the stretch of a plain wall around (x, y), between the walls crossing it. */
  eraseWallPiece(id: string, x: number, y: number): void;

  /** A drag of the wall part eraser: erase these stretches of plain walls. */
  eraseWallParts(parts: WallPart[]): void;

  /** The eraser in effect changed: the one in hand, the other one while Shift is held, or none. */
  eraserChanged(eraser: EraserTool | null): void;

  /** GM: a new floor was drawn, with these corners (x and y of each in turn). */
  addFloor(points: number[]): void;

  /** GM: a floor was pressed with the edit tool (selected), or the board beside them (null). */
  selectFloor(id: string | null): void;

  /** GM: the corners of a floor were changed or the whole floor moved. */
  changeFloor(id: string, points: number[]): void;

  /** GM: what was drawn makes no floor, and why. */
  floorRefused(why: string): void;

  /** GM dropped the note tool on an empty spot: create a note there. */
  placeNote(x: number, y: number): void;

  /** GM, lining up the grid: clicked the middle of a square or hex of the picture, in board pixels. */
  pickPoint(x: number, y: number): void;

  /** GM drags a note's booklet. */
  moveNote(id: string, x: number, y: number, done: boolean, mapId: string | null): void;

  /** A booklet was clicked: open its window (reader for players, editor for the GM). */
  openNote(id: string): void;

  /** A Shift+click on a PC or NPC: open its states menu at {@code x}, {@code y} (the token's center, canvas pixels). */
  openStates(tokenId: string, x: number, y: number): void;

  /** A Ctrl+click (Cmd+click on a Mac) on a PC or NPC: show its hit points at its center (canvas pixels). */
  openHitPoints(tokenId: string, x: number, y: number): void;

  /** A player pressed a PC they would move but for the GM's pause of the players' moves: they are told why not. */
  movesPaused(): void;

  /** The GM right-clicked an object without dragging: open its menu at {@code x}, {@code y} (canvas pixels). */
  openObjectMenu(objectId: string, x: number, y: number): void;

  /** The GM right-clicked a PC or NPC without dragging: open its menu at {@code x}, {@code y} (canvas pixels). */
  openTokenMenu(tokenId: string, x: number, y: number): void;

  /**
   * The pointer entered a PC or NPC (its id, center and on-screen radius, canvas pixels) or left it (null), to list
   * its states; {@code badge} is the badge under it (its key, as in {@code tokenBadges}, center and radius), to tell what
   * that means.
   */
  hoverToken(
    id: string | null,
    x: number,
    y: number,
    radius: number,
    badge?: { key: string; x: number; y: number; radius: number } | null,
  ): void;

  /** The pointer entered a booklet (id + page coordinates) or left it (null), for a title tooltip. */
  hoverNote(id: string | null, clientX: number, clientY: number): void;

  /** The background picture finished loading (its natural size in pixels) or was removed (null). */
  pictureChanged(size: { width: number; height: number } | null): void;

  /** Press and hold, or Alt+click, with the select tool: point at a spot for everybody. Shift asks to pull views along. */
  ping(x: number, y: number, pull: boolean): void;

  /** The GM moved or resized a placement area while editing them: where it is now, in board pixels. */
  placementAreaChanged(kind: PlacementKind, area: PlacementArea): void;

  /**
   * The viewer measures with the ruler on a map, from one point to another (board pixels), or takes their measure
   * away (null); {@code ended} once let go of, {@code shown} when a GM shows theirs to the players.
   */
  measure(mapId: string, line: MeasureLine | null, ended: boolean, shown: boolean): void;

  /**
   * The viewer places an area template on a map, or takes theirs away (null); {@code ended} once let go of,
   * {@code shown} when a GM shows theirs to the players.
   */
  template(mapId: string, placed: PlacedTemplate | null, ended: boolean, shown: boolean): void;

  /** GM: takes away another's area template on a map; {@code shown} when the players saw it. */
  clearTemplate(mapId: string, participantId: string, shown: boolean): void;
}

/** How the board is shown: the zoom, where its origin is on the canvas, and how large that is, in canvas pixels. */
export interface ShownView {
  scale: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A measure with the ruler, from one point to another, in board pixels. */
export interface MeasureLine {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  /** How high its ends are above the ground, in squares (missing: the ground). */
  fromElevation?: number;
  toElevation?: number;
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
  /** Whether the rock outside the walls is drawn with Dyson hatching (see {@code HatchingLayer}). */
  hatching: boolean;
  /** The color the hatching is drawn in, #rrggbb; null for the colors of the walls it lies along. */
  hatchingColor: string | null;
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
  /** GM gets every floor; players those they have explored some of. Bottom first. */
  floors: readonly Floor[];
  /** The land of a travel map, which has none of the rest; null on another map. */
  travel: TravelMap | null;
  /** The picture the GM paints the travel map over; null for none. */
  travelPictureUrl: string | null;
  /** The id of the party ringed on it, as there are several; null for none. */
  selectedPartyId: string | null;
  /** Null when fog of war is off. */
  fog: Fog | null;
  /** Whether the map is dark: then its {@link glows} are what lights it. */
  dark: boolean;
  /** What a dark map looks like where nothing lights it, #rrggbb. */
  ambientLight: string;
  /** The picture has its light painted in: none is drawn over it. */
  bakedLighting: boolean;
  /** Where the lights of a dark map shine. */
  glows: readonly Glow[];
  /** Image URL of the map, or null for an empty board. */
  mapUrl: string | null;

  /**
   * Resolves a token's image id to the URL of a copy of the picture about as large as a token needs (see
   * {@link TOKEN_IMAGE_SIZE}).
   */
  tokenImageUrl(imageId: string): string;
  /** Resolves an object's image id to the URL of the whole picture: an object may cover many squares. */
  objectImageUrl(imageId: string): string;
  /** Resolves a floor's image id to the URL of the whole picture. */
  floorImageUrl(imageId: string): string;

  myParticipantId: string;
  isGm: boolean;
  /** GM option: players may draw. */
  playersDraw: boolean;
  /** GM option: players may move all PC tokens, not just their own. */
  playersMoveAnyPc: boolean;
  /** The GM has paused the players' moves: they move no token or object, whatever the options above say. */
  playersFrozen: boolean;
  /** GM option: how thick (board pixels) doors are drawn as rectangles. */
  doorThickness: number;
  /** How thick medium and thick walls are drawn, in world pixels, as the campaign sets them. */
  mediumWallThickness: number;
  thickWallThickness: number;
  /** GM option: where tokens may be put down. */
  tokenSnap: TokenSnap;
  /** GM option: walls stop the tokens the players drag across them. */
  wallsStopTokens: boolean;
  /** GM option: where walls stop the players' tokens, those dragged past one go round the walls they know of. */
  wallsRouteTokens: boolean;
  /** What a PC sees on its way is explored too: the fog follows the PCs by itself, and the GM has ways explored. */
  exploresWays: boolean;
  /** Where new PCs are put on the map: a GM's drag from there places a PC, so its way is not explored. */
  pcArea: PlacementArea | null;
  /** GM option: whether the map's grid is squares or hexes. */
  gridShape: GridShape;
  /** How long a square of the map is (its own, or else the campaign's), for the ruler and the distance a token moved. */
  square: SquareScale;
  /** How the campaign counts diagonal steps. */
  diagonals: Diagonals;
  /** How wide the campaign's cone templates are, in degrees. */
  coneDegrees: number;
  /**
   * The entry whose turn it is in the map's fight, as the viewer knows it (null: no fight, between rounds, or a turn
   * the viewer may not know of). When it changes, the area templates go.
   */
  turn: string | null;
  /** The viewer's color, that of their pings, for their measures. */
  measureColor: string;
  /** Whether the viewer's measures are a game master's (by the real role): the players see them once shown. */
  measuresPrivate: boolean;
  /**
   * The tokens others are dragging, by id: where each drag started and the waypoints it goes by, for the way it took
   * and the distance it went to show.
   */
  othersDrags: ReadonlyMap<string, OthersDrag>;
  /** Whether the map tracks turns, so tokens that have acted are dimmed and ticked. */
  turnsEnabled: boolean;
  /** Whether the map shows the PCs' and NPCs' states, as badges on the tokens. */
  statesEnabled: boolean;
  /** The campaign's states, for the icons of the badges. */
  campaignStates: readonly CampaignState[];
  /** Whether the badges show how many turns the states have left. */
  showStateTurns: boolean;
  /** Whether the campaign tracks hit points with Total HP, so a token that has lost some shows a blood drop badge. */
  totalHpShown?: boolean;
  /**
   * The in-game time now while the GM keeps it (missing or null: not kept): on a dark map, a token whose light is in
   * its last ten minutes shows an amber flame.
   */
  timeNow?: number | null;
  /** The tokens whose turn it is in the map's fight, ringed for everybody (missing: none). */
  turnTokenIds?: readonly string[];
  /** The tokens whose turn comes next, with a fainter ring (missing: none). */
  nextTokenIds?: readonly string[];
}
