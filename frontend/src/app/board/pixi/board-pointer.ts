import { Application, Container, FederatedPointerEvent, Point } from 'pixi.js';
import type { Wall } from '../../core/models';
import { isFoundSecretDoor } from '../../core/walls';
import { AreaGrip } from '../area-drag';
import { PlacementKind } from '../placement-areas';
import { BoardCallbacks } from './board-api';
import { BoardContext, Viewer } from './board-context';
import { addsToSelection } from '../selection-keys';
import { BoxSelect } from './box-select';
import { Eraser } from './eraser';
import { FloorEditor } from './floor-editor';
import { FloorTool } from './floor-tool';
import { doorAt, strokeAt, wallAt } from './hit-tests';
import { NoteLayer } from './note-layer';
import { ObjectLayer } from './object-layer';
import { HeldPress, PING_HOLD_SLOP_PX, PingHold, Press } from './ping-hold';
import { HexTool, isHexTool } from './hex-tool';
import { SiteTool } from './site-tool';
import type { TravelLayer } from './travel-layer';
import { LandTool } from './land-tool';
import { MeasureLayer } from './measure-layer';
import { Ruler } from './ruler';
import type { PlatePart } from './plate';
import { TemplateLayer } from './template-layer';
import { TemplateTool } from './template-tool';
import { AreaLayer } from './area-layer';
import { rectangleSegments, Segment } from '../geometry';
import { circleOf, ellipseOf, WALL_SNAP } from './segment-points';
import { FreehandTool } from './freehand-tool';
import { SegmentTool } from './segment-tool';
import { StrokeDrag } from './stroke-drag';
import { WallDrag } from './wall-drag';
import { newWallPieces, wallDrawnWidth } from './wall-shapes';
import { StairsLayer } from './stairs-layer';
import { StrokeLayer } from './stroke-layer';
import { TokenLayer } from './token-layer';
import {
  isChainTool,
  isDoorTool,
  isEraser,
  isFloorTool,
  isLineTool,
  isWallTool,
  templateShapeOf,
  Tool,
  wallKindOfTool,
} from './tools';
import { Turnable, Turning } from './turning';
import { Viewport } from './viewport';

/** What the pointer is doing; 'pinch' lasts from a second finger touching until every finger has left the screen. */
export type Mode =
  | 'none'
  | 'pan'
  | 'draw'
  | 'freehand'
  | 'erase'
  | 'drag'
  | 'noteDrag'
  | 'notePress'
  | 'objectDrag'
  | 'turn'
  | 'areaDrag'
  | 'floorDrag'
  | 'box'
  | 'wallDrag'
  | 'strokeDrag'
  | 'measure'
  | 'template'
  | 'land'
  | 'hexes'
  | 'sites'
  | 'pinch';

/** Two clicks on a hex of a travel map within this long of each other are a double-click. */
const DOUBLE_CLICK_MS = 400;

/** The pieces of the board the pointer works: its layers and tools, and what draws the pictures over the tokens. */
export interface PointerParts {
  strokes: StrokeLayer;
  floorTool: FloorTool;
  floorEditor: FloorEditor;
  segments: SegmentTool;
  freehand: FreehandTool;
  eraser: Eraser;
  pingHold: PingHold;
  tokens: TokenLayer;
  objects: ObjectLayer;
  notes: NoteLayer;
  areas: AreaLayer;
  turning: Turning;
  boxSelect: BoxSelect;
  wallDrag: WallDrag;
  strokeDrag: StrokeDrag;
  /** The viewer's measuring with the ruler, and the measures shown. */
  ruler: Ruler;
  measures: MeasureLayer;
  /** The viewer's placing of area templates, and the templates shown. */
  templates: TemplateTool;
  templateLayer: TemplateLayer;
  /** The GM's paintbrush for a travel map. */
  land: LandTool;
  /** The GM's other tools for the hexes of a travel map. */
  hexes: HexTool;
  /** The GM's tool that drags the sites of a travel map while painting. */
  sites: SiteTool;
  /** The signs of a travel map's sites, which may stand at the corner of another hex. */
  travel: TravelLayer;
  /** The signs of stairs, which light up while a token is dragged and under the pointer. */
  stairs: StairsLayer;
  /** The pictures over the tokens follow their objects (see PixiBoard). */
  updateOverhead: () => void;
}

/**
 * The board's pointer, fingers and wheel: what a press does with the tool in hand (pan, draw, erase, place a wall or
 * note, drag or turn a token, object or note, draw the GM's box, measure), which it routes to the layer or tool through its
 * {@link Mode}, and the cursor that says so. A second finger pinches instead. Made by PixiBoard, which tells it when
 * the tool or the map changes.
 */
export class BoardPointer {
  /** The GM's right press on an object or a PC/NPC: a menu for it if released before it moves, else just a pan. */
  /** Where a press on a hex of a travel map began, on the screen, while it may still be a click. */
  private hexPress: { x: number; y: number } | null = null;
  /** The hex clicked last, and when, to tell a double-click. */
  private lastHexClick: { hex: number; at: number } | null = null;
  private menuPress: { kind: 'object' | 'token'; id: string; start: Point } | null = null;
  /** The GM's left press on a locked object: selects it if released before it moves, else just a pan. */
  private lockedPress: { id: string; start: Point } | null = null;
  /** A press on an object that is one of several selected: a drag moves them all, a click selects just it. */
  private groupPressId: string | null = null;
  private mode: Mode = 'none';
  /**
   * What of a measure's or template's plate the pointer is on: a press there is the plate's, as on a popover, so no
   * dot shows where a measure or template would start; the pointer is a hand on its buttons (the eye, the ×), an
   * arrow on the rest.
   */
  private onPlate: PlatePart | null = null;
  /** Where the pointer last was (screen coordinates) while dragging or turning, to re-apply when Alt changes. */
  private dragPointer: Point | null = null;
  private destroyed = false;
  private readonly view: Viewport;
  private readonly viewer: Viewer;
  private readonly callbacks: BoardCallbacks;
  private readonly app: Application;
  private readonly strokes: StrokeLayer;
  private readonly floorTool: FloorTool;
  private readonly floorEditor: FloorEditor;
  private readonly segments: SegmentTool;
  private readonly eraser: Eraser;
  private readonly pingHold: PingHold;
  private readonly tokens: TokenLayer;
  private readonly objects: ObjectLayer;
  private readonly notes: NoteLayer;
  private readonly areas: AreaLayer;
  private readonly turning: Turning;
  private readonly boxSelect: BoxSelect;

  constructor(
    private readonly board: BoardContext,
    private readonly host: HTMLElement,
    private readonly parts: PointerParts,
  ) {
    ({ view: this.view, viewer: this.viewer, callbacks: this.callbacks, app: this.app } = board);
    ({
      strokes: this.strokes,
      floorTool: this.floorTool,
      floorEditor: this.floorEditor,
      segments: this.segments,
      eraser: this.eraser,
      pingHold: this.pingHold,
      tokens: this.tokens,
      objects: this.objects,
      notes: this.notes,
      areas: this.areas,
      turning: this.turning,
      boxSelect: this.boxSelect,
    } = parts);
  }

  /** Listens to the stage, the rotate handle and the host's fingers and wheel. */
  listen(): void {
    const stage = this.app.stage;
    this.turning.handle.on('pointerdown', this.onRotateHandlePointerDown);
    stage.eventMode = 'static';
    stage.hitArea = this.app.screen;
    stage.on('pointerdowncapture', this.onAnyPress);
    stage.on('pointerdown', this.onPointerDown);
    stage.on('globalpointermove', this.onPointerMove);
    stage.on('pointerup', this.onPointerUp);
    stage.on('pointerupoutside', this.onPointerUp);
    this.host.addEventListener('wheel', this.onWheel, { passive: false });
    // Fingers are followed before Pixi sees them, so a second one pinches instead of starting a drag of its own.
    this.host.addEventListener('pointerdown', this.onTouchDown, { capture: true });
    this.host.addEventListener('pointermove', this.onTouchMove, { capture: true });
    this.host.addEventListener('pointerup', this.onTouchUp, { capture: true });
    this.host.addEventListener('pointercancel', this.onTouchUp, { capture: true });
    this.host.addEventListener('pointerleave', this.onPointerLeave);
  }

  /** Stops listening to the host (the stage goes with the app). */
  destroy(): void {
    this.destroyed = true;
    this.host.removeEventListener('wheel', this.onWheel);
    this.host.removeEventListener('pointerdown', this.onTouchDown, { capture: true });
    this.host.removeEventListener('pointermove', this.onTouchMove, { capture: true });
    this.host.removeEventListener('pointerup', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointercancel', this.onTouchUp, { capture: true });
    this.host.removeEventListener('pointerleave', this.onPointerLeave);
  }

  /** Whether a press is in progress (a stroke, drag, pan or erase), during which the tool must not change. */
  busy(): boolean {
    return this.mode !== 'none';
  }

  /** Another tool is in hand: an erase or floor press under way ends (the tools themselves are told by the board). */
  toolChanged(): void {
    if (this.mode === 'erase') {
      this.eraser.finish();
      this.mode = 'none';
    }
    if (this.mode === 'floorDrag') {
      this.mode = 'none';
    }
    this.cancelFreehand();
    if (this.mode === 'wallDrag') {
      this.parts.wallDrag.cancel();
      this.mode = 'none';
    }
    if (this.mode === 'strokeDrag') {
      this.parts.strokeDrag.cancel();
      this.mode = 'none';
    }
    if (this.mode === 'land' || this.mode === 'hexes') {
      this.parts[this.mode].end();
      this.mode = 'none';
    }
    if (this.mode === 'sites') {
      this.parts.sites.cancel();
      this.mode = 'none';
    }
    // The ruler key let go of while still measuring: the measure ends where it got to; a template likewise.
    if (this.mode === 'measure') {
      this.parts.ruler.end();
      this.mode = 'none';
    }
    if (this.mode === 'template') {
      this.parts.templates.end();
      this.mode = 'none';
    }
    // The ruler or a shape taken shows its dot at once (the held ruler key, say); another tool takes it away.
    const pointer = this.eraser.pointerOnBoard;
    const shape = templateShapeOf(this.viewer.tool);
    this.parts.ruler.stopAim();
    this.parts.templates.stopAim();
    if (this.viewer.tool === 'ruler' && pointer) {
      this.parts.ruler.aim(pointer, false);
    } else if (shape && pointer) {
      this.parts.templates.aim(shape, pointer, false);
    }
  }

  /**
   * Takes the viewer's area template away, being placed or placed (Escape with a shape in hand). Whether there was
   * one.
   */
  clearTemplate(): boolean {
    if (this.mode === 'template') {
      this.mode = 'none';
      this.updateCursor();
    }
    return this.parts.templates.clear();
  }

  /** A game master took the viewer's template away: a placing under way ends, and the template goes. */
  dropTemplate(): void {
    if (this.mode === 'template') {
      this.mode = 'none';
      this.updateCursor();
    }
    this.parts.templates.forget();
  }

  /** Shift pressed or let go of: a cone or line being placed, or the dot, keeps to eight directions or not. */
  shiftChanged(): void {
    if (this.mode === 'template' || (this.mode === 'none' && templateShapeOf(this.viewer.tool))) {
      this.parts.templates.modifiersChanged();
    }
  }

  /** Drops the freehand wall being drawn (Escape). Whether there was one. */
  cancelFreehand(): boolean {
    const drawing = this.parts.freehand.cancel();
    if (this.mode === 'freehand') {
      this.mode = 'none';
      this.updateCursor();
    }
    return drawing;
  }

  /** Takes the viewer's measure away, under way or let go of (Escape). Whether there was one. */
  clearMeasure(): boolean {
    if (this.mode === 'measure') {
      this.mode = 'none';
      this.updateCursor();
    }
    return this.parts.ruler.clear();
  }

  /** The placement areas are no longer shown: a drag of one ends. */
  areasHidden(): void {
    if (this.mode === 'areaDrag') {
      this.mode = 'none';
    }
  }

  /** No map is shown: a right press on an object or a PC/NPC no longer opens its menu. */
  dropMenuPress(): void {
    this.menuPress = null;
  }

  /** Another map is shown: whatever a press was doing is forgotten (the layers drop their own part). */
  reset(): void {
    this.menuPress = null;
    if (this.mode === 'measure') {
      this.parts.ruler.end();
    }
    this.mode = 'none';
    this.lockedPress = null;
    this.groupPressId = null;
    this.boxSelect.cancel();
    this.parts.land.cancel();
    this.parts.hexes.cancel();
    this.parts.sites.cancel();
    this.hexPress = null;
    this.parts.wallDrag.cancel();
    this.parts.strokeDrag.cancel();
  }

  /**
   * A finger touched the board. The second one starts a pinch: what the first one began is settled first (a token
   * dragged stays where it got to; a line being drawn is dropped, a freehand wall kept as far as it got), and the second never reaches Pixi, so it cannot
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
      } else if (this.mode === 'wallDrag') {
        this.parts.wallDrag.cancel();
        this.mode = 'none';
      } else if (this.mode === 'strokeDrag') {
        this.parts.strokeDrag.cancel();
        this.mode = 'none';
      } else if (this.mode === 'land' || this.mode === 'hexes' || this.mode === 'sites') {
        this.parts[this.mode].cancel();
        this.mode = 'none';
      } else if (this.mode === 'measure') {
        this.parts.ruler.clear();
        this.mode = 'none';
      } else if (this.mode === 'template') {
        this.parts.templates.clear();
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

  /**
   * Every press on the board, before whatever it lands on (a token, an object) takes it: one with any tool but the
   * ruler, whose press starts the next measure, takes the viewer's measure let go of away. The eye on its plate does
   * not.
   */
  private readonly onAnyPress = (e: FederatedPointerEvent): void => {
    if (e.button === 0 && this.viewer.tool !== 'ruler' && !this.plateAt(e.target)) {
      this.parts.ruler.dropEnded();
    }
  };

  /** What of a measure's or template's plate something the pointer is on is: a button, the rest of one, or none. */
  private plateAt(target: unknown): PlatePart | null {
    return this.parts.measures.plateUnder(target) ?? this.parts.templateLayer.plateUnder(target);
  }

  private readonly onPointerDown = (e: FederatedPointerEvent): void => {
    if (this.mode === 'pinch') {
      return;
    }
    const panButton = e.button === 1 || e.button === 2;
    // Before the Alt press, which pings: with the ruler, Alt measures freely.
    if (e.button === 0 && this.viewer.tool === 'ruler') {
      this.mode = 'measure';
      this.parts.ruler.start(this.view.toBoard(e.global), e.altKey);
      this.updateCursor();
      this.requestRender();
      return;
    }
    // With a shape in hand, a press places a template, as the ruler measures: Alt sizes it freely.
    const shape = templateShapeOf(this.viewer.tool);
    if (e.button === 0 && shape) {
      this.mode = 'template';
      this.parts.templates.start(shape, this.view.toBoard(e.global), e.altKey);
      this.updateCursor();
      this.requestRender();
      return;
    }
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
      this.hexPress =
        this.board.state()?.travel && this.mode === 'pan' ? { x: e.global.x, y: e.global.y } : null;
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
        this.addPlainWalls([{ x1: from.x, y1: from.y, x2: to.x, y2: to.y }]),
      );
    } else if (e.button === 0 && tool === 'freehand-wall' && isGm) {
      this.mode = 'freehand';
      this.parts.freehand.press(e);
    } else if (e.button === 0 && tool === 'line-select' && canDraw) {
      const under = strokeAt(
        this.board.state()?.strokes ?? [],
        this.view.toBoard(e.global),
        6 / this.view.scale,
        isGm,
      );
      if (under && this.parts.strokeDrag.start(e, under.id)) {
        // On a selected drawing: the selected drawings dragged; held still, a click on it.
        this.mode = 'strokeDrag';
      } else {
        // A box of drawings once it moves; held still, a click on the drawing there.
        const add = addsToSelection(e);
        this.boxSelect.startStrokes(e, () => this.callbacks.selectStroke(under?.id ?? null, add));
        this.mode = 'box';
      }
      this.updateCursor();
    } else if (e.button === 0 && tool === 'wall-select' && isGm) {
      const under = this.wallUnder(e.global);
      if (under && this.parts.wallDrag.start(e, under.id)) {
        // On a selected wall: the selected walls dragged; held still, a click on it.
        this.mode = 'wallDrag';
      } else {
        // A box of walls once it moves; held still, a click on the wall there.
        const add = addsToSelection(e);
        this.boxSelect.startWalls(e, () => this.callbacks.selectWall(under?.id ?? null, add));
        this.mode = 'box';
      }
      this.updateCursor();
    } else if (e.button === 0 && isDoorTool(tool) && isGm) {
      this.segments.place(e, WALL_SNAP / 2, false, (from, to) =>
        this.callbacks.addWall(wallKindOfTool(tool), from.x, from.y, to.x, to.y),
      );
    } else if (e.button === 0 && tool === 'circle-wall' && isGm) {
      // Shift as the second point is clicked makes it an ellipse, fitting the box from the center to that point
      this.segments.place(e, WALL_SNAP / 2, false, (center, edge) => {
        const ring = e.shiftKey ? ellipseOf(center, edge) : circleOf(center, edge);
        if (ring.length) {
          this.addPlainWalls(ring);
        }
      });
    } else if (e.button === 0 && tool === 'room-wall' && isGm) {
      // A click on one corner, then one on the other: the room's four walls, none when it is too narrow.
      this.segments.place(e, WALL_SNAP / 2, false, (from, to) => {
        const sides = rectangleSegments(from, to, WALL_SNAP / 2);
        if (sides.length) {
          this.addPlainWalls(sides);
        }
      });
    } else if (e.button === 0 && isFloorTool(tool) && isGm) {
      this.pressFloor(tool, e);
    } else if (e.button === 0 && this.parts.sites.active()) {
      if (this.parts.sites.press(this.view.toBoard(e.global))) {
        this.mode = 'sites';
      }
      this.updateCursor();
    } else if (e.button === 0 && tool === 'land' && isGm) {
      if (this.parts.land.press(this.view.toBoard(e.global))) {
        this.mode = 'land';
      }
    } else if (e.button === 0 && isHexTool(tool) && isGm) {
      if (this.parts.hexes.press(this.view.toBoard(e.global))) {
        this.mode = 'hexes';
      }
    } else if (e.button === 0 && tool === 'note' && isGm) {
      const p = this.view.toBoard(e.global);
      this.callbacks.placeNote(
        Math.round(this.view.clampX(p.x)),
        Math.round(this.view.clampY(p.y)),
      );
    } else if (e.button === 0 && tool === 'line-up' && isGm) {
      const p = this.view.toBoard(e.global);
      this.callbacks.pickPoint(p.x, p.y);
    } else if (e.button === 0 && tool === 'stairs' && isGm) {
      const p = this.view.toBoard(e.global);
      this.callbacks.placeStairs(this.view.clampX(p.x), this.view.clampY(p.y));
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

  /** The wall, door or window nearest to {@code global} (on the screen), within a few pixels of its edge; or none. */
  private wallUnder(global: Point): Wall | undefined {
    const state = this.board.state();
    const widths = {
      medium: this.viewer.mediumWallThickness,
      thick: this.viewer.thickWallThickness,
    };
    const doorThickness = state?.doorThickness ?? 0;
    const halfWidth = (wall: Wall) => wallDrawnWidth(wall, widths, doorThickness) / 2;
    return wallAt(state?.walls ?? [], this.view.toBoard(global), 6 / this.view.scale, halfWidth);
  }

  /**
   * Plain walls drawn with a wall tool, placed around the doors, windows and secret doors already there, which stay
   * open (see {@link newWallPieces}): a single wall nothing lies along as one wall, else its pieces together.
   */
  private addPlainWalls(segments: readonly Segment[]): void {
    const pieces = newWallPieces(segments, this.board.state()?.walls ?? []);
    if (segments.length === 1 && pieces.length === 1 && pieces[0] === segments[0]) {
      const [wall] = pieces;
      this.callbacks.addWall('WALL', wall.x1, wall.y1, wall.x2, wall.y2);
    } else if (pieces.length) {
      this.callbacks.addWalls('WALL', pieces);
    }
  }

  /** A left press with a floor tool. */
  private pressFloor(tool: Tool, e: FederatedPointerEvent): void {
    if (tool === 'floor') {
      this.floorTool.click(e);
    } else if (tool === 'floor-rect') {
      this.floorTool.clickRectangle(e);
    } else if (tool === 'floor-fill') {
      this.floorTool.fillRoom(e);
    } else if (this.floorEditor.press(e)) {
      this.mode = 'floorDrag';
    } else {
      this.startPan(e);
    }
  }

  /**
   * A left press on the empty board with the select tool: pans, or draws the GM's box with Shift, or with Ctrl/Cmd one
   * that adds to the objects selected (and, held still, keeps them, as a Ctrl/Cmd+click that missed).
   */
  private grabBoard(press: Press): void {
    if ((press.shiftKey || addsToSelection(press)) && this.viewer.isGm) {
      // A box, once it moves; held still with Shift, it is still a ping that pulls the views along.
      this.boxSelect.start(press);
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
    const onBoard = this.view.toBoard(e.global);
    this.eraser.pointerOnBoard = onBoard;
    this.viewer.shiftHeld = e.shiftKey;
    this.eraser.setAlt(e.altKey);
    if (this.eraser.active() && this.mode !== 'erase') {
      this.eraser.draw();
    }
    if (this.menuPress && movedFrom(this.menuPress.start, e.global)) {
      this.menuPress = null;
    }
    if (this.hexPress && movedFrom(this.hexPress, e.global)) {
      this.hexPress = null;
    }
    if (this.lockedPress && movedFrom(this.lockedPress.start, e.global)) {
      this.lockedPress = null;
    }
    // A press that may still become a ping does not pan or drag until it has clearly moved.
    if (this.pingHold.stillHeld(e)) {
      return;
    }
    const { tool, canDraw, isGm } = this.viewer;
    const onPlate = this.plateAt(e.target);
    if (onPlate !== this.onPlate) {
      this.onPlate = onPlate;
      this.updateCursor();
    }
    this.parts.stairs.hover(
      this.mode === 'none' && tool === 'select' && !onPlate ? { x: onBoard.x, y: onBoard.y } : null,
    );
    if (this.parts.sites.active() && (this.mode === 'none' || this.mode === 'sites')) {
      this.parts.sites.follow(onBoard);
      this.updateCursor();
      return;
    }
    if (tool === 'land' && (this.mode === 'none' || this.mode === 'land')) {
      this.parts.land.follow(onBoard);
      return;
    }
    if (isHexTool(tool) && (this.mode === 'none' || this.mode === 'hexes')) {
      this.parts.hexes.follow(onBoard);
      return;
    }
    // With the ruler in hand, a dot shows where a measure pressed here would start; none on a plate.
    if (this.mode === 'none' && tool === 'ruler') {
      if (onPlate) {
        this.parts.ruler.stopAim();
      } else {
        this.parts.ruler.aim(onBoard, e.altKey);
      }
    }
    // With a shape in hand, the dot shows where a template pressed here would start.
    const shape = templateShapeOf(tool);
    if (this.mode === 'none' && shape) {
      if (onPlate) {
        this.parts.templates.stopAim();
      } else {
        this.parts.templates.aim(shape, onBoard, e.altKey);
      }
    }
    // While a wall chain is open the preview rubber-bands from the last point to the cursor, with no button held.
    if (this.mode === 'none' && isChainTool(tool) && this.segments.chaining) {
      this.segments.follow(e);
      return;
    }
    if (isGm && tool === 'freehand-wall' && (this.mode === 'none' || this.mode === 'freehand')) {
      this.parts.freehand.follow(e);
      return;
    }
    // Before the first point of a line, wall or door, still show which end it would start from.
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
        this.boxSelect.grow(e.global);
        break;
      case 'wallDrag':
        this.parts.wallDrag.follow(e);
        break;
      case 'strokeDrag':
        this.parts.strokeDrag.follow(e);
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
      case 'floorDrag':
        this.floorEditor.dragTo(e);
        break;
      case 'measure':
        this.parts.ruler.follow(this.view.toBoard(e.global), e.altKey);
        break;
      case 'template':
        this.parts.templates.follow(this.view.toBoard(e.global), e.altKey);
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
    if (this.menuPress) {
      const { kind, id, start } = this.menuPress;
      this.menuPress = null;
      if (kind === 'object' && this.objects.has(id)) {
        this.callbacks.openObjectMenu(id, start.x, start.y);
      } else if (kind === 'token' && this.tokens.views.has(id)) {
        this.callbacks.openTokenMenu(id, start.x, start.y);
      }
    }
    const lockedClick = this.lockedPress;
    this.lockedPress = null;
    if (this.mode === 'box') {
      this.boxSelect.end(!!lockedClick);
    } else if (this.mode === 'wallDrag') {
      this.parts.wallDrag.end();
    } else if (this.mode === 'strokeDrag') {
      this.parts.strokeDrag.end();
    }
    if (lockedClick && this.objects.has(lockedClick.id)) {
      this.callbacks.selectObject(lockedClick.id);
    }
    if (this.hexPress && this.mode === 'pan') {
      this.clickHex(this.hexPress);
    }
    this.hexPress = null;
    if (this.mode === 'land' || this.mode === 'hexes' || this.mode === 'sites') {
      this.parts[this.mode].end();
    } else if (this.mode === 'draw') {
      this.strokes.finish();
    } else if (this.mode === 'freehand') {
      this.parts.freehand.finish();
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
    } else if (this.mode === 'floorDrag') {
      this.floorEditor.endDrag();
    } else if (this.mode === 'measure') {
      this.parts.ruler.end();
    } else if (this.mode === 'template') {
      this.parts.templates.end();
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

  private readonly onPointerLeave = (): void => {
    this.onPlate = null;
    this.eraser.leave();
    this.parts.stairs.hover(null);
    this.parts.freehand.leave();
    this.parts.land.leave();
    this.parts.hexes.leave();
    this.parts.sites.leave();
    this.parts.ruler.stopAim();
    this.parts.templates.stopAim();
  };

  /** A click on a hex of a travel map, or on the sign of its site, picks it; two in a row on the same one open what is there. */
  private clickHex(at: { x: number; y: number }): void {
    const { x, y } = this.view.toBoard(at);
    const hex = this.parts.travel.siteAt({ x, y }) ?? this.parts.hexes.hexUnder({ x, y });
    const now = performance.now();
    const again = hex >= 0 && this.lastHexClick?.hex === hex;
    if (again && now - this.lastHexClick!.at < DOUBLE_CLICK_MS) {
      this.lastHexClick = null;
      this.callbacks.openHex(hex);
      return;
    }
    this.lastHexClick = { hex, at: now };
    this.callbacks.pickHex(hex < 0 ? null : hex);
  }

  /**
   * The GM clicked a door with the move tool: opens or closes it, or reveals a secret one; Ctrl/Cmd+click on a found
   * secret door hides it again. Returns whether it did.
   */
  private clickDoor(e: FederatedPointerEvent): boolean {
    const door = this.doorClicked(e);
    if (!door) {
      return false;
    }
    if (isFoundSecretDoor(door) && (e.ctrlKey || e.metaKey)) {
      this.callbacks.hideSecretDoor(door.id);
    } else if (door.kind === 'SECRET_DOOR' && !door.revealed) {
      this.callbacks.revealSecretDoor(door.id);
    } else {
      this.callbacks.toggleDoor(door.id);
    }
    return true;
  }

  /** The door the GM's left click with the move tool lands on, if any. */
  private doorClicked(e: FederatedPointerEvent): Wall | null {
    if (e.button !== 0 || this.viewer.tool !== 'select' || !this.viewer.isGm) {
      return null;
    }
    const walls = this.board.state()?.walls ?? [];
    return doorAt(walls, this.view.toBoard(e.global), 10 / this.view.scale) ?? null;
  }

  /**
   * Sets the pointer's look for the tool in hand and what is under way. A plate gets its look here too, not from
   * Pixi: Pixi only sets its cursors as the pointer moves onto and off things, and a look set by it would be taken
   * over by the tool's whenever this ran.
   */
  updateCursor(): void {
    const { tool, canDraw, isGm } = this.viewer;
    if (this.mode !== 'drag') {
      this.parts.stairs.setDragging(false);
    }
    let cursor = 'default';
    if (this.mode === 'none' && this.onPlate) {
      cursor = this.onPlate === 'button' ? 'pointer' : 'default';
    } else if (this.mode === 'pan' || this.mode === 'wallDrag' || this.mode === 'strokeDrag') {
      cursor = 'grabbing';
    } else if (
      this.mode === 'box' ||
      this.mode === 'measure' ||
      this.mode === 'template' ||
      tool === 'ruler' ||
      templateShapeOf(tool)
    ) {
      cursor = 'crosshair';
    } else if (this.parts.sites.active()) {
      cursor = this.parts.sites.cursor();
    } else if (
      ((tool === 'pen' || isLineTool(tool)) && canDraw) ||
      (isWallTool(tool) && isGm) ||
      (isFloorTool(tool) && tool !== 'floor-edit' && isGm) ||
      ((tool === 'note' || tool === 'line-up' || tool === 'stairs' || tool === 'land') && isGm) ||
      (isHexTool(tool) && isGm)
    ) {
      cursor = 'crosshair';
    } else if ((tool === 'wall-select' && isGm) || (tool === 'line-select' && canDraw)) {
      cursor = 'pointer';
    } else if (this.eraser.active()) {
      // The eraser ring drawn at the pointer stands in for the cursor.
      cursor = 'none';
    } else if (tool === 'select' || (tool === 'floor-edit' && isGm)) {
      cursor = 'grab';
    }
    this.app.canvas.style.cursor = cursor;
  }

  /** A press stayed put: it is a ping, and whatever it started (pan, drag, note click) is dropped. */
  pingFromHold(press: HeldPress): void {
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
  altChanged(alt: boolean): boolean {
    if (this.mode === 'measure' || (this.mode === 'none' && this.viewer.tool === 'ruler')) {
      this.parts.ruler.altChanged(alt);
      return true;
    }
    if (this.mode === 'template' || (this.mode === 'none' && templateShapeOf(this.viewer.tool))) {
      this.parts.templates.modifiersChanged(alt);
      return true;
    }
    this.parts.freehand.altChanged(alt);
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
      this.parts.stairs.setDragging(true);
      this.tokens.dragTo(pointer, snap);
    } else if (this.mode === 'objectDrag') {
      this.objects.dragTo(pointer, snap);
    } else if (this.mode === 'turn') {
      this.turning.turnTo(pointer, snap);
    }
    this.updateOverhead();
  }

  /** The token or object being dragged or turned is gone: the turn, and whatever the pointer was doing, end. */
  lostGrip(): void {
    this.turning.cancel();
    this.mode = 'none';
  }

  /** Not while a token is dragged or turned: the list would follow the pointer around. */
  onTokenHover(id: string): void {
    if (this.mode === 'none') {
      this.tokens.hover(id);
    }
  }

  onTokenPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button === 2 && this.viewer.isGm) {
      this.menuPress = { kind: 'token', id, start: e.global.clone() };
    }
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    this.callbacks.hoverToken(null, 0, 0, 0);
    const pressed = this.tokens.views.get(id);
    // Not the viewer's to move: one of theirs under it takes the press (a PC under a harpy flying over it), else the
    // board pans as if the token were not there.
    const view =
      pressed && !this.tokens.canDrag(pressed.token)
        ? this.tokens.movableUnder(e.global, id)
        : pressed;
    if (!view || !this.tokens.canDrag(view.token)) {
      if (pressed && this.tokens.pausedFor(pressed.token)) {
        this.pressPaused(pressed.token.id, pressed.container, e);
      }
      return;
    }
    id = view.token.id;
    container = view.container;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      this.callbacks.selectToken(id);
      const center = this.view.toScreen(view.container.position);
      this.callbacks.openHitPoints(id, center.x, center.y);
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

  /**
   * A player pressed one of their PCs while the GM has paused their moves: it is selected (and Ctrl+click shows its
   * hit points) as ever, but it stays put, and they are told why.
   */
  private pressPaused(id: string, container: Container, e: FederatedPointerEvent): void {
    e.stopPropagation();
    this.callbacks.selectToken(id);
    if (e.ctrlKey || e.metaKey) {
      const center = this.view.toScreen(container.position);
      this.callbacks.openHitPoints(id, center.x, center.y);
      return;
    }
    this.callbacks.movesPaused();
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

  onObjectPointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
    if (e.button === 2 && this.viewer.isGm) {
      this.menuPress = { kind: 'object', id, start: e.global.clone() };
    }
    if (e.button !== 0) {
      return; // let right/middle button bubble up to the stage so the board can still be panned
    }
    if (this.viewer.isGm && addsToSelection(e)) {
      e.stopPropagation();
      // A found secret door over the object (a building's) is hidden again: doors are drawn above objects.
      const door = this.doorClicked(e);
      if (door && isFoundSecretDoor(door)) {
        this.callbacks.hideSecretDoor(door.id);
      } else {
        this.callbacks.toggleObject(id);
      }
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

  onNotePointerDown(id: string, container: Container, e: FederatedPointerEvent): void {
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
  onAreaPointerDown(kind: PlacementKind, grip: AreaGrip, e: FederatedPointerEvent): void {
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

  /** Ends the drag or turn under way as if it were let go, without what a click would do (open, select). */
  finishDrags(): void {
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

  private updateOverhead(): void {
    this.parts.updateOverhead();
  }

  private requestRender(): void {
    this.board.requestRender();
  }
}

/** Whether the pointer has clearly moved from where it was pressed, so the press is a pan rather than a click. */
function movedFrom(start: Pick<Point, 'x' | 'y'>, pointer: Point): boolean {
  return Math.hypot(pointer.x - start.x, pointer.y - start.y) > PING_HOLD_SLOP_PX;
}
