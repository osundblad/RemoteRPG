import { inject, Injectable } from '@angular/core';
import { WallKind, WallSegment } from '../models';
import { BoardStore } from '../board.store';

/**
 * GM: walls, doors and secret doors on the shown map, and recalculating or resetting its fog of war.
 */
@Injectable({ providedIn: 'root' })
export class WallCommands {
  private readonly store = inject(BoardStore);

  /** The "Update FoW" button. */
  recalculateFog(): void {
    this.store.sendToMap('fog/recalculate');
  }

  /** The "Reset FoW" button forgets everything the players have explored. */
  resetExploration(): void {
    this.store.sendToMap('fog/reset');
  }

  addWall(
    kind: WallKind,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    id: string | null = null,
  ): void {
    this.store.sendToMap('wall/add', { id, kind, x1, y1, x2, y2, color });
  }

  /** Several segments of one kind in one message, so the server recalculates the fog once. */
  addWalls(kind: WallKind, segments: readonly WallSegment[], color: string): void {
    this.store.sendToMap('wall/add-many', { kind, segments, color });
  }

  toggleDoor(wallId: string): void {
    this.store.sendToMap('wall/toggle', { wallId });
  }

  /** Turns a secret door into an ordinary door that players can see. */
  revealSecretDoor(wallId: string): void {
    this.store.sendToMap('wall/reveal', { wallId });
  }

  removeWall(wallId: string, undoId: string | null = null): void {
    this.store.sendToMap('wall/remove', { wallId, undoId });
  }

  /** Erases the stretch of a plain wall around (x, y), between the walls crossing it. */
  eraseWallPiece(wallId: string, x: number, y: number, undoId: string | null = null): void {
    this.store.sendToMap('wall/erase-piece', { wallId, x, y, undoId });
  }
}
