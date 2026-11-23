import { Container, Graphics } from 'pixi.js';
import { Stroke } from '../../core/models';
import { cutPolyline, parseColor } from '../geometry';
import { Point2 } from '../pinch';
import type { RenderState } from './board-api';
import type { BoardContext } from './board-context';

/** A line drawn with the pen is sent in pieces of at most this many points. */
const MAX_STROKE_POINTS = 1800;

/** How long a change waits for the server before what it did here is taken back, in milliseconds. */
const ANSWER_MS = 2500;

/** Adds a drawing to {@code g}: a dot for a single point, else a line through the points, rounded at the joins. */
export function paintStroke(
  g: Graphics,
  colorHex: string,
  width: number,
  points: readonly number[],
): void {
  const { color, alpha } = parseColor(colorHex);
  if (points.length === 2) {
    g.circle(points[0], points[1], width / 2).fill({ color, alpha });
    return;
  }
  g.moveTo(points[0], points[1]);
  for (let i = 2; i + 1 < points.length; i += 2) {
    g.lineTo(points[i], points[i + 1]);
  }
  g.stroke({ width, color, alpha, cap: 'round', join: 'round' });
}

/**
 * The drawings on the board, and the line being drawn with the pen or a line tool: shown in the preview while it is
 * drawn, and once finished kept on screen until the server's copy arrives, so it does not flicker away.
 */
export class StrokeLayer {
  readonly layer = new Container();
  /** The drawings on the board, by id. */
  private readonly views = new Map<string, Graphics>();
  /** Lines finished here, shown until the server's copy of them arrives. */
  private readonly pending = new Set<Graphics>();
  /** Drawings asked to be erased and not yet gone; hidden meanwhile. */
  private readonly erasing = new Set<string>();
  /** What is left of drawings being erased in part, until the server's pieces of them arrive. */
  private readonly cuts = new Map<string, number[][]>();
  /** The line being drawn: x and y of each point in turn, in board pixels. */
  private drawing: number[] = [];

  /** @param preview where the line being drawn is shown, shared with the wall and line tools */
  constructor(
    private readonly board: BoardContext,
    private readonly preview: Graphics,
  ) {}

  /** Whether the eraser may take the drawing whole: it is on the board and not being erased already, even in part. */
  erasable(id: string): boolean {
    return this.cuttable(id) && !this.cuts.has(id);
  }

  /** Whether the eraser may take parts of the drawing: it is on the board and not being erased whole. */
  cuttable(id: string): boolean {
    return this.views.has(id) && !this.erasing.has(id);
  }

  /** The lines a drawing is shown as: itself, or what is left of it while it is being erased in part. */
  partsOf(stroke: Stroke): readonly (readonly number[])[] {
    return this.cuts.get(stroke.id) ?? [stroke.points];
  }

  /**
   * Shows the drawings without what lies within {@code radius} of the path; returns whether it touched any. The
   * server is not told: see {@link awaitCuts}.
   */
  cut(strokes: readonly Stroke[], path: readonly number[], radius: number): boolean {
    let touched = false;
    for (const stroke of strokes) {
      const reach = radius + stroke.width / 2;
      let changed = false;
      const left = this.partsOf(stroke).flatMap((part) => {
        const cut = cutPolyline(part, path, reach);
        changed ||= cut !== null;
        return cut ? cut.kept : [[...part]];
      });
      if (changed) {
        touched = true;
        this.cuts.set(stroke.id, left);
        this.paint(stroke);
      }
    }
    if (touched) {
      this.board.requestRender();
    }
    return touched;
  }

  /** The cuts made so far were sent: a drawing the server has not cut after a while is shown whole again. */
  awaitCuts(): void {
    const sent = [...this.cuts];
    setTimeout(() => {
      for (const [id, left] of sent) {
        if (this.cuts.get(id) === left) {
          this.restore(id);
        }
      }
    }, ANSWER_MS);
  }

  /** Shows everything whole that was cut here and not yet by the server: the sweep is given up. */
  dropCuts(): void {
    [...this.cuts.keys()].forEach((id) => this.restore(id));
  }

  sync(state: RenderState): void {
    const seen = new Set<string>();
    let added = false;
    for (const stroke of state.strokes) {
      seen.add(stroke.id);
      if (!this.views.has(stroke.id)) {
        const g = new Graphics();
        paintStroke(g, stroke.color, stroke.width, stroke.points);
        this.layer.addChild(g);
        this.views.set(stroke.id, g);
        added = true;
      }
    }
    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        view.destroy();
        this.views.delete(id);
        this.erasing.delete(id);
        this.cuts.delete(id);
      }
    }
    if (added) {
      // What is left of a drawing erased in part goes where the drawing was in the stack.
      state.strokes.forEach((stroke, i) => {
        const view = this.views.get(stroke.id)!;
        if (this.layer.children[i] !== view) {
          this.layer.setChildIndex(view, i);
        }
      });
      // The authoritative strokes have arrived; drop the local stand-ins.
      [...this.pending].forEach((g) => this.dropPending(g));
    }
  }

  /** The pen pressed at {@code p}: a line starts there. */
  start(p: Point2): void {
    this.drawing = [p.x, p.y];
    this.drawPreview();
  }

  /**
   * The pen moved to {@code p}: the line goes on there once it is a little away from the last point. A very long
   * line is sent in pieces, the next one going on from where the last one ended.
   */
  extend(p: Point2): void {
    const n = this.drawing.length;
    const minDistance = 2 / this.board.view.scale;
    if (Math.hypot(p.x - this.drawing[n - 2], p.y - this.drawing[n - 1]) >= minDistance) {
      this.drawing.push(p.x, p.y);
      this.drawPreview();
      if (this.drawing.length / 2 >= MAX_STROKE_POINTS) {
        this.finish();
        this.drawing = [p.x, p.y];
      }
    }
  }

  /** A straight line, drawn at once. */
  line(from: Point2, to: Point2): void {
    this.drawing = [from.x, from.y, to.x, to.y];
    this.drawPreview();
    this.finish();
  }

  /** Sends the line drawn, and keeps showing it until the server's copy arrives. */
  finish(): void {
    if (this.drawing.length >= 2) {
      this.board.callbacks.addStroke(this.drawing.map((v) => Math.round(v * 100) / 100));
      // Keep the preview on screen until the server echo arrives, so the line does not flicker away.
      const finished = this.preview.clone();
      this.layer.addChild(finished);
      this.pending.add(finished);
      setTimeout(() => this.dropPending(finished), 3000);
    }
    this.preview.clear();
    this.drawing = [];
    this.board.requestRender();
  }

  /** Drops the line being drawn, unsent. */
  cancel(): void {
    this.drawing = [];
    this.preview.clear();
  }

  /** Erases a drawing: hidden at once, and shown again should the server not take it away. */
  erase(id: string): void {
    this.erasing.add(id);
    this.views.get(id)!.visible = false;
    this.board.callbacks.eraseStroke(id);
    // If the server rejects the erase, bring the stroke back.
    setTimeout(() => {
      this.erasing.delete(id);
      const existing = this.views.get(id);
      if (existing && !existing.destroyed) {
        existing.visible = true;
        this.board.requestRender();
      }
    }, ANSWER_MS);
  }

  /** Another map is shown: the line being drawn, the stand-ins and the erases under way are dropped. */
  reset(): void {
    this.drawing = [];
    [...this.pending].forEach((g) => this.dropPending(g));
    this.erasing.clear();
    this.dropCuts();
  }

  /** Draws a drawing anew, as what is left of it. */
  private paint(stroke: Stroke): void {
    const view = this.views.get(stroke.id);
    if (view) {
      view.clear();
      for (const part of this.partsOf(stroke)) {
        paintStroke(view, stroke.color, stroke.width, part);
      }
    }
  }

  private restore(id: string): void {
    this.cuts.delete(id);
    const stroke = this.board.state()?.strokes.find((s) => s.id === id);
    if (stroke) {
      this.paint(stroke);
      this.board.requestRender();
    }
  }

  private drawPreview(): void {
    const { penColor, penWidth } = this.board.viewer;
    this.preview.clear();
    paintStroke(this.preview, penColor, penWidth, this.drawing);
    this.board.requestRender();
  }

  private dropPending(graphics: Graphics): void {
    if (this.pending.delete(graphics) && !graphics.destroyed) {
      graphics.destroy();
      this.board.requestRender();
    }
  }
}
