import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CampaignApiService } from '../campaign-api.service';
import { withMap, withObjectOrder, withObjectPlacement } from '../board-state';
import { AddedThing, AddObjectCommand, MapObject, UpdateObjectCommand } from '../models';
import { BoardStore } from '../board.store';

/** The update command for an object with some fields changed. */
export function objectCommand(
  o: MapObject,
  change: Partial<UpdateObjectCommand>,
): UpdateObjectCommand {
  return {
    objectId: o.id,
    name: o.name ?? '',
    imageId: o.imageId,
    width: o.width,
    height: o.height,
    playersCanMove: o.playersCanMove,
    locked: o.locked,
    revealed: o.revealed,
    blocksVision: o.blocksVision,
    round: o.round,
    color: o.color,
    description: o.description ?? '',
    visionLimit: o.visionLimit,
    opacity: o.opacity,
    overheadImageId: o.overheadImageId,
    light: o.light ?? null,
    ...change,
  };
}

/** One end of stairs being made: an object of the map, or with a place a new one there that shows nothing. */
export interface StairsEnd {
  objectId: string;
  x?: number;
  y?: number;
}

/**
 * Objects on the shown map: placing, moving, editing, restacking and removing them, and importing generated
 * ones.
 */
@Injectable({ providedIn: 'root' })
export class ObjectCommands {
  private readonly store = inject(BoardStore);
  private readonly campaignApi = inject(CampaignApiService);

  /**
   * GM only: places a picture on the shown map, or on the map given (e.g. the one shown when it began to upload). With
   * a {@code requestId} ({@link BoardStore.whenAdded}), the server says what it added.
   */
  addObject(
    command: AddObjectCommand,
    mapId = this.store.activeMap()?.id,
    requestId?: string,
  ): void {
    this.store.sendToMap('object/add', command, mapId, requestId);
  }

  /**
   * GM only: a hidden copy of the object, one square right of and below it, on top; it shows the same picture. With
   * {@code copyId} the copy gets that id, so it can be selected before the server says it is there. With
   * {@code place}, the copy's center goes there instead, and the original may be on another map of the campaign
   * ({@code fromMapId}): pasting.
   */
  duplicateObject(
    objectId: string,
    copyId?: string,
    place?: { x: number; y: number; fromMapId?: string },
  ): void {
    this.store.sendToMap('object/duplicate', {
      objectId,
      ...(copyId ? { copyId } : {}),
      ...(place ?? {}),
    });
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
      this.store.updateBoard((board) =>
        withObjectPlacement(board, mapId, objectId, x, y, rotation),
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

  /**
   * GM only: joins two places of the shown map with stairs of the tag, the foot going up and the top down. The server
   * keeps what it changed under {@code undoId} for {@link TableCommands.restoreDeleted}.
   */
  makeStairs(foot: StairsEnd, top: StairsEnd, tag: string, undoId: string): void {
    this.store.sendToMap('stairs/make', { foot, top, tag, undoId });
  }

  /** GM only: restacks the shown map's objects; {@code topFirst} lists every one, the top one first. */
  reorderObjects(topFirst: string[]): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    this.store.updateBoard((board) => withObjectOrder(board, mapId, topFirst));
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
    this.store.updateBoard((board) =>
      withMap(board, mapId, (m) => ({ ...m, objects: change(m.objects) })),
    );
  }

  /**
   * GM: puts the objects of a zip from the object generator page on the shown map, or on the map given, around (x, y),
   * or in rows from there as their top left corner ({@code fromCorner}). Gives the objects added, with their places.
   */
  async importObjects(
    file: File,
    x: number,
    y: number,
    fromCorner = false,
    mapId = this.store.requireMapId(),
  ): Promise<AddedThing[]> {
    const sessionId = this.store.requireSessionId();
    return (
      await firstValueFrom(this.campaignApi.importObjects(sessionId, mapId, file, x, y, fromCorner))
    ).objects;
  }
}
