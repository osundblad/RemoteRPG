import { FederatedPointerEvent, Graphics } from 'pixi.js';
import type { Point } from '../../core/point';
import { addsToSelection } from '../selection-keys';
import { BoardContext } from './board-context';
import { gridSnap } from '../grid-snap';

/**
 * The selected items of a select tool dragged together (walls, drawings): a ghost of them follows the pointer, moved
 * by whole half squares as walls are drawn (with Alt freely), and when it is let go the board is told how far they
 * moved. A press that does not move is a click on the item pressed instead (see {@link end}). A subclass says which
 * items are selected, how their ghost looks, and what the board is told.
 */
export abstract class SelectionDrag<T extends { id: string }> {
  /** Where the drag began (board pixels), the item pressed and Shift, and how far the items are moved so far. */
  private drag: { start: Point; id: string; add: boolean; dx: number; dy: number } | null = null;

  constructor(
    protected readonly board: BoardContext,
    private readonly preview: Graphics,
  ) {}

  /** The items selected, which a drag moves. */
  protected abstract selected(): readonly T[];

  /** Draws the ghost of the selected items, moved by (dx, dy). */
  protected abstract drawGhost(g: Graphics, items: readonly T[], dx: number, dy: number): void;

  /** Tells the board the items were moved by (dx, dy). */
  protected abstract moved(ids: string[], dx: number, dy: number): void;

  /** Tells the board the item was clicked (with Shift: {@code add}). */
  protected abstract clicked(id: string, add: boolean): void;

  /**
   * A press with the select tool on the item {@code id}: when it is one of those selected, a drag of them all, which
   * it starts; whether it did.
   */
  start(e: FederatedPointerEvent, id: string): boolean {
    if (!this.selected().some((item) => item.id === id)) {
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
    const dx = at.x - drag.start.x;
    const dy = at.y - drag.start.y;
    const moved = e.altKey ? { dx, dy } : gridSnap(this.board.viewer.gridShape).shift(dx, dy);
    drag.dx = moved.dx;
    drag.dy = moved.dy;
    const g = this.preview.clear();
    if (drag.dx || drag.dy) {
      this.drawGhost(g, this.selected(), drag.dx, drag.dy);
    }
    this.board.requestRender();
  }

  /**
   * The drag is let go: the items moved, if they did; else the press was a click on the item pressed (with Shift: to
   * take it away from those selected).
   */
  end(): void {
    const drag = this.drag;
    this.cancel();
    if (!drag) {
      return;
    }
    if (drag.dx || drag.dy) {
      this.moved(
        this.selected().map((item) => item.id),
        drag.dx,
        drag.dy,
      );
    } else {
      this.clicked(drag.id, drag.add);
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
