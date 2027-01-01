import { straightWalls } from '../../core/walls';
import { FederatedPointerEvent, Graphics } from 'pixi.js';
import {
  closedOutline,
  crossesItself,
  flatOf,
  isFloor,
  rectangle,
  withCorner,
} from '../floor-geometry';
import type { Point } from '../../core/point';
import { roomOutline } from '../room-outline';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { drawSnapRing, placedPoint } from './segment-points';

/** Two clicks on the same spot within this many milliseconds are a double click. */
const DOUBLE_CLICK_MS = 400;
/** How far apart two clicks on the same spot are at most, in screen pixels. */
const SAME_SPOT_PX = 6;

/**
 * Draws new floors: corner by corner ('floor'), as a rectangle from a click on one corner to one on the other
 * ('floor-rect') or the room clicked ('floor-fill').
 * An outline closes by itself where it meets itself (see {@link withCorner}). The floor is reported, not drawn here.
 */
export class FloorTool {
  private corners: Point[] = [];
  private pointer: Point | null = null;
  private rectFrom: Point | null = null;
  private snap: Point | null = null;
  private lastClick: { at: number; x: number; y: number } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly preview: Graphics,
  ) {}

  /** Whether an outline or a rectangle is under way. */
  get drawing(): boolean {
    return this.corners.length > 0 || this.rectFrom !== null;
  }

  /** A click with the corner tool: one more corner, or on the last one twice: closed as it is. */
  click(e: FederatedPointerEvent): void {
    const last = this.lastClick;
    const now = e.timeStamp;
    this.lastClick = { at: now, x: e.global.x, y: e.global.y };
    if (
      last &&
      now - last.at < DOUBLE_CLICK_MS &&
      Math.hypot(e.global.x - last.x, e.global.y - last.y) < SAME_SPOT_PX &&
      this.corners.length >= 3
    ) {
      this.finish();
      return;
    }
    const p = this.point(e);
    const { corners, closed } = withCorner(this.corners, p);
    this.corners = corners;
    this.pointer = p;
    if (closed) {
      this.commit(closed);
    } else {
      this.draw();
    }
  }

  /**
   * A click with the rectangle tool: its first corner, or the opposite one, which lays the floor. A second click that
   * makes no rectangle (in line with the first corner) is let be, and the first corner kept.
   */
  clickRectangle(e: FederatedPointerEvent): void {
    const p = this.point(e);
    const from = this.rectFrom;
    if (!from) {
      this.rectFrom = p;
      this.pointer = p;
      this.draw();
      return;
    }
    const polygon = rectangle(from, p);
    if (polygon) {
      this.commit(polygon);
    }
  }

  /** A click with the room tool. */
  fillRoom(e: FederatedPointerEvent): void {
    const state = this.board.state();
    if (!state) {
      return;
    }
    const outline = roomOutline(
      this.board.view.toBoard(e.global),
      straightWalls(state.walls),
      state.objects,
    );
    if (outline) {
      this.commit(outline);
    } else {
      this.board.callbacks.floorRefused(
        'The room is not closed: its walls and doors leave a gap somewhere.',
      );
    }
  }

  /** The pointer moved: the outline or rectangle follows it, and what Ctrl would snap to is ringed. */
  follow(e: FederatedPointerEvent): void {
    this.pointer = this.point(e);
    this.draw();
  }

  /** Closes the outline as it is. Whether one was under way that could be closed. */
  finish(): boolean {
    const closed = closedOutline(this.corners);
    if (!closed) {
      return false;
    }
    this.commit(closed);
    return true;
  }

  /** Takes back the corner placed last. Whether there was one. */
  undoCorner(): boolean {
    if (!this.corners.length) {
      return false;
    }
    this.corners = this.corners.slice(0, -1);
    this.draw();
    return true;
  }

  /** Drops what is under way. Whether there was anything. */
  cancel(): boolean {
    const was = this.drawing;
    this.corners = [];
    this.rectFrom = null;
    this.pointer = null;
    this.snap = null;
    this.lastClick = null;
    this.preview.clear();
    this.board.requestRender();
    return was;
  }

  private commit(polygon: readonly Point[]): void {
    this.cancel();
    if (!isFloor(polygon) || crossesItself(polygon)) {
      this.board.callbacks.floorRefused(
        'A floor needs three to 200 corners, and sides that do not cross.',
      );
      return;
    }
    this.board.callbacks.addFloor(flatOf(polygon));
  }

  private point(e: FederatedPointerEvent): Point {
    const { point, snap } = placedPoint(this.board, e, 'floor', this.corners.at(-1) ?? null);
    this.snap = snap;
    return point;
  }

  private draw(): void {
    const unit = 1 / this.board.view.scale;
    const preview = this.preview.clear();
    const shape =
      this.rectFrom && this.pointer
        ? rectangle(this.rectFrom, this.pointer)
        : this.corners.length
          ? [...this.corners, ...(this.pointer ? [this.pointer] : [])]
          : null;
    if (shape) {
      if (shape.length >= 3) {
        preview.poly(flatOf(shape)).fill({ color: SELECTION_COLOR, alpha: 0.15 });
      }
      preview
        .poly(flatOf(shape), !!this.rectFrom)
        .stroke({ width: 2 * unit, color: SELECTION_COLOR });
    }
    if (this.corners.length) {
      const [first] = this.corners;
      preview.circle(first.x, first.y, 5 * unit).fill({ color: SELECTION_COLOR });
    }
    drawSnapRing(preview, this.snap, unit);
    this.board.requestRender();
  }
}
