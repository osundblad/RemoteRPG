import { FederatedPointerEvent, Graphics } from 'pixi.js';
import { Point2 } from '../pinch';
import { addsToSelection } from '../selection-keys';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { WALL_SNAP } from './segment-points';
import { StrokeLayer } from './stroke-layer';

/**
 * The selected drawings dragged with the line select tool, as the wall select tool drags walls: a ghost of them follows
 * the pointer, moved by whole half squares (with Alt freely), and when it is let go the board is told how far they
 * moved. A press that does not move is a click on the drawing pressed instead (see {@link end}). Made by PixiBoard.
 */
export class StrokeDrag {
  /** Where the drag began (board pixels), the drawing pressed and Shift, and how far they are moved so far. */
  private drag: { start: Point2; id: string; add: boolean; dx: number; dy: number } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly preview: Graphics,
    private readonly strokes: StrokeLayer,
  ) {}

  /**
   * A press with the line select tool on the drawing {@code id}: when it is one of those selected, a drag of them all,
   * which it starts; whether it did.
   */
  start(e: FederatedPointerEvent, id: string): boolean {
    if (!this.strokes.selectedStrokes().some((s) => s.id === id)) {
      return false;
    }
    this.drag = {
      start: this.board.view.toBoard(e.global),
      id,
      add: addsToSelection(e),
      dx: 0,
      dy: 0,
    };
    return true;
  }

  /** The pointer moved: the ghost follows it, by half squares unless Alt is held. */
  follow(e: FederatedPointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const at = this.board.view.toBoard(e.global);
    const snap = (d: number) => (e.altKey ? d : Math.round(d / WALL_SNAP) * WALL_SNAP);
    drag.dx = snap(at.x - drag.start.x);
    drag.dy = snap(at.y - drag.start.y);
    const g = this.preview.clear();
    if (drag.dx || drag.dy) {
      const ghost = { color: SELECTION_COLOR, alpha: 0.6 };
      for (const { points, width } of this.strokes.selectedStrokes()) {
        if (points.length === 2) {
          g.circle(points[0] + drag.dx, points[1] + drag.dy, width / 2).fill(ghost);
          continue;
        }
        g.moveTo(points[0] + drag.dx, points[1] + drag.dy);
        for (let i = 2; i + 1 < points.length; i += 2) {
          g.lineTo(points[i] + drag.dx, points[i + 1] + drag.dy);
        }
        g.stroke({ ...ghost, width, cap: 'round', join: 'round' });
      }
    }
    this.board.requestRender();
  }

  /**
   * The drag is let go: the drawings moved, if they did; else the press was a click on the drawing pressed (with
   * Shift: to take it away from those selected).
   */
  end(): void {
    const drag = this.drag;
    this.cancel();
    if (!drag) {
      return;
    }
    if (drag.dx || drag.dy) {
      this.board.callbacks.moveStrokes(
        this.strokes.selectedStrokes().map((s) => s.id),
        drag.dx,
        drag.dy,
      );
    } else {
      this.board.callbacks.selectStroke(drag.id, drag.add);
    }
  }

  /** No drag any more: the ghost goes, and nothing is moved. */
  cancel(): void {
    if (this.drag) {
      this.drag = null;
      this.preview.clear();
      this.board.requestRender();
    }
  }
}
