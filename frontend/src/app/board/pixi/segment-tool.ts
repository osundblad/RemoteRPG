import { FederatedPointerEvent, Graphics } from 'pixi.js';
import { Point2 } from '../pinch';
import type { BoardContext } from './board-context';
import { Segment, rectangleSegments } from '../geometry';
import { circleOf, drawSnapRing, ellipseOf, placedPoint, WALL_SNAP } from './segment-points';
import { paintStroke } from './stroke-layer';
import { ctrlSnapTarget, isLineTool } from './tools';
import {
  colorNumber,
  doorRectangle,
  secretDoorMark,
  wallPath,
  wallStrokeEnds,
  wallWidth,
  windowMark,
  windowThickness,
} from './wall-shapes';

/**
 * The tools that place segments click by click: straight lines and walls as chains, doors and windows one at a time,
 * and circle walls from the centre to a point on the edge (with Shift an ellipse, to a corner of its box). The segment
 * to come is shown in the preview, from the last point to the pointer. A rectangle room is dragged from corner to
 * corner instead.
 */
export class SegmentTool {
  private wallDraft: { x1: number; y1: number; x2: number; y2: number } | null = null;
  /**
   * The running end of a wall or straight-line polyline: each click drops a connected segment from here, so the
   * chain keeps going without re-clicking the start. Null when no chain is in progress. Escape or Space ends it.
   */
  private wallAnchor: Point2 | null = null;
  /** The line end the next straight-line point snaps to while Ctrl is held; ringed in the preview. */
  private lineSnap: Point2 | null = null;
  /** The corner a rectangle room is dragged from, and the one it is dragged to; null while none is dragged. */
  private roomFrom: Point2 | null = null;
  private roomTo: Point2 | null = null;

  /** @param preview where the segment to come is shown, shared with the pen */
  constructor(
    private readonly board: BoardContext,
    private readonly preview: Graphics,
  ) {}

  /** Whether a chain is open: the first point is placed, and the next click places a segment from it. */
  get chaining(): boolean {
    return this.wallAnchor !== null;
  }

  /**
   * Ends the running wall or line polyline, dropping the dangling preview without adding a segment. Returns whether a
   * chain was actually open.
   */
  end(): boolean {
    if (!this.wallAnchor) {
      return false;
    }
    this.wallAnchor = null;
    this.wallDraft = null;
    this.lineSnap = null;
    this.preview.clear();
    this.board.requestRender();
    return true;
  }

  /** Forgets the line end Ctrl would snap to, and its ring, as another tool is taken. */
  dropSnap(): void {
    if (this.lineSnap) {
      this.lineSnap = null;
      this.preview.clear();
    }
  }

  /** Another map is shown: the segment under way is dropped (the caller clears the preview). */
  reset(): void {
    this.wallDraft = null;
    this.wallAnchor = null;
    this.roomFrom = null;
    this.roomTo = null;
  }

  /** Shift was pressed or released: a circle wall's preview becomes an ellipse, or a circle again. */
  redraw(): void {
    if (this.wallDraft && this.board.viewer.tool === 'circle-wall') {
      this.drawWallDraft();
    }
  }

  /** A press with the room tool: the corner the room is dragged from. */
  startRoom(e: FederatedPointerEvent): void {
    this.roomFrom = this.linePoint(e);
    this.roomTo = this.roomFrom;
    this.drawRoom();
  }

  /** The room tool dragged on: the opposite corner follows the pointer. */
  followRoom(e: FederatedPointerEvent): void {
    if (this.roomFrom) {
      this.roomTo = this.linePoint(e);
      this.drawRoom();
    }
  }

  /** The room tool let go: the room's four walls, or none when it is too narrow (or none was dragged). */
  endRoom(): Segment[] {
    const sides =
      this.roomFrom && this.roomTo
        ? rectangleSegments(this.roomFrom, this.roomTo, WALL_SNAP / 2)
        : [];
    this.cancelRoom();
    return sides;
  }

  /** The room dragged is dropped, as another tool is taken or a second finger pinches. */
  cancelRoom(): void {
    if (this.roomFrom) {
      this.roomFrom = null;
      this.roomTo = null;
      this.lineSnap = null;
      this.preview.clear();
      this.board.requestRender();
    }
  }

  private drawRoom(): void {
    this.preview.clear();
    this.board.requestRender();
    if (!this.roomFrom || !this.roomTo) {
      return;
    }
    const sides = rectangleSegments(this.roomFrom, this.roomTo, 1);
    this.ringPath(sides);
    this.preview.stroke({
      width: this.wallWidth(),
      color: this.board.viewer.wallColor,
      alpha: 0.8,
      ...wallStrokeEnds(this.board.viewer.wallCap),
    });
    this.drawSnapRing();
  }

  /**
   * A click with a line, wall or door tool. The first click sets the anchor; each later one at least
   * {@code minLength} away commits a segment from the anchor. A chain (walls, lines) then carries on from the new
   * point, re-anchoring on a click that was too short; a single segment (doors) ends there and ignores a short click.
   * Escape or the end-line key ends either.
   */
  place(
    e: FederatedPointerEvent,
    minLength: number,
    chain: boolean,
    commit: (from: Point2, to: Point2) => void,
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
          this.end();
        }
        return;
      }
    }
    this.wallAnchor = p;
    this.wallDraft = { x1: p.x, y1: p.y, x2: p.x, y2: p.y };
    this.drawWallDraft();
  }

  /** While a chain is open the preview rubber-bands from the last point to the pointer, with no button held. */
  follow(e: FederatedPointerEvent): void {
    const anchor = this.wallAnchor;
    if (!anchor) {
      return;
    }
    const p = this.linePoint(e);
    this.wallDraft = { x1: anchor.x, y1: anchor.y, x2: p.x, y2: p.y };
    this.drawWallDraft();
  }

  /** Before the first point of a line, wall or door: still shows which end Ctrl would start it from. */
  hover(e: FederatedPointerEvent): void {
    this.linePoint(e);
    this.preview.clear();
    this.drawSnapRing();
    this.board.requestRender();
  }

  /** Where a straight line, wall or door point lands (see {@link placedPoint}); remembers what it snapped to. */
  private linePoint(e: FederatedPointerEvent): Point2 {
    const { point, snap } = placedPoint(
      this.board,
      e,
      ctrlSnapTarget(this.board.viewer.tool),
      this.wallAnchor,
    );
    this.lineSnap = snap;
    return point;
  }

  /** Rings the line end the next point will snap to, on top of whatever the preview shows. */
  private drawSnapRing(): void {
    drawSnapRing(this.preview, this.lineSnap, 1 / this.board.view.scale);
  }

  private drawWallDraft(): void {
    const d = this.wallDraft;
    const { tool, penColor, penWidth, wallColor, doorThickness } = this.board.viewer;
    this.preview.clear();
    this.board.requestRender();
    if (!d) {
      return;
    }
    if (isLineTool(tool)) {
      paintStroke(this.preview, penColor, penWidth, [d.x1, d.y1, d.x2, d.y2]);
      this.drawSnapRing();
      return;
    }
    // A door is previewed as the rectangle it will become; a secret door as the revealed-door look it takes on
    // (so its distinctive marking is clear up front); a plain wall stays a line.
    const color = wallColor;
    if (tool === 'door') {
      const corners = doorRectangle(d.x1, d.y1, d.x2, d.y2, doorThickness);
      this.preview.poly(corners).fill({ color, alpha: 0.5 });
      this.preview.poly(corners).stroke({ width: 2, color, alpha: 0.85 });
      this.drawSnapRing();
      return;
    }
    if (tool === 'secret') {
      const corners = doorRectangle(d.x1, d.y1, d.x2, d.y2, doorThickness);
      this.preview.poly(corners).fill({ color, alpha: 0.5 });
      secretDoorMark(this.preview, corners, doorThickness);
      this.drawSnapRing();
      return;
    }
    if (tool === 'window') {
      const thickness = windowThickness(doorThickness);
      windowMark(this.preview, d.x1, d.y1, d.x2, d.y2, thickness, colorNumber(color), true, 0.85);
      this.drawSnapRing();
      return;
    }
    if (tool === 'circle-wall') {
      const scale = this.board.view.scale;
      const centre = { x: d.x1, y: d.y1 };
      const edge = { x: d.x2, y: d.y2 };
      const ring = this.board.viewer.shiftHeld ? ellipseOf(centre, edge) : circleOf(centre, edge);
      this.ringPath(ring);
      this.preview.stroke({
        width: this.wallWidth(),
        color,
        alpha: 0.8,
        ...wallStrokeEnds(this.board.viewer.wallCap),
      });
      this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
      this.preview.stroke({ width: 1.5 / scale, color, alpha: 0.6 });
      this.preview.circle(d.x1, d.y1, 4 / scale).fill({ color, alpha: 0.8 });
      this.drawSnapRing();
      return;
    }
    this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
    this.preview.stroke({
      width: this.wallWidth(),
      color,
      alpha: 0.8,
      ...wallStrokeEnds(this.board.viewer.wallCap),
    });
    this.drawSnapRing();
  }

  /** Adds walls that go round (a room's sides, a circle's segments, in order) to the preview as one closed line. */
  private ringPath(sides: readonly { x1: number; y1: number; x2: number; y2: number }[]): void {
    if (!sides.length) {
      return;
    }
    wallPath(this.preview, [sides[0].x1, sides[0].y1, ...sides.flatMap((s) => [s.x2, s.y2])]);
  }

  /** How wide the walls being drawn will be, as thick as chosen. */
  private wallWidth(): number {
    const { wallThickness, mediumWallThickness, thickWallThickness } = this.board.viewer;
    return wallWidth(wallThickness, { medium: mediumWallThickness, thick: thickWallThickness });
  }
}
