import { wallLines } from '../../core/walls';
import { Graphics } from 'pixi.js';
import { Wall } from '../../core/models';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { SelectionDrag } from './selection-drag';
import { WallLayer } from './wall-layer';

/** The selected walls dragged with the wall select tool (see {@link SelectionDrag}). Made by PixiBoard. */
export class WallDrag extends SelectionDrag<Wall> {
  constructor(
    board: BoardContext,
    preview: Graphics,
    private readonly walls: WallLayer,
  ) {
    super(board, preview);
  }

  protected selected(): readonly Wall[] {
    return this.walls.selectedWalls();
  }

  protected drawGhost(g: Graphics, walls: readonly Wall[], dx: number, dy: number): void {
    for (const wall of walls) {
      for (const { x1, y1, x2, y2 } of wallLines(wall)) {
        g.moveTo(x1 + dx, y1 + dy).lineTo(x2 + dx, y2 + dy);
      }
      g.stroke({
        width: this.walls.drawnWidth(wall),
        color: SELECTION_COLOR,
        alpha: 0.6,
        cap: 'round',
      });
    }
  }

  protected moved(ids: string[], dx: number, dy: number): void {
    this.board.callbacks.moveWalls(ids, dx, dy);
  }

  protected clicked(id: string, add: boolean): void {
    this.board.callbacks.selectWall(id, add);
  }
}
