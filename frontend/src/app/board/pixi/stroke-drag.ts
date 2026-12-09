import { Graphics } from 'pixi.js';
import { Stroke } from '../../core/models';
import { BoardContext, SELECTION_COLOR } from './board-context';
import { SelectionDrag } from './selection-drag';
import { StrokeLayer } from './stroke-layer';

/**
 * The selected drawings dragged with the line select tool, as the wall select tool drags walls (see
 * {@link SelectionDrag}). Made by PixiBoard.
 */
export class StrokeDrag extends SelectionDrag<Stroke> {
  constructor(
    board: BoardContext,
    preview: Graphics,
    private readonly strokes: StrokeLayer,
  ) {
    super(board, preview);
  }

  protected selected(): readonly Stroke[] {
    return this.strokes.selectedStrokes();
  }

  protected drawGhost(g: Graphics, strokes: readonly Stroke[], dx: number, dy: number): void {
    const ghost = { color: SELECTION_COLOR, alpha: 0.6 };
    for (const { points, width } of strokes) {
      if (points.length === 2) {
        g.circle(points[0] + dx, points[1] + dy, width / 2).fill(ghost);
        continue;
      }
      g.moveTo(points[0] + dx, points[1] + dy);
      for (let i = 2; i + 1 < points.length; i += 2) {
        g.lineTo(points[i] + dx, points[i + 1] + dy);
      }
      g.stroke({ ...ghost, width, cap: 'round', join: 'round' });
    }
  }

  protected moved(ids: string[], dx: number, dy: number): void {
    this.board.callbacks.moveStrokes(ids, dx, dy);
  }

  protected clicked(id: string, add: boolean): void {
    this.board.callbacks.selectStroke(id, add);
  }
}
