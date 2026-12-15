import { Floor, WallCap, WallThickness } from '../core/models';
import type { WallPlace } from '../core/commands/wall-commands';
import type { StrokePlace } from '../core/commands/drawing-commands';

/** Where a token or object stood, and how it was turned, on a map. */
export interface Placement {
  kind: 'token' | 'object';
  id: string;
  mapId: string;
  x: number;
  y: number;
  rotation: number;
}

/**
 * Something done on a map that can be undone: a move or turn (put the things back where they stood: one, or several
 * objects dragged together), a deletion the server keeps under an undo id (ask it to put that back), drawings, walls
 * and floors made here (erase them again), or a floor changed (as it was before).
 */
export type UndoStep =
  | { kind: 'move'; mapId: string; placements: Placement[] }
  | { kind: 'restore'; mapId: string; undoId: string; label: string }
  | { kind: 'erase-strokes'; mapId: string; ids: string[] }
  /** Walls made here, and with {@code undoId} the walls a door cut, which the server puts back. */
  | { kind: 'remove-walls'; mapId: string; ids: string[]; undoId?: string }
  | { kind: 'remove-floors'; mapId: string; ids: string[] }
  /** Objects pasted here, to take away again. */
  | { kind: 'remove-objects'; mapId: string; ids: string[] }
  | { kind: 'floor-edit'; mapId: string; floor: Floor }
  /** A PC/NPC raised or lowered (by keys held or pressed again and again, one step), with how high it was before. */
  | { kind: 'elevation'; mapId: string; tokenId: string; before: number }
  /** Walls whose look was changed, as they looked before (an empty color: the default look). */
  | { kind: 'wall-style'; mapId: string; walls: WallStyleBefore[] }
  /** Walls put elsewhere (turned), with where each was before. */
  | { kind: 'wall-place'; mapId: string; walls: WallPlace[] }
  /** Drawings whose look was changed, as they looked before. */
  | { kind: 'stroke-style'; mapId: string; strokes: { id: string; color: string; width: number }[] }
  /** Drawings moved together this far. */
  | { kind: 'stroke-move'; mapId: string; ids: string[]; dx: number; dy: number }
  /** Drawings put elsewhere (turned), with where each was before. */
  | { kind: 'stroke-place'; mapId: string; strokes: StrokePlace[] }
  /** Walls moved together this far. */
  | { kind: 'wall-move'; mapId: string; ids: string[]; dx: number; dy: number };

/** How a wall looked before its look was changed. */
export interface WallStyleBefore {
  id: string;
  thickness: WallThickness;
  cap: WallCap;
  color: string;
}

/** How many steps can be undone. */
const KEPT = 30;

const keyOf = (p: Pick<Placement, 'kind' | 'id'>) => `${p.kind}/${p.id}`;

/**
 * What was done in this tab that can be undone, newest last, to undo one by one (Ctrl+Z) on the map shown. A drag
 * sends many moves; only where the thing stood when the drag began is kept, once the drag ends somewhere else.
 */
export class UndoHistory {
  /** Where each thing being dragged stood when its drag began. */
  private readonly started = new Map<string, Placement>();
  private readonly steps: UndoStep[] = [];

  /** A move is about to be applied: remembers where the thing stood, the first time in its drag. */
  moving(before: Placement): void {
    const key = keyOf(before);
    if (!this.started.has(key)) {
      this.started.set(key, { ...before });
    }
  }

  /**
   * The drag ended at {@code to}: the place it began at can be gone back to, unless the thing did not move. Several
   * things dragged together (a group of objects) are one step.
   */
  moved(to: Placement | readonly Placement[]): void {
    const starts: Placement[] = [];
    for (const end of Array.isArray(to) ? to : [to]) {
      const key = keyOf(end);
      const start = this.started.get(key);
      this.started.delete(key);
      if (start && (start.x !== end.x || start.y !== end.y || start.rotation !== end.rotation)) {
        starts.push(start);
      }
    }
    if (starts.length) {
      this.push({ kind: 'move', mapId: starts[0].mapId, placements: starts });
    }
  }

  /**
   * Keeps a step to undo. A further deletion under the undo id of the newest step joins it, as the server keeps them
   * together.
   */
  push(step: UndoStep): void {
    const last = this.steps.at(-1);
    if (last?.kind === 'restore' && step.kind === 'restore' && last.undoId === step.undoId) {
      return;
    }
    this.steps.push(step);
    if (this.steps.length > KEPT) {
      this.steps.shift();
    }
  }

  /** Takes the newest step done on {@code mapId}, to undo it, or null when there is none. */
  undo(mapId: string): UndoStep | null {
    for (let i = this.steps.length - 1; i >= 0; i--) {
      if (this.steps[i].mapId === mapId) {
        return this.steps.splice(i, 1)[0];
      }
    }
    return null;
  }

  /** Takes a step to undo it out of turn (its notice's Undo button); false when it is no longer here. */
  take(step: UndoStep): boolean {
    const i = this.steps.indexOf(step);
    if (i < 0) {
      return false;
    }
    this.steps.splice(i, 1);
    return true;
  }
}
