/** Where a token or object stood, and how it was turned, on a map. */
export interface Placement {
  kind: 'token' | 'object';
  id: string;
  mapId: string;
  x: number;
  y: number;
  rotation: number;
}

/** How many moves can be undone. */
const KEPT = 20;

const keyOf = (p: Pick<Placement, 'kind' | 'id'>) => `${p.kind}/${p.id}`;

/**
 * The moves and turns of tokens and objects made in this tab, newest last, so they can be undone one by one. A drag
 * sends many moves; only where the thing stood when the drag began is kept, once the drag ends somewhere else.
 */
export class MoveHistory {
  /** Where each thing being dragged stood when its drag began. */
  private readonly started = new Map<string, Placement>();
  private readonly done: Placement[] = [];

  /** A move is about to be applied: remembers where the thing stood, the first time in its drag. */
  moving(before: Placement): void {
    const key = keyOf(before);
    if (!this.started.has(key)) {
      this.started.set(key, { ...before });
    }
  }

  /** The drag ended at {@code to}: the place it began at can be gone back to, unless the thing did not move. */
  moved(to: Placement): void {
    const key = keyOf(to);
    const start = this.started.get(key);
    this.started.delete(key);
    if (!start || (start.x === to.x && start.y === to.y && start.rotation === to.rotation)) {
      return;
    }
    this.done.push(start);
    if (this.done.length > KEPT) {
      this.done.shift();
    }
  }

  /** Takes the newest move made on {@code mapId}: the placement to go back to, or null when there is none. */
  undo(mapId: string): Placement | null {
    for (let i = this.done.length - 1; i >= 0; i--) {
      if (this.done[i].mapId === mapId) {
        return this.done.splice(i, 1)[0];
      }
    }
    return null;
  }
}
