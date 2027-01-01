import { inject, Injectable, signal } from '@angular/core';
import { ToolSwitch } from '../../core/tool-switch';
import { offsetTo } from '../../board/geometry';
import { GRID_SIZE } from '../../board/pixi/board-context';
import { ObjectMove } from '../../board/board-canvas';
import { restacked, stackEnds, StackPlace } from '../../board/object-menu';
import { NewObject, ObjectPictureFile } from '../../board/panels/object-panel';
import { objectCommand } from '../../core/commands/object-commands';
import { objectRect } from '../../board/object-footprint';
import { placementAreas, areaSpots } from '../../board/placement-areas';
import { normalizeDegrees } from '../../board/pixi-board';
import { BoardStore } from '../../core/board.store';
import { isHexes } from '../../core/hexes';
import { gridSnap } from '../../board/grid-snap';
import { ObjectCommands } from '../../core/commands/object-commands';
import { MapObject, UpdateObjectCommand } from '../../core/models';
import { expandRange } from '../../core/range-names';
import { uploadFailure } from '../../core/upload-failure';
import { PictureUploads } from '../../uploads/picture-uploads.service';
import { mapOfMove } from './board-commands';
import { BoardPlacing } from './board-placing';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/**
 * What the board page does to objects: adds them (one per number of a range, in the map's objects area), imports a
 * zip of them, sets their pictures, moves, turns, restacks, duplicates, reveals, locks, lights and removes them,
 * remembering what can be undone. Provided by the board page; the panels reach these through BoardActions.
 */
@Injectable()
export class BoardObjects {
  private readonly store = inject(BoardStore);
  private readonly toolSwitch = inject(ToolSwitch);
  private readonly pictures = inject(PictureUploads);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly placing = inject(BoardPlacing);
  private readonly selection = inject(BoardSelection);
  private readonly undo = inject(BoardUndo);
  private readonly view = lazyBoardView();

  /** Turns an object to an absolute angle in degrees, keeping it where it is. */
  rotateObjectTo(objectId: string, rotation: number): void {
    const object = this.store.activeMap()?.objects.find((o) => o.id === objectId);
    if (object) {
      this.objectCommands.moveObject(
        objectId,
        object.x,
        object.y,
        normalizeDegrees(rotation),
        true,
      );
    }
  }

  /** Uploads the image if a new one was chosen, then places the object in the map's objects area. */
  async addObject(object: NewObject): Promise<void> {
    // Where it goes is decided now: another map may be shown by the time the picture is uploaded. A GM naming an
    // Object "Chair [1-4]" adds one object per number in the range, side by side in the area.
    const map = this.store.activeMap();
    const mapId = map?.id;
    const names = expandRange(object.name);
    const footprint = { width: object.width, height: object.height };
    const spots = map
      ? areaSpots(
          placementAreas(map).object,
          map,
          names.map(() => footprint),
          map.objects.map(objectRect),
        )
      : names.map(() => this.view().viewCenter());
    let imageId = object.imageId;
    if (object.image) {
      try {
        imageId = await this.pictures.upload(object.image, 'OBJECT', (original, small) =>
          this.swapPicture(small, original),
        );
      } catch (e) {
        this.store.showError(uploadFailure('object image', e));
        return;
      }
    }
    const next = this.undo.adding(mapId);
    names.forEach((name, i) => {
      this.objectCommands.addObject(
        {
          name,
          imageId,
          x: spots[i].x,
          y: spots[i].y,
          width: object.width,
          height: object.height,
          round: object.round,
          color: object.color,
          description: object.description ?? null,
        },
        mapId,
        next('object'),
      );
    });
    this.placing.announce('object', names, spots);
  }

  /**
   * Puts the objects of a zip from the object generator page on the map, hidden, in rows from the top left corner of
   * the map's objects area.
   */
  async importObjects(file: File): Promise<void> {
    const map = this.store.activeMap();
    const area = map ? placementAreas(map).object : null;
    try {
      if (area && map) {
        const added = await this.objectCommands.importObjects(file, area.x, area.y, true, map.id);
        this.undo.added(
          added.map((o) => ({ ...o, of: 'object' as const })),
          map.id,
        );
        this.placing.announce(
          'object',
          added.map(() => null),
          [{ x: area.x + area.width / 2, y: area.y + area.height / 2 }],
        );
      } else {
        const center = this.view().viewCenter();
        const added = await this.objectCommands.importObjects(file, center.x, center.y);
        this.undo.added(added.map((o) => ({ ...o, of: 'object' as const })));
      }
    } catch (e) {
      this.store.showError(uploadFailure('objects', e));
    }
  }

  /** Changes an object; a picture chosen for it, or taken away, counts over one still being uploaded. */
  updateObject(command: UpdateObjectCommand): void {
    const { objectId, imageId, overheadImageId } = command;
    const before = this.store.activeMap()?.objects.find((o) => o.id === objectId);
    if (before && imageId !== before.imageId) {
      this.pictures.choose(pictureOf(objectId));
    }
    if (before && overheadImageId !== before.overheadImageId) {
      this.pictures.choose(pictureOf(objectId, true));
    }
    this.objectCommands.updateObject(command);
  }

  /** Uploads a picture file and makes it the object's, beneath the tokens or over them. */
  async setObjectPicture({ objectId, file, overhead }: ObjectPictureFile): Promise<void> {
    const mapId = this.store.activeMap()?.id; // another may be shown once the picture is there
    try {
      // The whole object is sent, so the board has to be as the server has it, which this sees to.
      const imageId = await this.pictures.uploadFor(
        this.pictures.choose(pictureOf(objectId, overhead)),
        file,
        'OBJECT',
        (original, small) => this.swapPicture(small, original),
      );
      if (!imageId) {
        return; // another was chosen since
      }
      const map = this.store.board()?.maps.find((m) => m.id === mapId);
      const object = map?.objects.find((o) => o.id === objectId);
      if (object) {
        this.objectCommands.updateObject(
          objectCommand(object, overhead ? { overheadImageId: imageId } : { imageId }),
          mapId,
        );
      }
    } catch (e) {
      this.store.showError(uploadFailure('object image', e));
    }
  }

  /** Gives the objects that have one picture, on any map, beneath the tokens or over them, another; whether any had. */
  private swapPicture(from: string, to: string): boolean {
    let found = false;
    for (const { id: mapId, objects } of this.store.board()?.maps ?? []) {
      for (const object of objects) {
        const { imageId, overheadImageId } = object;
        if (imageId === from || overheadImageId === from) {
          const change = {
            imageId: imageId === from ? to : imageId,
            overheadImageId: overheadImageId === from ? to : overheadImageId,
          };
          this.objectCommands.updateObject(objectCommand(object, change), mapId);
          found = true;
        }
      }
    }
    return found;
  }

  /**
   * Removes the objects whose trash button was pressed (one, or all those selected in the list), or those selected
   * (Ctrl+Delete), at once, unasked: the notice's Undo, or Ctrl+Z, brings them back.
   */
  removeObjects(objects: readonly MapObject[]): void {
    const ids = objects.map((o) => o.id);
    const send = (undoId: string) =>
      ids.forEach((id) => this.objectCommands.removeObject(id, undoId));
    const undoId = crypto.randomUUID();
    if (objects.length) {
      this.undo.deleted(
        undoId,
        objects.length === 1 ? `${objects[0].name} deleted` : `${objects.length} objects deleted`,
        send,
      );
    }
    send(undoId);
    const removed = new Set(objects.map((o) => o.id));
    const selected = [...this.selection.selectedObjectIds()];
    if (selected.some((id) => removed.has(id))) {
      this.selection.selectObjects(selected.filter((id) => !removed.has(id)));
    }
  }

  /** Brings the objects to the front, or sends them to the back, keeping their own order. */
  restackObjects(objects: readonly MapObject[], place: StackPlace): void {
    const bottomFirst = (this.store.activeMap()?.objects ?? []).map((o) => o.id);
    const ids = new Set(objects.map((o) => o.id));
    if (!stackEnds(bottomFirst, ids)[place === 'front' ? 'atFront' : 'atBack']) {
      this.objectCommands.reorderObjects(restacked(bottomFirst, ids, place));
    }
  }

  /**
   * Copies the objects, each one square right of and below it, on top in their own order, and selects the copies, so
   * they can be dragged away together.
   */
  /** The objects copied (Ctrl+C) and the map they are on, to paste (Ctrl+V) here or on another map; none at first. */
  readonly copiedObjects = signal<{ mapId: string; objects: readonly MapObject[] } | null>(null);

  /** GM only: copies the objects, bottom first as they are stacked; whether there were any. */
  copyObjects(objects: readonly MapObject[]): boolean {
    const map = this.store.activeMap();
    if (!map || !objects.length || !this.store.seesAsGm()) {
      return false;
    }
    this.copiedObjects.set({
      mapId: map.id,
      objects: map.objects.filter((o) => objects.some((picked) => picked.id === o.id)),
    });
    return true;
  }

  /**
   * GM only: copies of the objects copied, as Duplicate makes them (hidden, unlocked, on top, with walls of their own),
   * arranged as the originals, with their middle at {@code at}, moved by whole squares (whole hex steps on a hex map) so
   * each stays as it was on the grid; the copies are then the objects selected, and Ctrl+Z takes them all away. Whether there were any.
   */
  pasteObjects(at: { x: number; y: number }): boolean {
    const copied = this.copiedObjects();
    const mapId = this.store.activeMap()?.id;
    if (!copied || !copied.objects.length || !mapId || !this.store.seesAsGm()) {
      return false;
    }
    const centers = copied.objects.map((o) => ({ x1: o.x, y1: o.y, x2: o.x, y2: o.y }));
    const { dx, dy } = offsetTo(
      centers,
      at,
      GRID_SIZE,
      isHexes(this.store.activeMap()?.gridShape)
        ? gridSnap(this.store.activeMap()?.gridShape).shift
        : undefined,
    );
    const fromMapId = copied.mapId === mapId ? undefined : copied.mapId;
    const copies = copied.objects.map((o) => {
      const copyId = crypto.randomUUID();
      this.objectCommands.duplicateObject(o.id, copyId, {
        x: o.x + dx,
        y: o.y + dy,
        ...(fromMapId ? { fromMapId } : {}),
      });
      return copyId;
    });
    this.undo.rememberAdded('remove-objects', copies);
    this.selection.selectObjects(copies);
    this.toolSwitch.needed(['OBJECTS'], 'the pasted objects');
    return true;
  }

  duplicateObjects(objects: readonly MapObject[]): void {
    const bottomFirst = this.store.activeMap()?.objects ?? [];
    const copies = bottomFirst
      .filter((o) => objects.some((picked) => picked.id === o.id))
      .map((o) => {
        const copyId = crypto.randomUUID();
        this.objectCommands.duplicateObject(o.id, copyId);
        return copyId;
      });
    if (copies.length) {
      this.selection.selectObjects(copies);
    }
  }

  /** Reveals the objects to the players, or hides them; only those not already so are sent. */
  revealObjects(objects: readonly MapObject[], revealed: boolean): void {
    for (const object of objects) {
      if (object.revealed !== revealed) {
        this.objectCommands.updateObject(objectCommand(object, { revealed }));
      }
    }
  }

  /** Locks the objects in place, or unlocks them; only those not already so are sent. */
  lockObjects(objects: readonly MapObject[], locked: boolean): void {
    for (const object of objects) {
      if (object.locked !== locked) {
        this.objectCommands.updateObject(objectCommand(object, { locked }));
      }
    }
  }

  /** Lights those of the objects that shine, or puts them out; only those not already so are sent. */
  lightObjects(objects: readonly MapObject[], lit: boolean): void {
    for (const object of objects) {
      if (object.light && object.light.lit !== lit) {
        const light = { ...object.light, lit };
        this.objectCommands.updateObject(objectCommand(object, { light }));
      }
    }
  }

  moveObject(move: ObjectMove): void {
    this.moveObjects([move]);
  }

  /** Objects dragged together: each move is sent, and where they ended is one step to undo. */
  moveObjects(moves: readonly ObjectMove[]): void {
    if (!moves.length) {
      return;
    }
    const map = mapOfMove(this.store, moves[0]);
    if (moves[0].mapId && !map) {
      return; // the map they were dragged on is gone, and they with it
    }
    for (const move of moves) {
      const object = map?.objects.find((o) => o.id === move.objectId);
      if (map && object) {
        this.undo.moving({
          kind: 'object',
          id: object.id,
          mapId: map.id,
          x: object.x,
          y: object.y,
          rotation: object.rotation,
        });
      }
      this.objectCommands.moveObject(
        move.objectId,
        move.x,
        move.y,
        move.rotation,
        move.done,
        map?.id,
      );
    }
    const ended = moves.filter((move) => move.done);
    if (map && ended.length) {
      this.undo.moved(
        ended.map((move) => ({
          kind: 'object' as const,
          id: move.objectId,
          mapId: map.id,
          x: move.x,
          y: move.y,
          rotation: move.rotation,
        })),
      );
    }
  }
}

/** What a picture of the object is chosen for: beneath the tokens, or over them. */
function pictureOf(objectId: string, overhead = false): string {
  return `object ${objectId}${overhead ? ' over the tokens' : ''}`;
}
