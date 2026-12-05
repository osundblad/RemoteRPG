import { FederatedPointerEvent, Graphics } from 'pixi.js';
import { Point2 } from '../pinch';
import { addsToSelection } from '../selection-keys';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { WALL_SNAP } from './segment-points';
import { WallLayer } from './wall-layer';

/**
 * The selected walls dragged with the wall select tool: a ghost of them follows the pointer, moved by whole half
 * squares as walls are drawn (with Alt freely), and when it is let go the board is told how far they moved. A press
 * that does not move is a click on the wall pressed instead (see {@link end}). Made by PixiBoard.
 */
export class WallDrag {
  /** Where the drag began (board pixels), the wall pressed and Shift, and how far the walls are moved so far. */
  private drag: { start: Point2; id: string; add: boolean; dx: number; dy: number } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly preview: Graphics,
    private readonly walls: WallLayer,
  ) {}

  /**
   * A press with the wall select tool on the wall {@code id}: when it is one of those selected, a drag of them all,
   * which it starts; whether it did.
   */
  start(e: FederatedPointerEvent, id: string): boolean {
    if (!this.walls.selectedWalls().some((w) => w.id === id)) {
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
      for (const wall of this.walls.selectedWalls()) {
        g.moveTo(wall.x1 + drag.dx, wall.y1 + drag.dy)
          .lineTo(wall.x2 + drag.dx, wall.y2 + drag.dy)
          .stroke({
            width: this.walls.drawnWidth(wall),
            color: SELECTION_COLOR,
            alpha: 0.6,
            cap: 'round',
          });
      }
    }
    this.board.requestRender();
  }

  /**
   * The drag is let go: the walls moved, if they did; else the press was a click on the wall pressed (with Shift: to
   * take it away from those selected).
   */
  end(): void {
    const drag = this.drag;
    this.cancel();
    if (!drag) {
      return;
    }
    if (drag.dx || drag.dy) {
      this.board.callbacks.moveWalls(
        this.walls.selectedWalls().map((w) => w.id),
        drag.dx,
        drag.dy,
      );
    } else {
      this.board.callbacks.selectWall(drag.id, drag.add);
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
