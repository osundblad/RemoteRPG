import { inject, Injectable } from '@angular/core';
import { Wall, WallCap, WallKind, WallSegment, WallThickness } from '../models';
import { batches } from './batches';

/** How many walls the server takes in one command. */
const WALLS_PER_COMMAND = 128;

/** Where a wall goes: its two ends, in board pixels, and as many bends between them as it has. */
export interface WallPlace {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bends?: readonly number[];
}

/** Where the wall is, to put it back there. */
export function wallPlaceOf({ id, x1, y1, x2, y2, bends }: Wall): WallPlace {
  return { id, x1, y1, x2, y2, ...(bends?.length && { bends }) };
}

/** A change to how walls look: each part left out stays as it is. */
export interface WallStyleChange {
  thickness?: WallThickness;
  cap?: WallCap;
  /** {@code #rrggbb}, or empty for the default look of walls drawn before colors existed. */
  color?: string;
}
import { BoardStore } from '../board.store';

/** The server takes at most this many walls in one message. */
const MAX_WALLS_PER_COMMAND = 128;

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
    undoId: string | null = null,
    thickness: WallThickness = 'THIN',
    cap: WallCap = 'ROUND',
  ): void {
    this.store.sendToMap('wall/add', { id, kind, x1, y1, x2, y2, color, undoId, thickness, cap });
  }

  /**
   * Several segments of one kind in one message, so the server recalculates the fog once. {@code pasteId} is the same
   * for all the copies pasted together, so the server keeps those of one freehand wall together.
   */
  addWalls(
    kind: WallKind,
    segments: readonly WallSegment[],
    color: string | null,
    thickness: WallThickness = 'THIN',
    cap: WallCap = 'ROUND',
    pasteId?: string,
  ): void {
    this.store.sendToMap('wall/add-many', {
      kind,
      segments,
      color,
      thickness,
      cap,
      ...(pasteId && { pasteId }),
    });
  }

  /**
   * Changes how walls already drawn look; what {@code change} leaves out stays as it is. An empty color is the default
   * look of walls drawn before colors existed.
   */
  styleWalls(wallIds: readonly string[], change: WallStyleChange): void {
    for (const ids of batches(wallIds, WALLS_PER_COMMAND)) {
      this.store.sendToMap('wall/style', { wallIds: ids, ...change });
    }
  }

  /** Puts walls already drawn where each place says: turned, or put back as they were. */
  placeWalls(places: readonly WallPlace[]): void {
    for (let i = 0; i < places.length; i += WALLS_PER_COMMAND) {
      this.store.sendToMap('wall/place', { walls: places.slice(i, i + WALLS_PER_COMMAND) });
    }
  }

  /** Moves walls already drawn together, each by {@code dx} and {@code dy} (board pixels). */
  moveWalls(wallIds: readonly string[], dx: number, dy: number): void {
    for (const ids of batches(wallIds, WALLS_PER_COMMAND)) {
      this.store.sendToMap('wall/move', { wallIds: ids, dx, dy });
    }
  }

  toggleDoor(wallId: string): void {
    this.store.sendToMap('wall/toggle', { wallId });
  }

  /** Turns a secret door into an ordinary door that players can see. */
  revealSecretDoor(wallId: string): void {
    this.store.sendToMap('wall/reveal', { wallId });
  }

  /** Hides a found secret door again: closed, and a plain wall to the players until it is found anew. */
  hideSecretDoor(wallId: string): void {
    this.store.sendToMap('wall/hide', { wallId });
  }

  removeWall(wallId: string, undoId: string | null = null): void {
    this.store.sendToMap('wall/remove', { wallId, undoId });
  }

  /** Erases the stretch of a plain wall around (x, y), between the walls crossing it. */
  eraseWallPiece(wallId: string, x: number, y: number, undoId: string | null = null): void {
    this.store.sendToMap('wall/erase-piece', { wallId, x, y, undoId });
  }

  /**
   * Erases stretches of plain walls, each given as fractions along its wall. Those of more walls than the server takes
   * at once are sent in several messages, undone together.
   */
  eraseWallParts(
    parts: readonly { id: string; spans: readonly (readonly [number, number])[] }[],
    undoId: string | null = null,
  ): void {
    for (let i = 0; i < parts.length; i += MAX_WALLS_PER_COMMAND) {
      this.store.sendToMap('wall/erase-parts', {
        parts: parts.slice(i, i + MAX_WALLS_PER_COMMAND).map(({ id, spans }) => ({
          wallId: id,
          spans: spans.map(([from, to]) => ({ from, to })),
        })),
        undoId,
      });
    }
  }
}
