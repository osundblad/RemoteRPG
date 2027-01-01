import { FederatedPointerEvent, Graphics } from 'pixi.js';
import type { Wall } from '../../core/models';
import type { Point } from '../../core/point';
import { straightWalls } from '../../core/walls';
import {
  Anchor,
  finishedLine,
  lengthOf,
  looseEnds,
  nearestOn,
  wallsOfLine,
} from '../freehand-line';
import { BoardContext, GRID_SIZE } from './board-context';
import { CATCH_REACH, drawSnapRing, LINE_END_SNAP_PX, nearestLineEnd } from './segment-points';
import { openingEnds, strokeWallRun, wallWidth } from './wall-shapes';

/** How far the pointer moves, in screen pixels, before the line goes on there. */
const STEP_PX = 2;
/** A line shorter than this, in screen pixels, is a slip of the hand. */
const MIN_LENGTH_PX = 12;
/** How far the finished wall may be from what was drawn: this on the board, or on the screen where that is more. */
const TOLERANCE = GRID_SIZE / 35;
const TOLERANCE_PX = 1;
/** And never more than this on the board, however far out the view is zoomed. */
const MAX_TOLERANCE = GRID_SIZE / 10;
/**
 * How near its own start a line closes, at most, in board pixels: half a square. Farther than it catches on a wall, as it
 * can hardly be meant to end beside its start, and a whole cave is drawn with the map small on the screen.
 */
const CLOSING_REACH = GRID_SIZE / 2;
/** How long a wall let go of is shown, at most, while the server's has not come. */
const ANSWER_MS = 3000;

/**
 * The freehand wall tool: a wall drawn as the pen draws, pressed, dragged and let go of, which becomes one wall of a few
 * straight lines (see {@link finishedLine}). Nothing of it is on the grid. Only its ends catch, each on the end of a wall
 * nearby or anywhere along one, and the last on the line's own start, which closes it; Alt leaves them where they are.
 * While the tool is in hand, small rings mark the ends of walls that are on no other, where a room is not closed.
 */
export class FreehandTool {
  /** What the tool shows: the wall being drawn, what an end catches on, and the loose ends. */
  readonly layer = new Graphics({ eventMode: 'none' });
  /** The line under way, as drawn; null when there is none. */
  private stroke: Point[] | null = null;
  private start: Anchor | null = null;
  /** Whether the line has been away from its start, so that it can come back to it. */
  private left = false;
  /** Where the pointer was last, and what an end let go of there catches on. */
  private pointer: Point | null = null;
  private caught: Anchor | null = null;
  private free = false;
  /** The walls let go of, shown until the server's come: those the board had then, and the timer that drops them. */
  private sent: { lines: number[][]; before: readonly Wall[]; timer: number } | null = null;
  private loose: { walls: readonly Wall[]; ends: readonly Point[] } | null = null;

  constructor(private readonly board: BoardContext) {}

  /** A press: the line starts there, or on the wall it catches on. */
  press(e: FederatedPointerEvent): void {
    this.stroke = null;
    this.aim(e);
    this.start = this.caught;
    this.stroke = [this.pointer!];
    this.left = false;
    this.caught = null;
    this.draw();
  }

  /** The pointer moved: the line under way follows it; else what a line started there would catch on is ringed. */
  follow(e: FederatedPointerEvent): void {
    this.aim(e);
    const { stroke } = this;
    if (stroke) {
      const p = this.pointer!;
      const last = stroke[stroke.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= STEP_PX / this.board.view.scale) {
        stroke.push(p);
      }
    }
    this.draw();
  }

  /** Let go of: the line becomes a wall, unless it is too short to be meant. */
  finish(): void {
    const { stroke } = this;
    this.stroke = null;
    if (stroke) {
      const { scale } = this.board.view;
      const tolerance = Math.min(MAX_TOLERANCE, Math.max(TOLERANCE, TOLERANCE_PX / scale));
      const line = finishedLine(stroke, this.start, this.caught, tolerance);
      if (lengthOf(line) >= MIN_LENGTH_PX / scale) {
        const before = this.walls();
        const walls = wallsOfLine(line, before);
        if (walls.length) {
          this.dropSent();
          const lines = walls.map((w) => [w.x1, w.y1, ...(w.bends ?? []), w.x2, w.y2]);
          this.sent = { lines, before, timer: window.setTimeout(() => this.dropSent(), ANSWER_MS) };
          this.board.callbacks.addWalls('WALL', walls);
        }
      }
    }
    this.start = null;
    this.caught = null;
    this.draw();
  }

  /** Drops the line under way, making no wall. Whether there was one. */
  cancel(): boolean {
    const drawing = this.stroke !== null;
    this.stroke = null;
    this.start = null;
    this.caught = null;
    this.draw();
    return drawing;
  }

  /** Alt pressed or let go of, without the pointer moving. */
  altChanged(alt: boolean): void {
    if (this.pointer && this.active()) {
      this.free = alt;
      this.caught = this.catches(this.pointer);
      this.draw();
    }
  }

  /** The pointer left the board. */
  leave(): void {
    if (!this.stroke) {
      this.pointer = null;
      this.caught = null;
      this.draw();
    }
  }

  /** Another map is shown: nothing of this one is kept. */
  reset(): void {
    this.dropSent();
    this.loose = null;
    this.pointer = null;
    this.cancel();
  }

  /** The board's walls may have changed: those let go of are shown as the server has them, once it has. */
  sync(): void {
    if (this.sent && this.walls() !== this.sent.before) {
      this.dropSent();
    }
    this.draw();
  }

  /** Draws all the tool shows, at its size on the screen; nothing but a wall just let go of with another tool in hand. */
  draw(): void {
    const { layer, board } = this;
    const unit = 1 / board.view.scale;
    layer.clear();
    this.sent?.lines.forEach((line) => this.drawWall(line));
    if (this.active()) {
      for (const { x, y } of this.looseEnds()) {
        layer.circle(x, y, 4 * unit).stroke({ width: 3.5 * unit, color: 0x000000, alpha: 0.6 });
        layer.circle(x, y, 4 * unit).stroke({ width: 1.5 * unit, color: 0xffffff });
      }
      if (this.stroke) {
        const from = this.start ? [this.start.point] : [];
        const to = this.caught ? [this.caught.point] : [];
        this.drawWall([...from, ...this.stroke, ...to].flatMap((p) => [p.x, p.y]));
      }
      drawSnapRing(layer, this.caught?.point ?? null, unit);
    }
    board.requestRender();
  }

  private active(): boolean {
    return this.board.viewer.tool === 'freehand-wall' && this.board.viewer.isGm;
  }

  private walls(): readonly Wall[] {
    return this.board.state()?.walls ?? [];
  }

  private aim(e: FederatedPointerEvent): void {
    const { view } = this.board;
    const p = view.toBoard(e.global);
    this.pointer = { x: view.clampX(p.x), y: view.clampY(p.y) };
    this.free = e.altKey;
    const start = this.stroke && (this.start?.point ?? this.stroke[0]);
    if (start && Math.hypot(p.x - start.x, p.y - start.y) > 2 * this.reach(CLOSING_REACH)) {
      this.left = true;
    }
    this.caught = this.catches(this.pointer);
  }

  /** How near an end catches, in board pixels: 12 on the screen, and at most {@code most}. */
  private reach(most = CATCH_REACH): number {
    return Math.min(LINE_END_SNAP_PX / this.board.view.scale, most);
  }

  /** What an end at {@code p} catches on: the nearest wall's end or the line's own start, else the nearest wall. */
  private catches(p: Point): Anchor | null {
    const own = this.stroke && (this.start?.point ?? this.stroke[0]);
    if (this.free || (own && !this.left)) {
      return null;
    }
    const walls = this.walls();
    const reach = this.reach();
    const end = nearestLineEnd('wall', { walls, strokes: [] }, p, reach, null);
    const closing = this.reach(CLOSING_REACH);
    const ownAway = own ? Math.hypot(own.x - p.x, own.y - p.y) : Infinity;
    if (own && ownAway <= closing && (!end || ownAway <= Math.hypot(end.x - p.x, end.y - p.y))) {
      return { point: own, along: false, reach: closing };
    }
    if (end) {
      return { point: end, along: false, reach };
    }
    let nearest: Anchor | null = null;
    let away = reach;
    for (const w of straightWalls(walls)) {
      const point = nearestOn({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }, p);
      const d = Math.hypot(point.x - p.x, point.y - p.y);
      if (d <= away) {
        nearest = { point, along: true, reach };
        away = d;
      }
    }
    return nearest;
  }

  private looseEnds(): readonly Point[] {
    const walls = this.walls();
    if (this.loose?.walls !== walls) {
      this.loose = { walls, ends: looseEnds(walls) };
    }
    return this.loose.ends;
  }

  private drawWall(points: readonly number[]): void {
    if (points.length < 4) {
      return;
    }
    const { wallThickness, mediumWallThickness, thickWallThickness, wallColor, wallCap } =
      this.board.viewer;
    const width = wallWidth(wallThickness, {
      medium: mediumWallThickness,
      thick: thickWallThickness,
    });
    const style = { width, color: wallColor, alpha: 0.8 };
    strokeWallRun(this.layer, points, style, wallCap, openingEnds(this.walls()));
  }

  private dropSent(): void {
    if (this.sent) {
      clearTimeout(this.sent.timer);
      this.sent = null;
      this.draw();
    }
  }
}
