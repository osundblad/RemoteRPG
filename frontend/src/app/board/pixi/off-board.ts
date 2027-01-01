import { wallPoints } from '../../core/walls';
import type { BoardBox } from '../rect';
import { FogMask } from '../fog-mask';
import { listed } from '../../core/words';
import type { RenderState } from './board-api';

/** What a smaller board leaves past its edges that was on the board before, counted by kind. */
export interface LeftOff {
  pcs: number;
  npcs: number;
  objects: number;
  walls: number;
  floors: number;
  drawings: number;
  notes: number;
  /** Whether the PCs have explored some of the board that goes. */
  explored: boolean;
}

/**
 * What moving the board from {@code from} to {@code to} leaves off it, of what was on it: PCs/NPCs, notes and objects
 * by their middle, walls, floors and drawings when some point of them was on the board and some point is past the new
 * edge. Nothing of it moves or goes (see `MapService.fitBoardToPicture`), but the GM is told before.
 */
export function leftOff(
  state: Pick<RenderState, 'tokens' | 'notes' | 'objects' | 'walls' | 'strokes' | 'floors' | 'fog'>,
  from: BoardBox,
  to: BoardBox,
): LeftOff {
  const gone = (x: number, y: number): boolean => on(from, x, y) && !on(to, x, y);
  const someGone = (points: readonly number[]): boolean => {
    let wasOn = false;
    let isOff = false;
    for (let i = 0; i + 1 < points.length; i += 2) {
      wasOn ||= on(from, points[i], points[i + 1]);
      isOff ||= !on(to, points[i], points[i + 1]);
    }
    return wasOn && isOff;
  };
  const tokens = state.tokens.filter((t) => gone(t.x, t.y));
  return {
    pcs: tokens.filter((t) => t.type === 'PC').length,
    npcs: tokens.filter((t) => t.type === 'NPC').length,
    objects: state.objects.filter((o) => gone(o.x, o.y)).length,
    walls: state.walls.filter((w) => someGone(wallPoints(w))).length,
    floors: state.floors.filter((f) => someGone(f.points)).length,
    drawings: state.strokes.filter((s) => someGone(s.points)).length,
    notes: state.notes.filter((n) => gone(n.x, n.y)).length,
    explored: !!state.fog && exploredGone(new FogMask(state.fog), to),
  };
}

/** Whether a point is on the board, its edges counting. */
function on(board: BoardBox, x: number, y: number): boolean {
  return x >= board.left && x <= board.right && y >= board.top && y <= board.bottom;
}

/** Whether some explored cell lies with its middle past the edges of the board {@code to}. */
function exploredGone(fog: FogMask, to: BoardBox): boolean {
  const { originX, originY, cellSize, cols, rows } = fog.fog;
  for (let row = 0; row < rows; row++) {
    const y = originY + (row + 0.5) * cellSize;
    for (let col = 0; col < cols; col++) {
      if (fog.isExploredCell(col, row) && !on(to, originX + (col + 0.5) * cellSize, y)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * What is left off in plain words, for the GM to confirm: "2 PCs and 14 walls end up off the board; what the PCs
 * explored there is forgotten." Null when nothing is.
 */
export function leftOffWords(left: LeftOff): string | null {
  const counted = (
    [
      [left.pcs, 'PC', 'PCs'],
      [left.npcs, 'NPC', 'NPCs'],
      [left.objects, 'object', 'objects'],
      [left.walls, 'wall', 'walls'],
      [left.floors, 'floor', 'floors'],
      [left.drawings, 'drawing', 'drawings'],
      [left.notes, 'note', 'notes'],
    ] as const
  )
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
  const things = counted.length
    ? `${listed(counted)} ${counted.length === 1 && counted[0].startsWith('1 ') ? 'ends' : 'end'} up off the board`
    : null;
  if (things && left.explored) {
    return `${things}; what the PCs explored there is forgotten.`;
  }
  if (things) {
    return `${things}.`;
  }
  return left.explored ? 'What the PCs explored past the new edges is forgotten.' : null;
}
