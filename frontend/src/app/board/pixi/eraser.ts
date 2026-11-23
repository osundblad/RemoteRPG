import { Graphics, Point } from 'pixi.js';
import { Stroke, Wall } from '../../core/models';
import { cutPolyline, parseColor, Segment } from '../geometry';
import { Point2 } from '../pinch';
import type { BoardContext } from './board-context';
import { mayErase, strokesToErase, wallsToErase } from './hit-tests';
import { paintStroke, StrokeLayer } from './stroke-layer';

/** How far from the pointer, in screen pixels, the drawing and wall erasers reach. */
const ERASE_RADIUS_PX = 8;
const ERASE_HIGHLIGHT_COLOR = 0xff4d4d;
/** The drawings' highlight: the same color, see-through. */
const DRAWING_HIGHLIGHT = '#ff4d4d8c';
/** A sweep that erases parts of drawings is sent in pieces of at most this many points (the server takes 256). */
const MAX_SWEEP_POINTS = 256;

/** A sweep of the eraser over parts of drawings, under way. */
interface Sweep {
  /** Where it went since it was last sent: x and y of each point in turn, in board pixels. */
  path: number[];
  /** How far it reaches, in board pixels, as it was when the sweep began. */
  radius: number;
  /** Whether it touched anything since it was last sent. */
  touched: boolean;
}

/**
 * The drawing erasers (of whole drawings, and of parts of them) and the wall eraser: what they take where the pointer passes, and the highlight that shows
 * beforehand what they would take, with a ring for their reach standing in for the cursor.
 */
export class Eraser {
  /** What the eraser would take under the pointer: drawings, whole walls, or with Shift the stretch between crossings. */
  readonly highlight = new Graphics();
  /** Where the pointer last was on the board, for drawing the highlight; null once it has left the canvas. */
  pointerOnBoard: Point | null = null;
  /** Walls asked to be removed and not yet gone, so an erase drag does not ask the server twice. */
  private readonly erasingWalls = new Set<string>();
  /** The sweep over parts of drawings under way, if any: shown at once, and sent when it ends. */
  private sweep: Sweep | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly strokes: StrokeLayer,
  ) {
    // Under the interactive stage every visible shape catches the pointer; this only draws.
    this.highlight.eventMode = 'none';
  }

  /** The eraser in hand, if this user may use it. */
  active(): 'eraser' | 'part-eraser' | 'wall-eraser' | null {
    const { tool, canDraw, isGm } = this.board.viewer;
    if ((tool === 'eraser' || tool === 'part-eraser') && canDraw) {
      return tool;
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
    } else if (this.sweep || this.erasesParts()) {
      this.highlightParts(p);
    } else {
      for (const stroke of this.strokesToErase(p)) {
        paintStroke(g, DRAWING_HIGHLIGHT, stroke.width + 6 / scale, stroke.points);
      }
    }
    const radius = this.eraseRadius();
    g.circle(p.x, p.y, radius).stroke({ width: 3 / scale, color: 0x000000, alpha: 0.5 });
    g.circle(p.x, p.y, radius).stroke({ width: 1.5 / scale, color: 0xffffff });
  }

  /** The eraser was pressed at {@code p}: with the part eraser, or Shift, a sweep over parts of drawings begins. */
  press(p: Point2): void {
    this.finish();
    if (this.erasesParts()) {
      const start = rounded(p);
      const sweep = { path: start, radius: this.eraseRadius(), touched: false };
      this.sweep = sweep;
      sweep.touched = this.strokes.cut(this.cuttable(), start, sweep.radius);
      this.draw();
    } else {
      this.eraseAt(p);
    }
  }

  /** The eraser was let go: the sweep over parts of drawings, if one is under way, is sent. */
  finish(): void {
    const sweep = this.sweep;
    if (!sweep) {
      return;
    }
    if (this.pointerOnBoard) {
      this.extend(sweep, this.pointerOnBoard, 0);
    }
    this.send(sweep);
    this.sweep = null;
    this.draw();
  }

  /** The board's drawings changed: those that came during a sweep are cut by it too. */
  strokesChanged(): void {
    const sweep = this.sweep;
    if (sweep && this.strokes.cut(this.cuttable(), sweep.path, sweep.radius)) {
      sweep.touched = true;
    }
    this.draw();
  }

  /** Erases what the eraser in hand takes at {@code p} (board pixels). */
  eraseAt(p: Point2): void {
    const { viewer, callbacks } = this.board;
    if (this.sweep) {
      this.extend(this.sweep, p, this.sweep.radius / 4);
      this.draw();
      return;
    }
    if (viewer.tool === 'part-eraser') {
      return; // only in a sweep
    }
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

  /** Another map is shown: the sweep and the wall removals under way and the pointer's place are forgotten. */
  reset(): void {
    this.erasingWalls.clear();
    this.sweep = null;
    this.pointerOnBoard = null;
    this.draw();
  }

  /** Whether the eraser in hand takes parts of drawings rather than whole ones. */
  private erasesParts(): boolean {
    const eraser = this.active();
    return eraser === 'part-eraser' || (eraser === 'eraser' && this.board.viewer.shiftHeld);
  }

  /** The sweep goes on to {@code p}, if that is more than {@code step} (board pixels) from its last point. */
  private extend(sweep: Sweep, p: Point2, step: number): void {
    const { path, radius } = sweep;
    const last = path.slice(-2);
    const next = rounded(p);
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) <= step) {
      return;
    }
    path.push(...next);
    if (this.strokes.cut(this.cuttable(), [...last, ...next], radius)) {
      sweep.touched = true;
    }
    if (path.length / 2 >= MAX_SWEEP_POINTS) {
      this.send(sweep);
      sweep.path = next;
      sweep.touched = false;
    }
  }

  private send(sweep: Sweep): void {
    if (sweep.touched) {
      this.board.callbacks.eraseAlong(sweep.path, sweep.radius);
      this.strokes.awaitCuts();
    }
  }

  /** The drawings the part eraser may take parts of. */
  private cuttable(): Stroke[] {
    const strokes = this.board.state()?.strokes ?? [];
    return strokes.filter(
      (s) => this.strokes.cuttable(s.id) && mayErase(s, this.board.viewer.isGm),
    );
  }

  /** Marks the parts of drawings the eraser would take at {@code p}. */
  private highlightParts(p: Point2): void {
    const { color, alpha } = parseColor(DRAWING_HIGHLIGHT);
    const wider = 6 / this.board.view.scale;
    for (const stroke of this.cuttable()) {
      const width = stroke.width + wider;
      for (const part of this.strokes.partsOf(stroke)) {
        const cut = cutPolyline(part, [p.x, p.y], this.eraseRadius() + stroke.width / 2);
        for (const removed of cut?.removed ?? []) {
          if (removed.length === 2) {
            paintStroke(this.highlight, DRAWING_HIGHLIGHT, width, removed);
          } else {
            // Not rounded: what is left ends in round ends of its own.
            this.highlight
              .moveTo(removed[0], removed[1])
              .lineTo(removed[2], removed[3])
              .stroke({ width, color, alpha, cap: 'butt' });
          }
        }
      }
    }
  }

  private wallsToErase(p: Point2): { wall: Wall; segment: Segment }[] {
    const walls = this.board.state()?.walls ?? [];
    return wallsToErase(
      walls,
      p,
      this.eraseRadius(),
      this.board.viewer.shiftHeld,
      this.erasingWalls,
    );
  }

  private strokesToErase(p: Point2): Stroke[] {
    const strokes = this.board.state()?.strokes ?? [];
    return strokesToErase(strokes, p, this.eraseRadius(), this.board.viewer.isGm, (id) =>
      this.strokes.erasable(id),
    );
  }

  /** How far from the pointer, in board pixels, the erasers reach: a fixed distance on screen as they are pressed. */
  private eraseRadius(): number {
    return this.sweep?.radius ?? ERASE_RADIUS_PX / this.board.view.scale;
  }
}

/** The point as it is sent: x and y, to two decimals. */
function rounded(p: Point2): number[] {
  return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
}
