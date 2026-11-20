import { Graphics, Point } from 'pixi.js';
import { Stroke, Wall } from '../../core/models';
import { Segment } from '../geometry';
import type { BoardContext } from './board-context';
import { strokesToErase, wallsToErase } from './hit-tests';
import { paintStroke, StrokeLayer } from './stroke-layer';

/** How far from the pointer, in screen pixels, the drawing and wall erasers reach. */
const ERASE_RADIUS_PX = 8;
const ERASE_HIGHLIGHT_COLOR = 0xff4d4d;

/**
 * The drawing eraser and the wall eraser: what they take where the pointer passes, and the highlight that shows
 * beforehand what they would take, with a ring for their reach standing in for the cursor.
 */
export class Eraser {
  /** What the eraser would take under the pointer: drawings, whole walls, or with Shift the stretch between crossings. */
  readonly highlight = new Graphics();
  /** Where the pointer last was on the board, for drawing the highlight; null once it has left the canvas. */
  pointerOnBoard: Point | null = null;
  /** Walls asked to be removed and not yet gone, so an erase drag does not ask the server twice. */
  private readonly erasingWalls = new Set<string>();

  constructor(
    private readonly board: BoardContext,
    private readonly strokes: StrokeLayer,
  ) {
    // Under the interactive stage every visible shape catches the pointer; this only draws.
    this.highlight.eventMode = 'none';
  }

  /** The eraser in hand, if this user may use it. */
  active(): 'eraser' | 'wall-eraser' | null {
    const { tool, canDraw, isGm } = this.board.viewer;
    if (tool === 'eraser' && canDraw) {
      return 'eraser';
    }
    if (tool === 'wall-eraser' && isGm) {
      return 'wall-eraser';
    }
    return null;
  }

  /** Marks what the eraser would take at the pointer, and rings the pointer with the eraser's reach. */
  draw(): void {
    const g = this.highlight.clear();
    this.board.requestRender();
    const p = this.pointerOnBoard;
    const eraser = this.active();
    if (!p || !eraser) {
      return;
    }
    const scale = this.board.view.scale;
    if (eraser === 'wall-eraser') {
      // Wide enough to cover a door, and at least 10 screen pixels when zoomed out.
      const width = Math.max(this.board.viewer.doorThickness + 4, 10 / scale);
      for (const { segment } of this.wallsToErase(p)) {
        g.moveTo(segment.x1, segment.y1).lineTo(segment.x2, segment.y2);
      }
      g.stroke({ width, color: ERASE_HIGHLIGHT_COLOR, alpha: 0.55, cap: 'round' });
    } else {
      for (const stroke of this.strokesToErase(p)) {
        paintStroke(g, '#ff4d4d8c', stroke.width + 6 / scale, stroke.points);
      }
    }
    const radius = this.eraseRadius();
    g.circle(p.x, p.y, radius).stroke({ width: 3 / scale, color: 0x000000, alpha: 0.5 });
    g.circle(p.x, p.y, radius).stroke({ width: 1.5 / scale, color: 0xffffff });
  }

  /** Erases what the eraser in hand takes at {@code p} (board pixels). */
  eraseAt(p: Point): void {
    const { viewer, callbacks } = this.board;
    if (viewer.tool === 'wall-eraser') {
      for (const { wall } of this.wallsToErase(p)) {
        this.erasingWalls.add(wall.id);
        if (viewer.shiftHeld) {
          callbacks.eraseWallPiece(
            wall.id,
            Math.round(p.x * 100) / 100,
            Math.round(p.y * 100) / 100,
          );
        } else {
          callbacks.removeWall(wall.id);
        }
        // If the server rejects the removal, the wall can be erased again.
        setTimeout(() => this.erasingWalls.delete(wall.id), 2500);
      }
      this.draw();
      return;
    }

    for (const { id } of this.strokesToErase(p)) {
      this.strokes.erase(id);
    }
    this.draw();
  }

  /** The pointer left the canvas: nothing is highlighted any more. */
  leave(): void {
    this.pointerOnBoard = null;
    this.draw();
  }

  /** Another map is shown: the wall removals under way and the pointer's place are forgotten. */
  reset(): void {
    this.erasingWalls.clear();
    this.pointerOnBoard = null;
    this.draw();
  }

  private wallsToErase(p: Point): { wall: Wall; segment: Segment }[] {
    const walls = this.board.state()?.walls ?? [];
    return wallsToErase(
      walls,
      p,
      this.eraseRadius(),
      this.board.viewer.shiftHeld,
      this.erasingWalls,
    );
  }

  private strokesToErase(p: Point): Stroke[] {
    const strokes = this.board.state()?.strokes ?? [];
    return strokesToErase(strokes, p, this.eraseRadius(), this.board.viewer.isGm, (id) =>
      this.strokes.erasable(id),
    );
  }

  /** How far from the pointer, in board pixels, the erasers reach: a fixed distance on screen. */
  private eraseRadius(): number {
    return ERASE_RADIUS_PX / this.board.view.scale;
  }
}
