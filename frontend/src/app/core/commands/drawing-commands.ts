import { inject, Injectable } from '@angular/core';
import { BoardStore } from '../board.store';

/**
 * Drawing on the shown map, and clearing drawings.
 */
/** How many drawings the server takes in one command. */
const STROKES_PER_COMMAND = 128;

/** The ids in batches the server takes, in order. */
function batches(ids: readonly string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += STROKES_PER_COMMAND) {
    out.push(ids.slice(i, i + STROKES_PER_COMMAND));
  }
  return out;
}

/** A change to how drawings look: each part left out stays as it is. */
export interface StrokeStyleChange {
  color?: string;
  width?: number;
}

/** Where a drawing goes: its points, x0, y0, x1, y1, ... in board pixels. */
export interface StrokePlace {
  id: string;
  points: number[];
}

@Injectable({ providedIn: 'root' })
export class DrawingCommands {
  private readonly store = inject(BoardStore);

  /** The GM viewing as the players, draws like a player: the line counts as a player drawing. */
  addStroke(
    color: string,
    width: number,
    points: number[],
    id: string | null = null,
    asPlayer = this.store.isGm() && this.store.viewAsPlayers(),
  ): void {
    this.store.sendToMap('stroke/add', {
      id,
      color,
      width,
      points,
      asPlayer,
    });
  }

  /** Changes how drawings already made look; what {@code change} leaves out stays as it is. */
  styleStrokes(strokeIds: readonly string[], change: StrokeStyleChange): void {
    for (const ids of batches(strokeIds)) {
      this.store.sendToMap('stroke/style', { strokeIds: ids, ...change });
    }
  }

  /** Moves drawings already made together, each by {@code dx} and {@code dy} (board pixels). */
  moveStrokes(strokeIds: readonly string[], dx: number, dy: number): void {
    for (const ids of batches(strokeIds)) {
      this.store.sendToMap('stroke/move', { strokeIds: ids, dx, dy });
    }
  }

  /** Puts drawings already made where each place says: turned, or put back as they were. */
  placeStrokes(places: readonly StrokePlace[]): void {
    for (let i = 0; i < places.length; i += STROKES_PER_COMMAND) {
      this.store.sendToMap('stroke/place', { strokes: places.slice(i, i + STROKES_PER_COMMAND) });
    }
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
