import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { downloadBlob, safeFileName } from '../../core/download';
import {
  EraserSweep,
  NoteMove,
  ObjectMove,
  StrokeDraft,
  TokenMove,
} from '../../board/board-canvas';
import { AddedToMap, AddToMap, MadeText } from '../../board/add-to-map';
import { freeSpots, Spot } from '../../board/free-spots';
import {
  areaSpots,
  objectRect,
  PlacementKind,
  placementAreas,
  tokenKind,
  tokenRect,
} from '../../board/placement-areas';
import { restacked, stackEnds, StackPlace } from '../../board/object-menu';
import { NewObject, ObjectPictureFile } from '../../board/panels/object-panel';
import { objectCommand } from '../../board/panels/object/object-editor';
import { normalizeDegrees } from '../../board/pixi-board';
import { WallPart } from '../../board/pixi/board-api';
import { failure, uploadFailure } from '../../core/upload-failure';
import { loadPicture, mapPicture, vttFile } from '../../board/map-picture';
import { BoardStore } from '../../core/board.store';
import { CampaignImages } from '../../core/commands/campaign-images';
import { DrawingCommands } from '../../core/commands/drawing-commands';
import { MapCommands } from '../../core/commands/map-commands';
import { NoteCommands } from '../../core/commands/note-commands';
import { ObjectCommands } from '../../core/commands/object-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import { WallCommands } from '../../core/commands/wall-commands';
import { expandRange } from '../../core/range-names';
import { mayRemoveToken } from '../../core/token-rules';
import {
  ImportableToken,
  MapObject,
  MapState,
  PlacementArea,
  NewToken,
  Token,
  UpdateTokenCommand,
  MapExportOptions,
  VttImported,
  VttImportOptions,
  WallKind,
  WallSegment,
} from '../../core/models';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';
import { NOTICE_FADE_MS, NOTICE_SHOWN_MS } from '../../board/notice-time';

/** How far apart new tokens are put, in board pixels, so they do not land on top of each other (see freeSpots). */
const SPREAD = 80;

/** What a placement area is called in the notice, for one thing and for several. */
const AREA_WORDS: Record<PlacementKind, { one: string; many: string }> = {
  pc: { one: 'PC', many: 'PCs' },
  npc: { one: 'NPC', many: 'NPCs' },
  object: { one: 'object', many: 'objects' },
};

/**
 * The notice's words for what was added out of view: by name for one thing, else how many of each kind, and in which
 * area.
 */
export function placedText(counts: Record<PlacementKind, number>, name: string | null): string {
  const kinds = (['pc', 'npc', 'object'] as const).filter((kind) => counts[kind] > 0);
  const total = kinds.reduce((sum, kind) => sum + counts[kind], 0);
  if (kinds.length === 1) {
    const words = AREA_WORDS[kinds[0]];
    if (total === 1) {
      return `${name ?? `A new ${words.one}`} is in the ${words.one} area.`;
    }
    return `${total} new ${words.many} are in the ${words.one} area.`;
  }
  const parts = kinds.map((kind) => {
    const n = counts[kind];
    return `${n} new ${n === 1 ? AREA_WORDS[kind].one : AREA_WORDS[kind].many}`;
  });
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} are in their placement areas.`;
}

/** The field of a map that holds each kind's own placement area. */
const AREA_FIELDS = {
  pc: 'pcArea',
  npc: 'npcArea',
  object: 'objectArea',
} as const satisfies Record<PlacementKind, keyof MapState>;

/** Where new things went, when that is outside the view: the notice offers to show them. */
export interface PlacedNotice {
  text: string;
  x: number;
  y: number;
}

/**
 * What the board page does to the board: adds, changes, moves and removes tokens, objects, drawings, walls and notes,
 * remembering what can be undone, and uploads pictures. A command that uploads first decides where its result goes
 * (the map shown, the middle of the view) before the upload, as another map may be shown by the time it is done.
 * Provided by the board page; the panels reach these through BoardActions.
 */
@Injectable()
export class BoardCommands {
  private readonly store = inject(BoardStore);
  private readonly adder = inject(AddToMap);
  private readonly campaignImages = inject(CampaignImages);
  private readonly drawingCommands = inject(DrawingCommands);
  private readonly mapCommands = inject(MapCommands);
  private readonly noteCommands = inject(NoteCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly selection = inject(BoardSelection);
  private readonly undo = inject(BoardUndo);
  private readonly view = lazyBoardView();

  /**
   * Says where new PCs, NPCs or objects went when it is out of view, with a button to show them; fades away after a
   * while ({@link NOTICE_SHOWN_MS}).
   */
  readonly placedNotice = signal<PlacedNotice | null>(null);
  /** The notice is in the last part of its time, fading away. */
  readonly placedFading = signal(false);
  private placedNoticeTimer: ReturnType<typeof setTimeout> | undefined;
  private placedFadeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // The notice's timers would otherwise run on after the board is left.
    inject(DestroyRef).onDestroy(() => this.stopPlacedTimers());
  }

  /** The GM is editing the shown map's placement areas: they show on the board, to drag and resize. */
  readonly editingAreas = signal(false);

  /** Shows the placement areas on the board for the GM to move and resize, or hides them. */
  setEditingAreas(on: boolean): void {
    this.editingAreas.set(on);
  }

  /**
   * Stores where the shown map puts new PCs, NPCs or objects; null goes back to the default area. The other areas stay
   * as they are: a map's own, or the default.
   */
  setPlacementArea(kind: PlacementKind, area: PlacementArea | null): void {
    const map = this.store.activeMap();
    if (!map) {
      return;
    }
    const areas = {
      pcArea: map.pcArea ?? null,
      npcArea: map.npcArea ?? null,
      objectArea: map.objectArea ?? null,
    };
    areas[AREA_FIELDS[kind]] = area;
    this.mapCommands.setPlacementAreas(areas);
  }

  /** The notice's Show button: centres the view on where the new things went. */
  showPlaced(): void {
    const notice = this.placedNotice();
    if (notice) {
      this.view().centerOn(notice.x, notice.y);
      this.dismissPlaced();
    }
  }

  dismissPlaced(): void {
    this.stopPlacedTimers();
    this.placedNotice.set(null);
  }

  private stopPlacedTimers(): void {
    clearTimeout(this.placedNoticeTimer);
    clearTimeout(this.placedFadeTimer);
    this.placedFading.set(false);
  }

  /** What the notice showing now counts, per kind, and the name of what it is about while that is one thing. */
  private placed: { counts: Record<PlacementKind, number>; name: string | null } | null = null;

  /**
   * Tells where new things went when none of them is in view, so that adding one off screen does not look like nothing
   * happened. {@code names} are what was added, of one kind (null for things without one). While the notice shows, more
   * added out of view join it, so adding several one after the other gives one notice that counts them all; its Show
   * button goes to the latest.
   */
  private announce(
    kind: PlacementKind,
    names: readonly (string | null)[],
    spots: readonly Spot[],
  ): void {
    const rect = this.view().viewRect();
    if (!rect || !spots.length || !names.length) {
      return;
    }
    const inView = (p: Spot) =>
      p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
    if (spots.some(inView)) {
      return;
    }
    const before = this.placedNotice() ? this.placed : null;
    const counts = { pc: 0, npc: 0, object: 0, ...before?.counts };
    counts[kind] += names.length;
    const total = counts.pc + counts.npc + counts.object;
    this.placed = { counts, name: total === 1 ? names[0] : null };
    this.stopPlacedTimers();
    this.placedNotice.set({
      text: placedText(counts, this.placed.name),
      x: spots[0].x,
      y: spots[0].y,
    });
    this.placedFadeTimer = setTimeout(
      () => this.placedFading.set(true),
      NOTICE_SHOWN_MS - NOTICE_FADE_MS,
    );
    this.placedNoticeTimer = setTimeout(() => this.dismissPlaced(), NOTICE_SHOWN_MS);
  }

  /**
   * The GM may mark any PC or NPC as acted or in a state; a player only the ones they control. A GM viewing the board
   * as the players gets the players' rights here too.
   */
  mayMark(token: Token): boolean {
    return (
      this.store.seesAsGm() ||
      (!!token.ownerParticipantId &&
        token.ownerParticipantId === this.store.viewer()?.participantId)
    );
  }

  /** Whether the viewer may remove the token, as its row's trash button does (see {@link mayRemoveToken}). */
  mayRemoveToken(token: Token): boolean {
    return mayRemoveToken(
      token,
      this.store.viewer(),
      this.store.board()?.settings.playersAddTokens ?? false,
    );
  }

  /** Whoever may drag a token may turn it: the GM, and players their own PCs, or every PC when the GM allows it. */
  mayMoveToken(token: Token): boolean {
    const me = this.store.viewer();
    return (
      me?.role === 'GM' ||
      (token.type === 'PC' &&
        (!!this.store.board()?.settings.playersMoveAnyPc ||
          token.ownerParticipantId === me?.participantId))
    );
  }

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

  /** Turns a token to an absolute angle in degrees, keeping it where it is. */
  rotateTokenTo(tokenId: string, rotation: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token) {
      this.tokenCommands.moveToken(tokenId, token.x, token.y, normalizeDegrees(rotation), true);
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
        imageId = await this.campaignImages.uploadImage(object.image, 'OBJECT');
      } catch (e) {
        this.store.lastError.set(uploadFailure('object image', e));
        return;
      }
    }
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
      );
    });
    this.announce('object', names, spots);
  }

  /** Adds what forms of table projects made to the shown map; null while there is none. */
  addMade(texts: readonly MadeText[]): AddedToMap | null {
    const added = this.adder.add(texts);
    added?.placed.forEach(({ kind, names, spots }) => this.announce(kind, names, spots));
    return added;
  }

  /**
   * Puts the objects of a zip from the object generator page on the map, hidden, in rows from the top left corner of
   * the map's objects area.
   */
  async importObjects(file: File): Promise<void> {
    const map = this.store.activeMap();
    const area = map ? placementAreas(map).object : null;
    try {
      if (area) {
        const added = await this.objectCommands.importObjects(file, area.x, area.y, true);
        this.announce(
          'object',
          Array.from({ length: added }, () => null),
          [{ x: area.x + area.width / 2, y: area.y + area.height / 2 }],
        );
      } else {
        const center = this.view().viewCenter();
        await this.objectCommands.importObjects(file, center.x, center.y);
      }
    } catch (e) {
      this.store.lastError.set(uploadFailure('objects', e));
    }
  }

  async setObjectPicture({ objectId, file, overhead }: ObjectPictureFile): Promise<void> {
    try {
      const imageId = await this.campaignImages.uploadImage(file, 'OBJECT');
      const object = this.store.activeMap()?.objects.find((o) => o.id === objectId);
      if (object) {
        this.objectCommands.updateObject(
          objectCommand(object, overhead ? { overheadImageId: imageId } : { imageId }),
        );
      }
    } catch (e) {
      this.store.lastError.set(uploadFailure('object image', e));
    }
  }

  /**
   * Removes the objects whose trash button was pressed (one, or all those selected in the list), or those selected
   * (Ctrl+Delete), at once, unasked: the notice's Undo, or Ctrl+Z, brings them back.
   */
  removeObjects(objects: readonly MapObject[]): void {
    const undoId = crypto.randomUUID();
    if (objects.length) {
      this.undo.deleted(
        undoId,
        objects.length === 1 ? `${objects[0].name} deleted` : `${objects.length} objects deleted`,
      );
    }
    for (const object of objects) {
      this.objectCommands.removeObject(object.id, undoId);
    }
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

  moveToken(move: TokenMove): void {
    const map = this.mapOf(move);
    if (move.mapId && !map) {
      return; // the map it was dragged on is gone, and the token with it
    }
    const mapId = map?.id;
    const token = map?.tokens.find((t) => t.id === move.tokenId);
    if (mapId && token) {
      this.undo.moving({
        kind: 'token',
        id: token.id,
        mapId,
        x: token.x,
        y: token.y,
        rotation: token.rotation ?? 0,
      });
    }
    this.tokenCommands.moveToken(move.tokenId, move.x, move.y, move.rotation, move.done, mapId);
    if (mapId && move.done) {
      this.undo.moved({
        kind: 'token',
        id: move.tokenId,
        mapId,
        x: move.x,
        y: move.y,
        rotation: move.rotation,
      });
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
    const map = this.mapOf(moves[0]);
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

  /** GM: gives these PCs the shown map's default vision (the Map section's Activate all). */
  activateVision(tokenIds: readonly string[]): void {
    const radius = this.store.activeMap()?.defaultVisionRadius;
    if (radius) {
      tokenIds.forEach((id) => this.tokenCommands.setVision(id, radius));
    }
  }

  eraseStroke(strokeId: string): void {
    this.drawingCommands.eraseStroke(strokeId, this.undo.eraseUndoId());
  }

  eraseAlong(sweep: EraserSweep): void {
    this.drawingCommands.eraseAlong(sweep.path, sweep.radius, this.undo.eraseUndoId());
  }

  eraseWall(wallId: string): void {
    this.wallCommands.removeWall(wallId, this.undo.eraseUndoId());
  }

  eraseWallPiece(wallId: string, x: number, y: number): void {
    this.wallCommands.eraseWallPiece(wallId, x, y, this.undo.eraseUndoId());
  }

  eraseWallParts(parts: readonly WallPart[]): void {
    this.wallCommands.eraseWallParts(parts, this.undo.eraseUndoId());
  }

  /** A wall drawn in {@code color}, the color new walls, doors and secret doors are drawn in. */
  addWall(
    wall: {
      kind: WallKind;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    },
    color: string,
  ): void {
    const id = crypto.randomUUID();
    this.wallCommands.addWall(wall.kind, wall.x1, wall.y1, wall.x2, wall.y2, color, id);
    this.undo.rememberAdded('remove-walls', [id]);
  }

  addWalls(kind: WallKind, segments: readonly WallSegment[], color: string): void {
    const withIds = segments.map((s) => ({ ...s, id: crypto.randomUUID() }));
    this.wallCommands.addWalls(kind, withIds, color);
    this.undo.rememberAdded(
      'remove-walls',
      withIds.map((s) => s.id),
    );
  }

  addStroke(draft: StrokeDraft): void {
    const id = crypto.randomUUID();
    this.drawingCommands.addStroke(draft.color, draft.width, draft.points, id);
    this.undo.rememberAdded('erase-strokes', [id]);
  }

  moveNote(move: NoteMove): void {
    const map = this.mapOf(move);
    if (map) {
      this.noteCommands.moveNote(move.noteId, move.x, move.y, move.done, map.id);
    }
  }

  /**
   * The map a move from the board was made on: the one it names (null when that is gone), else the one shown. A drag
   * that showing another map ended names the map it was on, which is no longer the one shown.
   */
  private mapOf(move: { mapId?: string }): MapState | null {
    return move.mapId
      ? (this.store.board()?.maps.find((m) => m.id === move.mapId) ?? null)
      : this.store.activeMap();
  }

  async uploadMap(file: File): Promise<void> {
    try {
      await this.mapCommands.setMapImage(file);
    } catch {
      this.store.lastError.set(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 100 MB.',
      );
    }
  }

  /** Makes a map what a Universal VTT file holds; what that was, or null (with the reason shown) when it failed. */
  async importVtt(
    mapId: string,
    file: File,
    options: VttImportOptions,
  ): Promise<VttImported | null> {
    try {
      const floors = this.store.board()?.maps.find((m) => m.id === mapId)?.floors?.length ?? 0;
      if (options.keepFloors || !floors) {
        return await this.mapCommands.importVtt(mapId, file, options);
      }
      const undoId = crypto.randomUUID();
      const imported = await this.mapCommands.importVtt(mapId, file, { ...options, undoId });
      this.undo.deleted(undoId, floors === 1 ? 'Floor removed' : `${floors} floors removed`, mapId);
      return imported;
    } catch (e) {
      this.store.lastError.set(uploadFailure('map', e));
      return null;
    }
  }

  /** Offers a map as a file for download; whether that worked (the reason is shown when not). */
  async exportMap(mapId: string, options: MapExportOptions): Promise<boolean> {
    const map = this.store.board()?.maps.find((m) => m.id === mapId);
    if (!map) {
      return false;
    }
    try {
      const name = safeFileName(map.name, 'map');
      if (options.format === 'rrpg') {
        const file = await this.mapCommands.exportMap(mapId, options.npcs, options.pcs);
        downloadBlob(`${name}.rrpgmap.zip`, file);
      } else {
        const document = await this.mapCommands.exportVtt(mapId, options.hidden);
        const picture = await mapPicture(map, options, (id) =>
          loadPicture(this.store.imageUrl(id)),
        );
        downloadBlob(`${name}.dd2vtt`, await vttFile(document, picture, options.pixelsPerSquare));
      }
      return true;
    } catch (e) {
      this.store.lastError.set(failure('export the map', e));
      return false;
    }
  }

  /** Adds the map of a file of our own to the campaign; whether that worked (the reason is shown when not). */
  async importMap(file: File): Promise<boolean> {
    try {
      await this.mapCommands.importMap(file);
      return true;
    } catch (e) {
      this.store.lastError.set(failure('import the map', e));
      return false;
    }
  }

  async chooseBackground(imageId: string): Promise<void> {
    try {
      await this.mapCommands.setMapImageFromExisting(imageId);
    } catch {
      this.store.lastError.set('Could not set the background from the chosen image.');
    }
  }

  async clearBackground(): Promise<void> {
    try {
      await this.mapCommands.clearMapImage();
    } catch {
      this.store.lastError.set('Could not remove the background.');
    }
  }

  async addToken(token: NewToken): Promise<void> {
    // A GM naming an NPC "Orc [2-5]" adds one token per number in the range. Each goes on a free square of the map's
    // PC or NPC area, so new tokens neither land on top of those there nor in the middle of the play (where a PC
    // would see what the players should not yet). Where they go is decided now: another map may be shown by the time
    // the picture is uploaded.
    const map = this.store.activeMap();
    const labels = token.type === 'NPC' ? expandRange(token.label) : [token.label];
    const spots = map
      ? areaSpots(
          placementAreas(map)[tokenKind(token.type)],
          map,
          labels.map(() => ({ width: 1, height: 1 })),
          map.tokens.map(tokenRect),
        )
      : freeSpots(this.view().viewCenter(), labels.length, [], SPREAD);
    let imageId: string | null = token.imageId;
    if (token.image) {
      try {
        imageId = await this.campaignImages.uploadImage(token.image);
      } catch (e) {
        this.store.lastError.set(uploadFailure('token image', e));
        return;
      }
    }
    labels.forEach((label, i) => {
      this.tokenCommands.addToken(
        {
          type: token.type,
          label,
          description: token.description,
          x: spots[i].x,
          y: spots[i].y,
          color: token.color,
          // The server assigns players' own tokens to them whatever is sent here.
          ownerParticipantId: token.ownerParticipantId,
          imageId,
          sheet: token.sheet ?? null,
        },
        map?.id,
      );
    });
    this.announce(tokenKind(token.type), labels, spots);
  }

  /**
   * Copies the chosen tokens from other maps onto the shown one, keeping their look, owner and description: PCs to
   * free squares of the map's PC area, NPCs to its NPC area.
   */
  importTokens(ids: string[]): void {
    const map = this.store.activeMap();
    if (!map) {
      return;
    }
    const sources = new Map(
      (this.store.board()?.maps ?? []).flatMap((m) => m.tokens).map((t) => [t.id, t] as const),
    );
    const areas = placementAreas(map);
    const occupied = map.tokens.map(tokenRect);
    const positions: Spot[] = ids.map(() => this.view().viewCenter());
    for (const kind of ['pc', 'npc'] as const) {
      const indexes = ids
        .map((id, i) => ({ token: sources.get(id), i }))
        .filter(({ token }) => token && tokenKind(token.type) === kind)
        .map(({ i }) => i);
      const spots = areaSpots(
        areas[kind],
        map,
        indexes.map(() => ({ width: 1, height: 1 })),
        occupied,
      );
      indexes.forEach((index, n) => (positions[index] = spots[n]));
      occupied.push(...spots.map(tokenRect)); // the areas may overlap
      this.announce(
        kind,
        indexes.map((i) => sources.get(ids[i])!.label),
        spots,
      );
    }
    const center = this.view().viewCenter();
    this.tokenCommands.copyTokens(ids, center.x, center.y, positions);
  }

  editToken(tokenId: string, label: string): void {
    this.changeToken(tokenId, { label });
  }

  setTokenColor(tokenId: string, color: string): void {
    this.changeToken(tokenId, { color });
  }

  async setTokenPicture(tokenId: string, file: File): Promise<void> {
    if (!this.allTokens().some((t) => t.id === tokenId)) {
      return;
    }
    try {
      const imageId = await this.campaignImages.uploadImage(file);
      // Read the token again after the upload: its label or color may have changed meanwhile.
      this.changeToken(tokenId, { imageId });
    } catch (e) {
      this.store.lastError.set(uploadFailure('token image', e));
    }
  }

  /** Reuses an already stored token image as the token's picture (no re-upload). */
  setTokenImage(tokenId: string, imageId: string): void {
    this.changeToken(tokenId, { imageId });
  }

  clearTokenPicture(tokenId: string): void {
    this.changeToken(tokenId, { imageId: null });
  }

  /**
   * Sends a change to the named token, keeping its other fields as they are now. By id, never the selection: a name
   * field sends its value on blur, which comes after the click that selected another token.
   */
  private changeToken(tokenId: string, change: TokenChange): void {
    // To the token's own map, which need not be the one shown now (after a picture's upload, say).
    const map = this.store.board()?.maps.find((m) => m.tokens.some((t) => t.id === tokenId));
    const command = tokenUpdate(map?.tokens ?? [], tokenId, change);
    if (command) {
      this.tokenCommands.updateToken(command, map?.id);
    }
  }

  /** Removes a token at once, unasked: the notice's Undo, or Ctrl+Z, brings it back (with its sheet). */
  removeToken(tokenId: string): void {
    const token = this.allTokens().find((t) => t.id === tokenId);
    if (!token) {
      return;
    }
    const undoId = crypto.randomUUID();
    this.tokenCommands.removeToken(token.id, undoId);
    this.undo.deleted(undoId, `${token.label} deleted`);
    if (this.selection.selectedId() === token.id) {
      this.selection.selectedId.set(null);
    }
  }

  /** Every token on every map the caller has (the GM has them all). */
  private allTokens(): Token[] {
    return (this.store.board()?.maps ?? []).flatMap((m) => m.tokens);
  }
}

/** The fields of a token that {@link tokenUpdate} changes. */
export type TokenChange = Partial<Pick<UpdateTokenCommand, 'label' | 'color' | 'imageId'>>;

/**
 * The update that applies a change to the token with this id, its other fields as they are in `tokens`; null when it
 * is not there (any more).
 */
export function tokenUpdate(
  tokens: readonly Token[],
  tokenId: string,
  change: TokenChange,
): UpdateTokenCommand | null {
  const token = tokens.find((t) => t.id === tokenId);
  return token
    ? { tokenId, label: token.label, color: token.color, imageId: token.imageId, ...change }
    : null;
}

/**
 * The characters on other maps that are not on the active one yet, one token each, whatever their copies are called.
 */
export function importableTokens(maps: MapState[], activeMapId: string): ImportableToken[] {
  const here = new Set(
    maps.find((m) => m.id === activeMapId)?.tokens.map((t) => t.characterId ?? t.id),
  );
  const result: ImportableToken[] = [];
  for (const map of maps) {
    if (map.id === activeMapId) {
      continue;
    }
    for (const token of map.tokens) {
      const character = token.characterId ?? token.id;
      if (!here.has(character)) {
        here.add(character);
        result.push({ id: token.id, label: token.label, type: token.type, mapName: map.name });
      }
    }
  }
  return result;
}
