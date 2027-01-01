import { FederatedPointerEvent, Graphics } from 'pixi.js';
import type { Point } from '../../core/point';
import type { BoardContext } from './board-context';
import { rectangleSegments, Segment, stretchesUnderDoor } from '../geometry';
import { wallLines, wallStretch } from '../../core/walls';
import { circleOf, drawSnapRing, ellipseOf, placedPoint } from './segment-points';
import { paintStroke } from './stroke-layer';
import { ctrlSnapTarget, isDoorTool, isLineTool } from './tools';
import { colorNumber } from '../color';
import {
  doorRectangle,
  newWallPieces,
  openingEnds,
  secretDoorMark,
  strokeWallRun,
  wallChains,
  wallWidth,
  windowMark,
  windowThickness,
} from './wall-shapes';

/**
 * The tools that place segments click by click: straight lines and walls as chains, doors and windows one at a time,
 * circle walls from the center to a point on the edge (with Shift an ellipse, to a corner of its box), and rectangle
 * rooms from one corner to the other. What is to come is shown in the preview, from the last point to the pointer.
 */
export class SegmentTool {
  private wallDraft: { x1: number; y1: number; x2: number; y2: number } | null = null;
  /**
   * The running end of a wall or straight-line polyline: each click drops a connected segment from here, so the
   * chain keeps going without re-clicking the start. Null when no chain is in progress. Escape or Space ends it.
   */
  private wallAnchor: Point | null = null;
  /** The end of a line or wall the next point snaps to (see {@link placedPoint}); ringed in the preview. */
  private lineSnap: Point | null = null;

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

  /** Forgets the end the next point would snap to, and its ring, as another tool is taken. */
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
  }

  /** Shift was pressed or released: a circle wall's preview becomes an ellipse, or a circle again. */
  redraw(): void {
    if (this.wallDraft && this.board.viewer.tool === 'circle-wall') {
      this.drawWallDraft();
    }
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
    commit: (from: Point, to: Point) => void,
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

  /** Before the first point of a line, wall or door: still shows which end it would start from. */
  hover(e: FederatedPointerEvent): void {
    this.linePoint(e);
    this.preview.clear();
    this.drawSnapRing();
    this.board.requestRender();
  }

  /** Where a straight line, wall or door point lands (see {@link placedPoint}); remembers what it snapped to. */
  private linePoint(e: FederatedPointerEvent): Point {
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
    // In a wall that bends, the stretch it takes the place of is marked under it. A door is previewed as the rectangle it will become; a secret door as the revealed-door look it takes on
    // (so its distinctive marking is clear up front); a plain wall stays a line.
    const color = wallColor;
    if (isDoorTool(tool)) {
      this.drawTaken(d);
    }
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
    if (tool === 'room-wall') {
      // The room's four sides, from the first corner to the pointer.
      this.drawWalls(rectangleSegments({ x: d.x1, y: d.y1 }, { x: d.x2, y: d.y2 }, 1));
      this.drawSnapRing();
      return;
    }
    if (tool === 'circle-wall') {
      const scale = this.board.view.scale;
      const center = { x: d.x1, y: d.y1 };
      const edge = { x: d.x2, y: d.y2 };
      const ring = this.board.viewer.shiftHeld ? ellipseOf(center, edge) : circleOf(center, edge);
      this.drawWalls(ring);
      this.preview.moveTo(d.x1, d.y1).lineTo(d.x2, d.y2);
      this.preview.stroke({ width: 1.5 / scale, color, alpha: 0.6 });
      this.preview.circle(d.x1, d.y1, 4 / scale).fill({ color, alpha: 0.8 });
      this.drawSnapRing();
      return;
    }
    this.drawWalls([d]);
    this.drawSnapRing();
  }

  /** Marks the stretch of a wall that bends which the door to come takes the place of, as the eraser marks what goes. */
  private drawTaken(door: Segment): void {
    const { eraseColors, mediumWallThickness, thickWallThickness } = this.board.viewer;
    const widths = { medium: mediumWallThickness, thick: thickWallThickness };
    for (const wall of this.board.state()?.walls ?? []) {
      if (wall.kind !== 'WALL' || !wall.bends?.length) {
        continue;
      }
      const width = wallWidth(wall.thickness, widths) + 4 / this.board.view.scale;
      for (const [from, to] of stretchesUnderDoor(wallLines(wall), door)) {
        const parts = wallStretch(wall, from, to);
        this.preview.moveTo(parts[0].x1, parts[0].y1);
        parts.forEach((p) => this.preview.lineTo(p.x2, p.y2));
        this.preview.stroke({ width, color: eraseColors.part, alpha: 0.8, join: 'round' });
      }
    }
  }

  /**
   * The walls to come, in the preview as the board will draw them: around the doors and windows already there (see
   * {@link newWallPieces}), walls meeting end to end as one line (a room or circle closed all round), ending as
   * chosen but cut flat where they run on into an opening.
   */
  private drawWalls(segments: readonly Segment[]): void {
    const walls = this.board.state()?.walls ?? [];
    const pieces = newWallPieces(segments, walls);
    const style = { width: this.wallWidth(), color: this.board.viewer.wallColor, alpha: 0.8 };
    const atOpening = openingEnds(walls);
    for (const chain of wallChains(pieces.map((s) => [s.x1, s.y1, s.x2, s.y2]))) {
      strokeWallRun(this.preview, chain, style, this.board.viewer.wallCap, atOpening);
    }
  }

  /** How wide the walls being drawn will be, as thick as chosen. */
  private wallWidth(): number {
    const { wallThickness, mediumWallThickness, thickWallThickness } = this.board.viewer;
    return wallWidth(wallThickness, { medium: mediumWallThickness, thick: thickWallThickness });
  }
}
