import { AddedThing, Floor, TravelHexes, WallCap, WallThickness } from '../core/models';
import type { Point } from '../core/point';
import type { WallPlace } from '../core/commands/wall-commands';
import type { StrokePlace } from '../core/commands/drawing-commands';
import type { TravelStep } from '../core/commands/travel-commands';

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
 * A deletion sent again, under a new undo id, to redo it once it was undone: the same command as at first. The server
 * puts back what it deleted with its own ids, so sending the same command again deletes it again.
 */
export type Replay = (undoId: string) => void;

/** What an add put on a map: PCs/NPCs, objects or notes. */
export type AddedKind = 'token' | 'object' | 'note';

/** A PC/NPC, object or note added, and where it landed. */
export interface Added extends AddedThing {
  of: AddedKind;
}

/**
 * Starts the undo step of what is about to be added on {@code mapId}: gives the request id to send with each command
 * that adds a PC/NPC or object, so that what it added joins the step.
 */
export type RecordAdding = (mapId: string) => (of: 'token' | 'object') => string | undefined;

/** A name with a number at its end ("Orc 3"): the name before the number, and the number. */
const NUMBERED = /^(.*\S)\s+(\d+)$/;

/**
 * How a notice names things added together: one by its name, a run of numbered ones as "Orc 1–6", two as "Orc and
 * Goblin", and more as "Orc and 2 more".
 */
export function addedLabel(names: readonly string[]): string {
  if (names.length <= 1) {
    return names[0] ?? '';
  }
  const numbered = names.map((name) => NUMBERED.exec(name));
  const base = numbered[0]?.[1];
  const first = Number(numbered[0]?.[2]);
  if (base && numbered.every((m, i) => m?.[1] === base && Number(m[2]) === first + i)) {
    return `${base} ${first}\u2013${first + names.length - 1}`;
  }
  return names.length === 2
    ? `${names[0]} and ${names[1]}`
    : `${names[0]} and ${names.length - 1} more`;
}

/**
 * Something done on a map that can be undone: a move or turn (put the things back where they stood: one, or several
 * objects dragged together), a deletion the server keeps under an undo id (ask it to put that back), drawings, walls
 * and floors made here (erase them again), or a floor changed (as it was before). Undoing one gives the step that
 * does it again, to redo (see {@code BoardUndo}), which is one of these too.
 */
export type UndoStep =
  /**
   * With {@code again}, the deletion's commands in the order sent, to redo it once it is put back; {@code told}: its
   * notice said it was deleted ({@code label}), so putting it back and deleting it again are told too.
   */
  | {
      kind: 'restore';
      mapId: string;
      undoId: string;
      label: string;
      again?: Replay[];
      told?: boolean;
    }
  /** An undone deletion, to delete again: its commands sent again under a new undo id. */
  | { kind: 'delete-again'; mapId: string; label: string; again: Replay[]; told?: boolean }
  | { kind: 'move'; mapId: string; placements: Placement[] }
  | { kind: 'erase-strokes'; mapId: string; ids: string[] }
  /**
   * Walls made here, and with {@code undoId} the walls a door cut, which the server puts back; with {@code addAgain}
   * the door added again (cutting those walls again), which gives the step that undoes that.
   */
  | {
      kind: 'remove-walls';
      mapId: string;
      ids: string[];
      undoId?: string;
      addAgain?: () => UndoStep | null;
    }
  /** Walls (a door) to add again, to redo taking it away: {@code addAgain} gives the step that undoes that. */
  | { kind: 'add-again'; mapId: string; addAgain: () => UndoStep | null }
  | { kind: 'remove-floors'; mapId: string; ids: string[] }
  /**
   * PCs/NPCs, objects or notes added here, with where each landed, to take away again; {@code things} fills in as the
   * server says what it added.
   */
  | {
      kind: 'take-added';
      mapId: string;
      things: Added[];
      /** New to a party of a travel map: who has been put on another map since is spared. */
      fresh?: boolean;
    }
  /**
   * Added things taken away (named {@code label}), which the server keeps under {@code undoId}, to put back (redo
   * adding them).
   */
  | {
      kind: 'restore-added';
      mapId: string;
      label: string;
      undoId: string;
      things: Added[];
      fresh?: boolean;
    }
  /** Objects pasted here, to take away again. */
  | { kind: 'remove-objects'; mapId: string; ids: string[] }
  | { kind: 'floor-edit'; mapId: string; floor: Floor }
  /** A PC/NPC raised or lowered (by keys held or pressed again and again, one step), with how high it was before. */
  | { kind: 'elevation'; mapId: string; tokenId: string; before: number }
  /**
   * PCs brought from the corner to the party as their vision was turned on; {@code undone}: they are back in the
   * corner, and the step brings them to the party again.
   */
  | { kind: 'join'; mapId: string; joined: JoinedPc[]; undone?: boolean }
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
  /** Hexes of a travel map painted (one stroke of the brush), with what they were before. */
  | { kind: 'land'; mapId: string; before: TravelHexes }
  /**
   * What takes back something done on a travel map (hexes marked as explored, the party placed, a site changed), or
   * with {@code undone} does it again; {@code told}: what a notice said was done, to say so of undoing it too.
   */
  | { kind: 'travel'; mapId: string; step: TravelStep; told?: string; undone?: boolean }
  /** The party's journey over a travel map, which the server takes back whole. */
  | { kind: 'journey'; mapId: string; journeyId: string }
  /** Walls moved together this far. */
  | { kind: 'wall-move'; mapId: string; ids: string[]; dx: number; dy: number };

/** A PC brought from the corner, where it saw nothing, to the party, and how far it sees there. */
export interface JoinedPc {
  id: string;
  name: string;
  corner: Point;
  party: Point;
  visionRadius: number;
}

/** How a wall looked before its look was changed. */
export interface WallStyleBefore {
  id: string;
  thickness: WallThickness;
  cap: WallCap;
  color: string;
}

/** How many steps can be undone, and how many redone. */
const KEPT = 30;

const keyOf = (p: Pick<Placement, 'kind' | 'id'>) => `${p.kind}/${p.id}`;

/**
 * What was done in this tab that can be undone, newest last, to undo one by one (Ctrl+Z) on the map shown, and what
 * was undone, to redo one by one (Ctrl+Shift+Z). A drag sends many moves; only where the thing stood when the drag
 * began is kept, once the drag ends somewhere else. Doing something new on a map lets go of what can be redone there.
 */
export class UndoHistory {
  /** Where each thing being dragged stood when its drag began. */
  private readonly started = new Map<string, Placement>();
  private readonly steps: UndoStep[] = [];
  /** The steps that redo what was undone, the newest undone last. */
  private readonly redoSteps: UndoStep[] = [];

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
   * Keeps a step to undo, of something new done on its map, which lets go of what could be redone there. A further
   * deletion under the undo id of the newest step joins it, as the server keeps them together, and so do the commands
   * to send it again.
   */
  push(step: UndoStep): void {
    this.dropRedo(step.mapId);
    const last = this.steps.at(-1);
    if (last?.kind === 'restore' && step.kind === 'restore' && last.undoId === step.undoId) {
      if (step.again?.length) {
        last.again = [...(last.again ?? []), ...step.again];
      }
      return;
    }
    this.keep(this.steps, step);
  }

  /** Takes the newest step done on {@code mapId}, to undo it, or null when there is none. */
  undo(mapId: string): UndoStep | null {
    return this.takeNewest(this.steps, mapId);
  }

  /**
   * Takes a step to do it out of turn (its notice's button), saying whether it was one to undo or to redo; null when
   * it is no longer here.
   */
  take(step: UndoStep): 'undo' | 'redo' | null {
    for (const [steps, way] of [
      [this.steps, 'undo'],
      [this.redoSteps, 'redo'],
    ] as const) {
      const i = steps.indexOf(step);
      if (i >= 0) {
        steps.splice(i, 1);
        return way;
      }
    }
    return null;
  }

  /** Keeps the step that redoes what was just undone. */
  undone(redo: UndoStep): void {
    this.keep(this.redoSteps, redo);
  }

  /** Takes the step that redoes what was undone last on {@code mapId}, or null when there is none. */
  redo(mapId: string): UndoStep | null {
    return this.takeNewest(this.redoSteps, mapId);
  }

  /** Keeps the step that undoes what was just redone, leaving what can still be redone as it is. */
  redone(undo: UndoStep): void {
    this.keep(this.steps, undo);
  }

  private dropRedo(mapId: string): void {
    for (let i = this.redoSteps.length - 1; i >= 0; i--) {
      if (this.redoSteps[i].mapId === mapId) {
        this.redoSteps.splice(i, 1);
      }
    }
  }

  private keep(steps: UndoStep[], step: UndoStep): void {
    steps.push(step);
    if (steps.length > KEPT) {
      steps.shift();
    }
  }

  private takeNewest(steps: UndoStep[], mapId: string): UndoStep | null {
    for (let i = steps.length - 1; i >= 0; i--) {
      if (steps[i].mapId === mapId) {
        return steps.splice(i, 1)[0];
      }
    }
    return null;
  }
}
