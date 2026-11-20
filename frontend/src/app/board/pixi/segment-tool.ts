import { FederatedPointerEvent, Graphics } from 'pixi.js';
import { Point2 } from '../pinch';
import type { BoardContext } from './board-context';
import { circleOf, lockAngle, nearestLineEnd, snapToWallGrid } from './segment-points';
import { paintStroke } from './stroke-layer';
import { ctrlSnapTarget, isLineTool, snapsToGridByDefault } from './tools';
import {
  colorNumber,
  doorRectangle,
  secretDoorMark,
  windowMark,
  windowThickness,
} from './wall-shapes';

/** How close (screen pixels) the pointer must be to a line's end for Ctrl to snap onto it. */
const LINE_END_SNAP_PX = 12;
const SNAP_RING_COLOR = 0x4a90d9;

/**
 * The tools that place segments click by click: straight lines and walls as chains, doors and windows one at a time,
 * and circle walls from the centre to a point on the edge. The segment to come is shown in the preview, from the last
 * point to the pointer.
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

  /**
   * Where a straight line, wall or door point lands. Ctrl (Cmd on a Mac) puts it exactly on the end of a nearby line
   * (for walls and doors: of a wall or door), before any other snapping. Alt flips the tool's snapping: Line snaps to
   * the half-square grid while it is held, Grid line, walls and doors place freely. A point that is not snapped keeps
   * the segment horizontal, vertical or at 45° while Shift is held; snapping wins when both apply.
   */
  private linePoint(e: FederatedPointerEvent): Point2 {
    const { view, viewer } = this.board;
    const p = view.toBoard(e.global);
    const state = this.board.state();
    this.lineSnap =
      e.ctrlKey || e.metaKey
        ? nearestLineEnd(
            ctrlSnapTarget(viewer.tool),
            { walls: state?.walls ?? [], strokes: state?.strokes ?? [] },
            p,
            LINE_END_SNAP_PX / view.scale,
            this.wallAnchor,
          )
        : null;
    if (this.lineSnap) {
      return this.lineSnap;
    }
    const snap = snapsToGridByDefault(viewer.tool) !== e.altKey;
    const placed =
      !snap && e.shiftKey && this.wallAnchor
        ? lockAngle(this.wallAnchor, p)
        : snapToWallGrid(p, !snap);
    return { x: view.clampX(placed.x), y: view.clampY(placed.y) };
  }

  /** Rings the line end the next point will snap to, on top of whatever the preview shows. */
  private drawSnapRing(): void {
    if (this.lineSnap) {
      const scale = this.board.view.scale;
      this.preview
        .circle(this.lineSnap.x, this.lineSnap.y, 8 / scale)
        .stroke({ width: 2 / scale, color: SNAP_RING_COLOR });
    }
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
      const ring = circleOf({ x: d.x1, y: d.y1 }, { x: d.x2, y: d.y2 });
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
}
