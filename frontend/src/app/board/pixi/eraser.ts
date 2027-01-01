import { wallLines, wallStretch } from '../../core/walls';
import { Graphics, Point, StrokeStyle } from 'pixi.js';
import { Stroke, Wall } from '../../core/models';
import { wallWidth } from './wall-shapes';
import { parseColor } from '../color';
import { cutPolyline, mergeSpans, Segment, Span, wallSpans, wallSteps } from '../geometry';
import type { BoardContext } from './board-context';
import { mayErase, strokesToErase, wallsToErase } from './hit-tests';
import { PING_HOLD_SLOP_PX } from './ping-hold';
import type { BoardPoint } from '../distances';
import { gridSnap } from '../grid-snap';
import { WALL_SNAP } from './segment-points';
import { paintStroke, StrokeLayer } from './stroke-layer';
import { EraserTool, isEraser, isWallEraser, otherEraser } from './tools';

/** How far from the pointer, in screen pixels, the drawing and wall erasers reach. */
const ERASE_RADIUS_PX = 8;
/** How strongly drawings and whole walls are marked: see-through, whatever color the user chose. */
const HIGHLIGHT_ALPHA = 0.55;
/** The parts of walls a drag takes, marked over the stretch a click takes. A dark edge shows them on light maps. */
const PART_HIGHLIGHT_ALPHA = 0.9;
const PART_EDGE_COLOR = 0x000000;
const PART_EDGE_ALPHA = 0.6;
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

/** A press of the wall part eraser: a click until it has clearly moved, then a sweep over parts of walls. */
interface WallSweep {
  /** Where it was pressed. */
  start: BoardPoint;
  /** How far it reaches, in board pixels, as it was when it was pressed. */
  radius: number;
  /** Where it went last, once it is a sweep; null while it is still a click. */
  last: number[] | null;
  /** Alt was held when the pointer last moved. */
  alt: boolean;
  /** What it went over of each wall, by id. */
  spans: Map<string, Span[]>;
}

/**
 * The drawing erasers and the wall erasers (of whole ones, and of parts of them): what they take where the pointer
 * passes, and the highlight that shows beforehand what they would take, with a ring for their reach standing in for
 * the cursor. Shift swaps the eraser in hand for the other one of its pair; which one it is is settled by the press.
 */
export class Eraser {
  /** What the eraser would take: drawings and walls under the pointer, whole or parts of them, or parts gone over. */
  readonly highlight = new Graphics();
  /** Where the pointer last was on the board, for drawing the highlight; null once it has left the canvas. */
  pointerOnBoard: Point | null = null;
  /** Alt is held, so far as known: the wall part eraser marks whole half squares. */
  private altHeld = false;
  /** Walls asked to be removed and not yet gone, so an erase drag does not ask the server twice. */
  private readonly erasingWalls = new Set<string>();
  /** The sweep over parts of drawings under way, if any: shown at once, and sent when it ends. */
  private sweep: Sweep | null = null;
  /** The press of the wall part eraser under way, if any: marked as it goes, and sent when it ends. */
  private wallSweep: WallSweep | null = null;
  /** The eraser as it was pressed, until it is let go. */
  private pressed: EraserTool | null = null;
  /** The eraser last told to be in effect. */
  private told: EraserTool | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly strokes: StrokeLayer,
  ) {
    // Under the interactive stage every visible shape catches the pointer; this only draws.
    this.highlight.eventMode = 'none';
  }

  /** The eraser in effect, if this user may use it: the one pressed, or the one in hand, with Shift the other one. */
  active(): EraserTool | null {
    if (this.pressed) {
      return this.pressed;
    }
    const { tool, canDraw, isGm, shiftHeld } = this.board.viewer;
    if (!isEraser(tool) || !(isWallEraser(tool) ? isGm : canDraw)) {
      return null;
    }
    return shiftHeld ? otherEraser(tool) : tool;
  }

  /** Marks what the eraser would take at the pointer, and rings the pointer with the eraser's reach. */
  draw(): void {
    const g = this.highlight.clear();
    this.board.requestRender();
    const p = this.pointerOnBoard;
    const eraser = this.active();
    if (eraser !== this.told) {
      this.told = eraser;
      this.board.callbacks.eraserChanged(eraser);
    }
    if (!p || !eraser) {
      return;
    }
    const scale = this.board.view.scale;
    if (isWallEraser(eraser)) {
      this.highlightWalls(eraser, p);
    } else if (eraser === 'part-eraser') {
      this.highlightParts(p);
    } else {
      for (const stroke of this.strokesToErase(p)) {
        paintStroke(g, this.drawingHighlight(), stroke.width + 6 / scale, stroke.points);
      }
    }
    const radius = this.eraseRadius();
    g.circle(p.x, p.y, radius).stroke({ width: 3 / scale, color: 0x000000, alpha: 0.5 });
    g.circle(p.x, p.y, radius).stroke({ width: 1.5 / scale, color: 0xffffff });
  }

  /**
   * The eraser was pressed at {@code p}, with Alt held or not: with a part eraser a sweep begins (of walls: once the
   * pointer has clearly moved), with the others whatever is there goes.
   */
  press(p: BoardPoint, alt = false): void {
    this.finish();
    this.altHeld = alt;
    this.pressed = this.active();
    if (this.pressed === 'wall-part-eraser') {
      this.wallSweep = {
        start: { x: p.x, y: p.y },
        radius: this.eraseRadius(),
        last: null,
        alt,
        spans: new Map(),
      };
      this.draw();
    } else if (this.pressed === 'part-eraser') {
      const start: number[] = rounded(p);
      const sweep = { path: start, radius: this.eraseRadius(), touched: false };
      this.sweep = sweep;
      sweep.touched = this.strokes.cut(this.cuttable(), start, sweep.radius);
      this.draw();
    } else {
      this.eraseAt(p);
    }
  }

  /** The eraser was let go: the sweep over parts of drawings or walls, if one is under way, is sent. */
  finish(): void {
    const { sweep, wallSweep } = this;
    if (sweep) {
      if (this.pointerOnBoard) {
        this.extend(sweep, this.pointerOnBoard, 0);
      }
      this.send(sweep);
    } else if (wallSweep) {
      if (this.pointerOnBoard) {
        this.extendWalls(wallSweep, this.pointerOnBoard, 0, wallSweep.alt);
      }
      this.sendWalls(wallSweep);
    }
    this.release();
  }

  /** A second finger came down: the first one was no click of the wall part eraser. A sweep goes on to its end. */
  dropClick(): void {
    if (this.wallSweep && !this.wallSweep.last) {
      this.release();
    }
  }

  /** Nothing is pressed or swept any more. */
  private release(): void {
    this.sweep = null;
    this.wallSweep = null;
    this.pressed = null;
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

  /** Erases what the eraser in effect takes at {@code p} (board pixels), with Alt held or not. */
  eraseAt(p: BoardPoint, alt = false): void {
    if (this.sweep) {
      this.extend(this.sweep, p, this.sweep.radius / 4);
      this.draw();
      return;
    }
    if (this.wallSweep) {
      this.extendWalls(this.wallSweep, p, this.wallSweep.radius / 4, alt);
      this.draw();
      return;
    }
    const eraser = this.active();
    if (eraser === 'wall-eraser') {
      for (const { wall } of this.wallsToErase(p, false)) {
        this.erasing(wall.id);
        this.board.callbacks.removeWall(wall.id);
      }
      this.draw();
      return;
    }
    if (eraser !== 'eraser') {
      return; // parts go only in a press
    }

    for (const { id } of this.strokesToErase(p)) {
      this.strokes.erase(id);
    }
    this.draw();
  }

  /**
   * Alt was pressed or let go, or the pointer moved with it held or not. Returns whether that changed what is marked
   * where the pointer is.
   */
  setAlt(held: boolean): boolean {
    if (this.altHeld === held) {
      return false;
    }
    this.altHeld = held;
    if (!this.pointerOnBoard || this.wallSweep?.last || this.active() !== 'wall-part-eraser') {
      return false;
    }
    this.draw();
    return true;
  }

  /** The pointer left the canvas: nothing is highlighted any more. */
  leave(): void {
    this.pointerOnBoard = null;
    this.draw();
  }

  /** Another map is shown: the sweep and the wall removals under way and the pointer's place are forgotten. */
  reset(): void {
    this.erasingWalls.clear();
    this.pointerOnBoard = null;
    this.release();
  }

  /** The sweep goes on to {@code p}, if that is more than {@code step} (board pixels) from its last point. */
  private extend(sweep: Sweep, p: BoardPoint, step: number): void {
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

  /** The color drawings are marked in: the user's, see-through. */
  private drawingHighlight(): string {
    return this.board.viewer.eraseColors.whole + Math.round(HIGHLIGHT_ALPHA * 255).toString(16);
  }

  /** Marks the parts of drawings the eraser would take at {@code p}. */
  private highlightParts(p: BoardPoint): void {
    const highlight = this.drawingHighlight();
    const { color, alpha } = parseColor(highlight);
    const wider = 6 / this.board.view.scale;
    for (const stroke of this.cuttable()) {
      const width = stroke.width + wider;
      for (const part of this.strokes.partsOf(stroke)) {
        const cut = cutPolyline(part, [p.x, p.y], this.eraseRadius() + stroke.width / 2);
        for (const removed of cut?.removed ?? []) {
          if (removed.length === 2) {
            paintStroke(this.highlight, highlight, width, removed);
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

  /** The wall was asked to be erased; if the server rejects that, it can be erased again. */
  private erasing(wallId: string): void {
    this.erasingWalls.add(wallId);
    setTimeout(() => this.erasingWalls.delete(wallId), 2500);
  }

  /**
   * The wall press goes on to {@code p}: it becomes a sweep once that is clearly away from where it began, and a sweep
   * goes over more of the walls if it is more than {@code step} (board pixels) from its last point. With Alt, it takes
   * the half squares of a wall the pointer passes.
   */
  private extendWalls(sweep: WallSweep, p: BoardPoint, step: number, alt: boolean): void {
    const { start, radius } = sweep;
    sweep.alt = alt;
    if (!sweep.last) {
      const moved = Math.hypot(p.x - start.x, p.y - start.y) * this.board.view.scale;
      if (moved <= PING_HOLD_SLOP_PX) {
        return;
      }
      sweep.last = [start.x, start.y];
    }
    const [x, y] = sweep.last;
    if (Math.hypot(p.x - x, p.y - y) <= step) {
      return;
    }
    const path = [x, y, p.x, p.y];
    sweep.last = [p.x, p.y];
    for (const wall of this.plainWalls()) {
      const gone = spansAlong(wall, path, radius, alt, gridSnap(this.board.viewer.gridShape).step);
      if (gone.length) {
        const before = sweep.spans.get(wall.id) ?? [];
        sweep.spans.set(wall.id, mergeSpans([...before, ...gone]));
      }
    }
  }

  /** What the wall press was over goes: the parts a sweep went over, or with a click the stretch between crossings. */
  private sendWalls({ start, last, spans }: WallSweep): void {
    if (!last) {
      for (const { wall } of this.wallsToErase(start, true)) {
        this.erasing(wall.id);
        this.board.callbacks.eraseWallPiece(wall.id, ...rounded(start));
      }
      return;
    }
    const parts = this.plainWalls().flatMap(({ id }) => {
      const gone = spans.get(id);
      return gone ? [{ id, spans: gone }] : [];
    });
    if (parts.length) {
      parts.forEach(({ id }) => this.erasing(id));
      this.board.callbacks.eraseWallParts(parts);
    }
  }

  /** The walls that parts can be erased of: no doors or windows, and none being erased already. */
  private plainWalls(): Wall[] {
    const walls = this.board.state()?.walls ?? [];
    return walls.filter((w) => w.kind === 'WALL' && !this.erasingWalls.has(w.id));
  }

  /** What the sweep over walls went over so far. */
  private sweptWalls(): Segment[] {
    return this.plainWalls().flatMap((wall) =>
      (this.wallSweep?.spans.get(wall.id) ?? []).flatMap(([from, to]) =>
        wallStretch(wall, from, to),
      ),
    );
  }

  /**
   * Marks what a wall eraser would take at {@code p}. The part eraser marks what it went over, or before that the
   * stretch a click would take, and on it what a drag from there begins with.
   */
  private highlightWalls(eraser: EraserTool, p: BoardPoint): void {
    if (eraser === 'wall-eraser') {
      this.markWhole(this.wallsToErase(p, false).flatMap((w) => w.segments));
    } else if (this.wallSweep?.last) {
      this.markParts(this.sweptWalls());
    } else {
      const at = this.wallSweep?.start ?? p;
      this.markWhole(this.wallsToErase(at, true).flatMap((w) => w.segments));
      this.markParts(this.partsAt(at));
    }
  }

  /** Marks whole walls, or the stretches of them that a click takes. */
  private markWhole(segments: readonly Segment[]): void {
    this.markWalls(segments, {
      width: this.markWidth(),
      color: parseColor(this.board.viewer.eraseColors.whole).color,
      alpha: HIGHLIGHT_ALPHA,
      cap: 'round',
    });
  }

  /** Marks the parts of walls that a drag takes, cut off right where they end. */
  private markParts(segments: readonly Segment[]): void {
    const width = this.markWidth();
    this.markWalls(segments, {
      width: width + 4 / this.board.view.scale,
      color: PART_EDGE_COLOR,
      alpha: PART_EDGE_ALPHA,
      cap: 'butt',
    });
    this.markWalls(segments, {
      width,
      color: parseColor(this.board.viewer.eraseColors.part).color,
      alpha: PART_HIGHLIGHT_ALPHA,
      cap: 'butt',
    });
  }

  private markWalls(segments: readonly Segment[], style: StrokeStyle): void {
    if (!segments.length) {
      return;
    }
    for (const { x1, y1, x2, y2 } of segments) {
      this.highlight.moveTo(x1, y1).lineTo(x2, y2);
    }
    this.highlight.stroke(style);
  }

  /** How wide the marks on walls are: enough to cover a door, and at least 10 screen pixels when zoomed out. */
  private markWidth(): number {
    return Math.max(this.board.viewer.doorThickness + 4, 10 / this.board.view.scale);
  }

  /** The parts of walls that a drag from {@code p} begins with. */
  private partsAt(p: BoardPoint): Segment[] {
    const path = [p.x, p.y, p.x, p.y];
    return this.plainWalls().flatMap((wall) =>
      spansAlong(
        wall,
        path,
        this.eraseRadius(),
        this.altHeld,
        gridSnap(this.board.viewer.gridShape).step,
      ).flatMap(([from, to]) => wallStretch(wall, from, to)),
    );
  }

  private wallsToErase(
    p: BoardPoint,
    piece: boolean,
  ): { wall: Wall; segments: readonly Segment[] }[] {
    const walls = this.board.state()?.walls ?? [];
    const { mediumWallThickness: medium, thickWallThickness: thick } = this.board.viewer;
    // A plain wall is taken anywhere on it, however thick it is drawn.
    const halfWidth = (wall: Wall) =>
      wall.kind === 'WALL' ? wallWidth(wall.thickness, { medium, thick }) / 2 : 0;
    return wallsToErase(walls, p, this.eraseRadius(), piece, this.erasingWalls, halfWidth);
  }

  private strokesToErase(p: BoardPoint): Stroke[] {
    const strokes = this.board.state()?.strokes ?? [];
    return strokesToErase(strokes, p, this.eraseRadius(), this.board.viewer.isGm, (id) =>
      this.strokes.erasable(id),
    );
  }

  /** How far from the pointer, in board pixels, the erasers reach: a fixed distance on screen as they are pressed. */
  private eraseRadius(): number {
    const { radius } = this.sweep ?? this.wallSweep ?? {};
    return radius ?? ERASE_RADIUS_PX / this.board.view.scale;
  }
}

/**
 * What the part eraser takes of a wall along a step of its path: what is in reach, or with Alt whole half squares (on a
 * hex map, whole halves of a hex's side); as parts of its whole length, along its bends.
 */
function spansAlong(
  wall: Wall,
  path: readonly number[],
  reach: number,
  alt: boolean,
  step: number = WALL_SNAP,
): Span[] {
  const ofLine = (line: Segment): Span[] => {
    if (!alt) {
      return wallSpans(line, path, reach);
    }
    const steps = wallSteps(line, path, reach, step);
    return steps ? [steps] : [];
  };
  const lines = wallLines(wall);
  if (lines.length === 1) {
    return ofLine(wall);
  }
  const lengths = lines.map((l) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1));
  const whole = lengths.reduce((sum, length) => sum + length, 0);
  let start = 0;
  const spans = lines.flatMap((line, i) => {
    const before = start;
    start += lengths[i];
    // The last line ends at 1 exactly, which the server takes no more than
    const along = (t: number) => Math.min(1, (before + t * lengths[i]) / whole);
    return ofLine(line).map(([from, to]): Span => [along(from), along(to)]);
  });
  return mergeSpans(spans.filter(([from, to]) => from < to));
}

/** The point as it is sent: x and y, to two decimals. */
function rounded(p: BoardPoint): [number, number] {
  return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
}
