import { Graphics, Point, PointData } from 'pixi.js';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { wallsTouching } from './hit-tests';
import { ObjectLayer } from './object-layer';
import { Press } from './ping-hold';

/**
 * The box the GM draws with Shift+drag on the board to select the objects it touches (with Ctrl/Cmd, along with those
 * already selected), or with the wall select tool to select the walls, doors and windows it touches (with Shift, along
 * with those already selected). Held still, the press is a ping or a click instead: the box only shows once it has
 * grown.
 */
export class BoxSelect {
  /** The box as drawn, in board pixels; it catches no presses. */
  readonly layer = new Graphics();
  /**
   * Where it began (board pixels), whether it has grown yet, and whether to add to those selected; for walls, what a
   * press held still does instead (a click on one wall).
   */
  private box: {
    start: Point;
    end: Point;
    grown: boolean;
    add: boolean;
    wallClick: (() => void) | null;
  } | null = null;

  constructor(
    private readonly board: BoardContext,
    private readonly objects: ObjectLayer,
  ) {
    this.layer.eventMode = 'none';
  }

  /** A Shift press on the empty board: a box, once it moves. */
  start(press: Press): void {
    const start = this.board.view.toBoard(press.global);
    this.box = {
      start,
      end: start,
      grown: false,
      add: press.ctrlKey || press.metaKey,
      wallClick: null,
    };
  }

  /**
   * A press with the wall select tool: a box of walls once it moves, with Shift added to those selected; held still,
   * {@code click} (on the wall there) is done instead.
   */
  startWalls(press: Press, click: () => void): void {
    const start = this.board.view.toBoard(press.global);
    this.box = { start, end: start, grown: false, add: press.shiftKey, wallClick: click };
  }

  /** The box follows the pointer, once it has clearly moved. */
  grow(pointer: Point): void {
    const box = this.box;
    if (!box) {
      return;
    }
    box.end = this.board.view.toBoard(pointer);
    box.grown = true;
    const unit = 1 / this.board.view.scale;
    const { left, top, right, bottom } = boxRect(box.start, box.end);
    this.layer
      .clear()
      .rect(left, top, right - left, bottom - top)
      .fill({ color: SELECTION_COLOR, alpha: 0.08 })
      .stroke({ width: 1.5 * unit, color: SELECTION_COLOR });
    this.board.requestRender();
  }

  /**
   * The box is let go: the objects it touches are selected (with Ctrl/Cmd, along with those already). One that never
   * grew was a Shift+click: on the empty board it clears the selection, as a click does; on a locked object
   * ({@code onLocked}) it leaves that to the object.
   */
  end(onLocked: boolean): void {
    const box = this.box;
    this.cancel();
    if (!box) {
      return;
    }
    if (box.wallClick) {
      if (box.grown) {
        const walls = wallsTouching(this.board.state()?.walls ?? [], boxRect(box.start, box.end));
        this.board.callbacks.selectWalls(
          walls.map((w) => w.id),
          box.add,
        );
      } else {
        box.wallClick();
      }
    } else if (box.grown) {
      this.board.callbacks.selectObjects(
        this.objects.idsTouching(boxRect(box.start, box.end)),
        box.add,
      );
    } else if (!onLocked && !box.add) {
      this.board.callbacks.selectToken(null);
    }
  }

  /** No box any more, drawn or not. */
  cancel(): void {
    this.box = null;
    this.layer.clear();
  }
}

/** The rectangle between two corners, whichever way it was drawn. */
/** The rectangle between two corners, whichever way it was drawn. */
export function boxRect(
  a: PointData,
  b: PointData,
): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  };
}
