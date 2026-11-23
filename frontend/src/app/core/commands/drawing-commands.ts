import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';

/**
 * Drawing on the shown map, and clearing drawings.
 */
@Injectable({ providedIn: 'root' })
export class DrawingCommands {
  private readonly store = inject(BoardStore);

  /** The GM viewing as the players, draws like a player: the line counts as a player drawing. */
  addStroke(color: string, width: number, points: number[], id: string | null = null): void {
    this.store.sendToMap('stroke/add', {
      id,
      color,
      width,
      points,
      asPlayer: this.store.isGm() && this.store.viewAsPlayers(),
    });
  }

  eraseStroke(strokeId: string, undoId: string | null = null): void {
    this.store.sendToMap('stroke/erase', { strokeId, undoId });
  }

  /** Erases the parts of drawings within {@code radius} of the path; as the players, only of player drawings. */
  eraseAlong(path: number[], radius: number, undoId: string | null = null): void {
    this.store.sendToMap('stroke/erase-along', {
      path,
      radius,
      asPlayer: this.store.isGm() && this.store.viewAsPlayers(),
      undoId,
    });
  }

  clearStrokes(undoId: string | null = null): void {
    this.store.sendToMap('stroke/clear', { undoId });
  }

  /** Removes every drawing made by players. The GM and the players can do this. */
  clearPlayerStrokes(undoId: string | null = null): void {
    this.store.sendToMap('stroke/clear-players', { undoId });
  }

  /** Removes every drawing the user made themselves on the active map. */
  clearMyStrokes(undoId: string | null = null): void {
    this.store.sendToMap('stroke/clear-mine', { undoId });
  }
}
