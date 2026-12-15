import { DestroyRef, inject, Injectable } from '@angular/core';
import { Placement, UndoHistory, UndoStep, WallStyleBefore } from '../../board/undo-history';
import { BoardStore } from '../../core/board.store';
import { DrawingCommands, StrokePlace } from '../../core/commands/drawing-commands';
import { FloorCommands } from '../../core/commands/floor-commands';
import { ObjectCommands } from '../../core/commands/object-commands';
import { TableCommands } from '../../core/commands/table-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import { WallCommands, WallPlace, WallStyleChange } from '../../core/commands/wall-commands';
import { Floor } from '../../core/models';
import { NoticeService } from '../../ui/notices';

/** Erasing that goes on within this many milliseconds is one undo step, as one sweep of the eraser. */
const ERASE_GROUP_MS = 1_000;

/**
 * What was done here that can be undone (moves and turns, deletions, drawings and walls), for Ctrl+Z (Cmd+Z on a
 * Mac) to undo, and the notice that offers to undo a deletion (one at a time). Provided by the board page.
 */
@Injectable()
export class BoardUndo {
  private readonly store = inject(BoardStore);
  private readonly drawingCommands = inject(DrawingCommands);
  private readonly floorCommands = inject(FloorCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly tableCommands = inject(TableCommands);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly notices = inject(NoticeService);

  private readonly history = new UndoHistory();

  /**
   * The notice offering to undo the newest deletion, and its step, until it goes. For what is on no map (a handout) the
   * notice alone offers it ({@code noticeOnly}): Ctrl+Z goes back through the map shown.
   */
  private undoNotice: { id: number; step: UndoStep } | null = null;

  private lastErase: { undoId: string; mapId: string; at: number } | null = null;

  constructor() {
    // Its Undo works on this board only.
    inject(DestroyRef).onDestroy(() => this.dropNotice());
  }

  /** A move is about to be applied: remembers where the thing stood, the first time in its drag. */
  moving(before: Placement): void {
    this.history.moving(before);
  }

  /** The drag ended at {@code to}: the place it began at can be gone back to; several dragged together are one step. */
  moved(to: Placement | readonly Placement[]): void {
    this.history.moved(to);
  }

  /** Undoes the newest step done on the shown map that can still be undone; true when there was one. */
  undoLast(): boolean {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return false;
    }
    for (let step = this.history.undo(mapId); step; step = this.history.undo(mapId)) {
      if (this.undo(step)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Undoes one step: puts a moved thing back, asks the server to put back what was deleted, or erases drawings and
   * walls made here. False when there is nothing left of it to undo (a moved token deleted since, say).
   */
  private undo(step: UndoStep): boolean {
    if (this.undoNotice?.step === step) {
      this.dropNotice();
    }
    const map = this.store.board()?.maps.find((m) => m.id === step.mapId);
    switch (step.kind) {
      case 'restore':
        this.tableCommands.restoreDeleted(step.undoId);
        return true;
      case 'move': {
        if (!map || map.id !== this.store.activeMap()?.id) {
          return false;
        }
        let undone = false;
        let locked = 0;
        for (const p of step.placements) {
          if (p.kind === 'token' && map.tokens.some((t) => t.id === p.id)) {
            this.tokenCommands.moveToken(p.id, p.x, p.y, p.rotation, true);
            undone = true;
            continue;
          }
          const object = p.kind === 'object' ? map.objects.find((o) => o.id === p.id) : undefined;
          if (object?.locked) {
            locked++; // the server would refuse it
          } else if (object) {
            this.objectCommands.moveObject(p.id, p.x, p.y, p.rotation, true);
            undone = true;
          }
        }
        if (locked) {
          // Saying why beats undoing an older step instead.
          this.store.showError(
            step.placements.length === 1
              ? 'The object is locked in place, so its move was not undone.'
              : locked === 1
                ? 'One of the objects is locked in place, so it was not moved back.'
                : `${locked} of the objects are locked in place, so they were not moved back.`,
          );
        }
        return undone || locked > 0;
      }
      case 'erase-strokes': {
        const left = step.ids.filter((id) => map?.strokes.some((s) => s.id === id));
        left.forEach((id) => this.drawingCommands.eraseStroke(id));
        return left.length > 0;
      }
      case 'remove-walls': {
        const left = step.ids.filter((id) => map?.walls.some((w) => w.id === id));
        left.forEach((id) => this.wallCommands.removeWall(id));
        if (step.undoId) {
          this.tableCommands.restoreDeleted(step.undoId); // the walls a door cut, whole again
          return true;
        }
        return left.length > 0;
      }
      case 'remove-objects': {
        const left = step.ids.filter((id) => map?.objects.some((o) => o.id === id));
        left.forEach((id) => this.objectCommands.removeObject(id));
        return left.length > 0;
      }
      case 'remove-floors': {
        const left = step.ids.filter((id) => map?.floors?.some((f) => f.id === id));
        left.forEach((id) => this.floorCommands.removeFloor(id));
        return left.length > 0;
      }
      case 'wall-style': {
        // Those still there, each group that looked alike as it did.
        const groups = new Map<string, { ids: string[]; change: WallStyleChange }>();
        for (const wall of step.walls) {
          if (!map?.walls.some((w) => w.id === wall.id)) {
            continue;
          }
          const key = `${wall.thickness}/${wall.cap}/${wall.color}`;
          const group = groups.get(key) ?? {
            ids: [],
            change: { thickness: wall.thickness, cap: wall.cap, color: wall.color },
          };
          group.ids.push(wall.id);
          groups.set(key, group);
        }
        groups.forEach(({ ids, change }) => this.wallCommands.styleWalls(ids, change));
        return groups.size > 0;
      }
      case 'stroke-style': {
        // Those still there, each in one go: a drawing's look is its color and width.
        const left = step.strokes.filter((was) => map?.strokes.some((s) => s.id === was.id));
        left.forEach(({ id, color, width }) =>
          this.drawingCommands.styleStrokes([id], { color, width }),
        );
        return left.length > 0;
      }
      case 'stroke-move': {
        const left = step.ids.filter((id) => map?.strokes.some((s) => s.id === id));
        if (left.length) {
          this.drawingCommands.moveStrokes(left, -step.dx, -step.dy);
        }
        return left.length > 0;
      }
      case 'stroke-place': {
        const left = step.strokes.filter((place) => map?.strokes.some((s) => s.id === place.id));
        if (left.length) {
          this.drawingCommands.placeStrokes(left);
        }
        return left.length > 0;
      }
      case 'wall-place': {
        const left = step.walls.filter((place) => map?.walls.some((w) => w.id === place.id));
        if (left.length) {
          this.wallCommands.placeWalls(left);
        }
        return left.length > 0;
      }
      case 'wall-move': {
        const left = step.ids.filter((id) => map?.walls.some((w) => w.id === id));
        if (left.length) {
          this.wallCommands.moveWalls(left, -step.dx, -step.dy);
        }
        return left.length > 0;
      }
      case 'elevation':
        if (!map?.tokens.some((t) => t.id === step.tokenId)) {
          return false;
        }
        this.tokenCommands.setTokenElevation(step.tokenId, step.before, step.mapId);
        return true;
      case 'floor-edit': {
        const now = map?.floors?.find((f) => f.id === step.floor.id);
        if (!now) {
          return false;
        }
        // Its place in the stack is as it is now: restacking is not undone.
        this.floorCommands.updateFloor({ ...step.floor, stackOrder: now.stackOrder });
        return true;
      }
    }
  }

  /**
   * Something was deleted with {@code undoId} on the shown map: Ctrl+Z, or the notice's Undo, asks the server to put
   * it back. Or on {@code mapId}, where it can be undone once that is shown.
   */
  deleted(undoId: string, text: string, mapId = this.store.activeMap()?.id): void {
    if (!mapId) {
      return;
    }
    const step: UndoStep = { kind: 'restore', mapId, undoId, label: text };
    this.history.push(step);
    this.showNotice({ step, text });
  }

  /**
   * Something of the campaign's on no map (a handout) was deleted, kept by the server under {@code undoId}: the notice
   * offers to put it back, Ctrl+Z (which undoes what was done on the map shown) does not.
   */
  deletedOffMap(undoId: string, text: string): void {
    this.showNotice({
      step: { kind: 'restore', mapId: '', undoId, label: text },
      text,
      noticeOnly: true,
    });
  }

  /** Offers Undo for the step in a notice, in place of the one offered before. */
  private showNotice({
    step,
    text,
    noticeOnly,
  }: {
    step: UndoStep;
    text: string;
    noticeOnly?: boolean;
  }): void {
    this.dropNotice();
    const id = this.notices.info(text, {
      label: 'Undo',
      run: () => {
        this.undoNotice = null;
        if (noticeOnly || this.history.take(step)) {
          this.undo(step);
        }
      },
    });
    this.undoNotice = { id, step };
  }

  private dropNotice(): void {
    if (this.undoNotice) {
      this.notices.dismiss(this.undoNotice.id);
      this.undoNotice = null;
    }
  }

  /**
   * The undo id for an erase: the one of the erase just before it while the eraser keeps going (within a second, on
   * the same map), so a whole sweep of the eraser is undone at once.
   */
  eraseUndoId(): string {
    const mapId = this.store.activeMap()?.id ?? '';
    const now = Date.now();
    const last = this.lastErase;
    if (!last || last.mapId !== mapId || now - last.at > ERASE_GROUP_MS) {
      this.lastErase = { undoId: crypto.randomUUID(), mapId, at: now };
    } else {
      last.at = now;
    }
    const undoId = this.lastErase!.undoId;
    this.history.push({ kind: 'restore', mapId, undoId, label: 'Erased' });
    return undoId;
  }

  /**
   * Drawings, walls, floors or objects made here, with the ids made for them, so Ctrl+Z can erase them again; with
   * {@code undoId}, what the server put aside as they were made (the walls a door cut) is put back too.
   */
  rememberAdded(
    kind: 'erase-strokes' | 'remove-walls' | 'remove-floors' | 'remove-objects',
    ids: string[],
    mapId = this.store.activeMap()?.id,
    undoId: string | null = null,
  ): void {
    if (mapId) {
      this.history.push(
        kind === 'remove-walls' && undoId ? { kind, mapId, ids, undoId } : { kind, mapId, ids },
      );
    }
  }

  /** The look of walls on the shown map was changed, from how they looked: Ctrl+Z makes them look so again. */
  wallsStyled(before: WallStyleBefore[]): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId && before.length) {
      this.history.push({ kind: 'wall-style', mapId, walls: before });
    }
  }

  /** Drawings on the shown map changed their look, from {@code before}: Ctrl+Z makes them look so again. */
  strokesStyled(before: { id: string; color: string; width: number }[]): void {
    this.pushOnShownMap(before.length > 0, (mapId) => ({
      kind: 'stroke-style',
      mapId,
      strokes: before,
    }));
  }

  /** Drawings on the shown map were moved together this far: Ctrl+Z moves them back. */
  strokesMoved(ids: readonly string[], dx: number, dy: number): void {
    this.pushOnShownMap(ids.length > 0, (mapId) => ({
      kind: 'stroke-move',
      mapId,
      ids: [...ids],
      dx,
      dy,
    }));
  }

  /** Drawings on the shown map were put elsewhere (turned), from {@code before}: Ctrl+Z puts them back exactly. */
  strokesPlaced(before: readonly StrokePlace[]): void {
    this.pushOnShownMap(before.length > 0, (mapId) => ({
      kind: 'stroke-place',
      mapId,
      strokes: [...before],
    }));
  }

  /** Pushes the step made for the shown map, if there is one and {@code any}. */
  private pushOnShownMap(any: boolean, step: (mapId: string) => UndoStep): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId && any) {
      this.history.push(step(mapId));
    }
  }

  /** Walls on the shown map were put elsewhere (turned), from {@code before}: Ctrl+Z puts them back there exactly. */
  wallsPlaced(before: readonly WallPlace[]): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId && before.length) {
      this.history.push({ kind: 'wall-place', mapId, walls: [...before] });
    }
  }

  /** Walls on the shown map were moved together this far: Ctrl+Z moves them back. */
  wallsMoved(ids: readonly string[], dx: number, dy: number): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId && ids.length) {
      this.history.push({ kind: 'wall-move', mapId, ids: [...ids], dx, dy });
    }
  }

  /** A PC/NPC was raised or lowered from {@code before} squares above the ground: Ctrl+Z puts it back there. */
  elevationChanged(mapId: string, tokenId: string, before: number): void {
    this.history.push({ kind: 'elevation', mapId, tokenId, before });
  }

  /** A floor on the shown map was changed, from what it was: Ctrl+Z makes it that again. */
  floorEdited(before: Floor): void {
    const mapId = this.store.activeMap()?.id;
    if (mapId) {
      this.history.push({ kind: 'floor-edit', mapId, floor: before });
    }
  }
}
