import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../api.service';
import { withObjectOrder, withObjectPlacement } from '../board-state';
import { AddObjectCommand, MapObject, UpdateObjectCommand } from '../models';
import { BoardStore } from '../board.store';

/**
 * Objects on the shown map: placing, moving, editing, restacking and removing them, and importing generated
 * ones.
 */
@Injectable({ providedIn: 'root' })
export class ObjectCommands {
  private readonly store = inject(BoardStore);
  private readonly api = inject(ApiService);

  /** GM only: places a picture on the shown map, or on the map given (e.g. the one shown when it began to upload). */
  addObject(command: AddObjectCommand, mapId = this.store.activeMap()?.id): void {
    this.store.sendToMap('object/add', command, mapId);
  }

  /**
   * GM only: a hidden copy of the object, one square right of and below it, on top; it shows the same picture. With
   * {@code copyId} the copy gets that id, so it can be selected before the server says it is there.
   */
  duplicateObject(objectId: string, copyId?: string): void {
    this.store.sendToMap('object/duplicate', copyId ? { objectId, copyId } : { objectId });
  }

  /**
   * Moves and turns an object and relays it; {@code done} persists it on the server. The GM may move any object,
   * players those the GM lets them move. Only where it ends up goes into the {@link BoardStore.board} (see {@link TokenCommands.moveToken}).
   * It goes to {@code mapId}, the shown map unless given.
   */
  moveObject(
    objectId: string,
    x: number,
    y: number,
    rotation: number,
    done: boolean,
    mapId = this.store.activeMap()?.id,
  ): void {
    if (!mapId) {
      return;
    }
    if (done) {
      this.store.board.update((board) =>
        board ? withObjectPlacement(board, mapId, objectId, x, y, rotation) : board,
      );
    }
    this.store.markLocalDrag(objectId, done);
    this.store.sendToMap('object/move', { objectId, x, y, rotation, done }, mapId);
  }

  /** GM only: name, picture, size, whether players may move it and whether they see it. */
  updateObject(command: UpdateObjectCommand): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const { objectId, ...fields } = command;
    this.updateObjects(mapId, (objects) =>
      objects.map((o) => (o.id === objectId ? { ...o, ...fields } : o)),
    );
    this.store.sendToMap('object/update', command);
  }

  /** GM only: restacks the shown map's objects; {@code topFirst} lists every one, the top one first. */
  reorderObjects(topFirst: string[]): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.store.board.update((board) => (board ? withObjectOrder(board, mapId, topFirst) : board));
    this.store.sendToMap('object/reorder', { objectIds: topFirst });
  }

  removeObject(objectId: string, undoId: string | null = null): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.updateObjects(mapId, (objects) => objects.filter((o) => o.id !== objectId));
    this.store.sendToMap('object/remove', { objectId, undoId });
  }

  private updateObjects(mapId: string, change: (objects: MapObject[]) => MapObject[]): void {
    this.store.board.update((board) =>
      board
        ? {
            ...board,
            maps: board.maps.map((m) =>
              m.id === mapId ? { ...m, objects: change(m.objects) } : m,
            ),
          }
        : board,
    );
  }

  /**
   * GM: puts the objects of a zip from the object generator page on the shown map, or on the map given, around (x, y),
   * or in rows from there as their top left corner ({@code fromCorner}). Gives how many objects were added.
   */
  async importObjects(
    file: File,
    x: number,
    y: number,
    fromCorner = false,
    mapId = this.store.requireMapId(),
  ): Promise<number> {
    const sessionId = this.store.requireSessionId();
    return (await firstValueFrom(this.api.importObjects(sessionId, mapId, file, x, y, fromCorner)))
      .added;
  }
}
