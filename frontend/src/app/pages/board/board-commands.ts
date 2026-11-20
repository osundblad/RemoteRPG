import { inject, Injectable } from '@angular/core';
import { NoteMove, ObjectMove, StrokeDraft, TokenMove } from '../../board/board-canvas';
import { freeSpots } from '../../board/free-spots';
import { NewObject, ObjectPictureFile } from '../../board/panels/object-panel';
import { normalizeDegrees } from '../../board/pixi-board';
import { apiError } from '../../core/api-error';
import { BoardStore } from '../../core/board.store';
import {
  ImportableToken,
  MapObject,
  MapState,
  NewToken,
  Token,
  UpdateTokenCommand,
  WallKind,
  WallSegment,
} from '../../core/models';
import { BoardSelection } from './board-selection';
import { BoardUndo } from './board-undo';
import { lazyBoardView } from './board-view';

/** How far apart new tokens are put, in board pixels, so they do not land on top of each other (see freeSpots). */
const SPREAD = 80;

/**
 * What the board page does to the board: adds, changes, moves and removes tokens, objects, drawings, walls and notes,
 * remembering what can be undone, and uploads pictures. A command that uploads first decides where its result goes
 * (the map shown, the middle of the view) before the upload, as another map may be shown by the time it is done.
 * Provided by the board page; the panels reach these through BoardActions.
 */
@Injectable()
export class BoardCommands {
  private readonly store = inject(BoardStore);
  private readonly selection = inject(BoardSelection);
  private readonly undo = inject(BoardUndo);
  private readonly view = lazyBoardView();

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
      this.store.moveObject(objectId, object.x, object.y, normalizeDegrees(rotation), true);
    }
  }

  /** Turns a token to an absolute angle in degrees, keeping it where it is. */
  rotateTokenTo(tokenId: string, rotation: number): void {
    const token = this.store.activeMap()?.tokens.find((t) => t.id === tokenId);
    if (token) {
      this.store.moveToken(tokenId, token.x, token.y, normalizeDegrees(rotation), true);
    }
  }

  /** Uploads the image if a new one was chosen, then places the object in the middle of the view. */
  async addObject(object: NewObject): Promise<void> {
    // Where it goes is decided now: another map may be shown by the time the picture is uploaded.
    const mapId = this.store.activeMap()?.id;
    const center = this.view().viewCenter();
    let imageId = object.imageId;
    if (object.image) {
      try {
        imageId = await this.store.uploadImage(object.image, 'OBJECT');
      } catch (e) {
        this.store.lastError.set(uploadFailure('object image', e));
        return;
      }
    }
    // A GM naming an Object "Chair [1-4]" adds one object per number in the range.
    const names = expandRange(object.name);
    names.forEach((name) => {
      this.store.addObject(
        {
          name,
          imageId,
          x: center.x,
          y: center.y,
          width: object.width,
          height: object.height,
          round: object.round,
          color: object.color,
        },
        mapId,
      );
    });
  }

  /** Puts the objects of a zip from the object generator page on the map, hidden, around the middle of the view. */
  async importObjects(file: File): Promise<void> {
    const center = this.view().viewCenter();
    try {
      await this.store.importObjects(file, center.x, center.y);
    } catch (e) {
      this.store.lastError.set(uploadFailure('objects', e));
    }
  }

  async setObjectPicture({ objectId, file }: ObjectPictureFile): Promise<void> {
    try {
      const imageId = await this.store.uploadImage(file, 'OBJECT');
      const object = this.store.activeMap()?.objects.find((o) => o.id === objectId);
      if (object) {
        this.store.updateObject({
          objectId,
          name: object.name ?? '',
          imageId,
          width: object.width,
          height: object.height,
          playersCanMove: object.playersCanMove,
          revealed: object.revealed,
          blocksVision: object.blocksVision,
          round: object.round,
          color: object.color,
          description: object.description ?? '',
          visionLimit: object.visionLimit,
          opacity: object.opacity,
        });
      }
    } catch (e) {
      this.store.lastError.set(uploadFailure('object image', e));
    }
  }

  /**
   * Removes the objects whose trash button was pressed (one, or all those selected in the list) at once, unasked: the
   * notice's Undo, or Ctrl+Z, brings them back.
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
      this.store.removeObject(object.id, undoId);
      if (this.selection.selectedObjectId() === object.id) {
        this.selection.selectedObjectId.set(null);
      }
    }
  }

  moveToken(move: TokenMove): void {
    const mapId = this.store.activeMap()?.id;
    const token = this.store.activeMap()?.tokens.find((t) => t.id === move.tokenId);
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
    this.store.moveToken(move.tokenId, move.x, move.y, move.rotation, move.done);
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
    const mapId = this.store.activeMap()?.id;
    const object = this.store.activeMap()?.objects.find((o) => o.id === move.objectId);
    if (mapId && object) {
      this.undo.moving({
        kind: 'object',
        id: object.id,
        mapId,
        x: object.x,
        y: object.y,
        rotation: object.rotation,
      });
    }
    this.store.moveObject(move.objectId, move.x, move.y, move.rotation, move.done);
    if (mapId && move.done) {
      this.undo.moved({
        kind: 'object',
        id: move.objectId,
        mapId,
        x: move.x,
        y: move.y,
        rotation: move.rotation,
      });
    }
  }

  /** GM: gives these PCs the shown map's default vision (the Map section's Activate all). */
  activateVision(tokenIds: readonly string[]): void {
    const radius = this.store.activeMap()?.defaultVisionRadius;
    if (radius) {
      tokenIds.forEach((id) => this.store.setVision(id, radius));
    }
  }

  eraseStroke(strokeId: string): void {
    this.store.eraseStroke(strokeId, this.undo.eraseUndoId());
  }

  eraseWall(wallId: string): void {
    this.store.removeWall(wallId, this.undo.eraseUndoId());
  }

  eraseWallPiece(wallId: string, x: number, y: number): void {
    this.store.eraseWallPiece(wallId, x, y, this.undo.eraseUndoId());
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
    this.store.addWall(wall.kind, wall.x1, wall.y1, wall.x2, wall.y2, color, id);
    this.undo.rememberAdded('remove-walls', [id]);
  }

  addWalls(kind: WallKind, segments: readonly WallSegment[], color: string): void {
    const withIds = segments.map((s) => ({ ...s, id: crypto.randomUUID() }));
    this.store.addWalls(kind, withIds, color);
    this.undo.rememberAdded(
      'remove-walls',
      withIds.map((s) => s.id),
    );
  }

  addStroke(draft: StrokeDraft): void {
    const id = crypto.randomUUID();
    this.store.addStroke(draft.color, draft.width, draft.points, id);
    this.undo.rememberAdded('erase-strokes', [id]);
  }

  moveNote(move: NoteMove): void {
    this.store.moveNote(move.noteId, move.x, move.y, move.done);
  }

  async uploadMap(file: File): Promise<void> {
    try {
      await this.store.setMapImage(file);
    } catch {
      this.store.lastError.set(
        'Could not upload the map. Use a PNG, JPEG, GIF or WebP image under 100 MB.',
      );
    }
  }

  async chooseBackground(imageId: string): Promise<void> {
    try {
      await this.store.setMapImageFromExisting(imageId);
    } catch {
      this.store.lastError.set('Could not set the background from the chosen image.');
    }
  }

  async clearBackground(): Promise<void> {
    try {
      await this.store.clearMapImage();
    } catch {
      this.store.lastError.set('Could not remove the background.');
    }
  }

  async addToken(token: NewToken): Promise<void> {
    // A GM naming an NPC "Orc [2-5]" adds one token per number in the range. Each goes on a free place near the
    // middle of the view, so new tokens do not land on top of those there. Where they go is decided now: another
    // map may be shown by the time the picture is uploaded.
    const map = this.store.activeMap();
    const labels = token.type === 'NPC' ? expandRange(token.label) : [token.label];
    const spots = freeSpots(this.view().viewCenter(), labels.length, map?.tokens ?? [], SPREAD);
    let imageId: string | null = token.imageId;
    if (token.image) {
      try {
        imageId = await this.store.uploadImage(token.image);
      } catch (e) {
        this.store.lastError.set(uploadFailure('token image', e));
        return;
      }
    }
    labels.forEach((label, i) => {
      this.store.addToken(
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
  }

  /** Copies the chosen tokens from other maps onto the shown one, keeping their look, owner and description. */
  importTokens(ids: string[]): void {
    const center = this.view().viewCenter();
    this.store.copyTokens(ids, center.x, center.y);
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
      const imageId = await this.store.uploadImage(file);
      // Read the token again after the upload: its label or colour may have changed meanwhile.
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
      this.store.updateToken(command, map?.id);
    }
  }

  /** Removes a token at once, unasked: the notice's Undo, or Ctrl+Z, brings it back (with its sheet). */
  removeToken(tokenId: string): void {
    const token = this.allTokens().find((t) => t.id === tokenId);
    if (!token) {
      return;
    }
    const undoId = crypto.randomUUID();
    this.store.removeToken(token.id, undoId);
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

/**
 * Expands a name like "Orc [2-5]" into ["Orc 2", "Orc 3", "Orc 4", "Orc 5"]. Returns the original label (trimmed)
 * when there is no valid ascending range. The count is capped so a huge range cannot flood the board.
 */
export function expandRange(label: string): string[] {
  const match = label.match(/^(.*?)\[(!)?(\d+)-(\d+)](.*)$/);
  if (!match) {
    return [label.trim()];
  }
  const [, before, hideRange, fromText, toText, after] = match;
  const from = Number(fromText);
  const to = Number(toText);
  if (to < from || to - from >= 50) {
    return [label.trim()];
  }
  const names: string[] = [];
  for (let n = from; n <= to; n++) {
    if (hideRange === '!') {
      names.push(`${before}${after}`.trim());
    } else {
      names.push(`${before}${n}${after}`.trim());
    }
  }
  return names;
}

/** Why an image upload failed, in the server's words when it gave any, e.g. that the file is not a supported image. */
export function uploadFailure(what: string, error: unknown): string {
  const failed = apiError(error);
  let reason: string | undefined;
  if (failed) {
    if (failed.unreachable) {
      reason = 'the server cannot be reached';
    } else if (failed.tooLarge) {
      reason = 'the file is larger than 100 MB';
    } else {
      reason = failed.message ?? `the server answered ${failed.status}`;
    }
  } else if (error instanceof Error && error.message) {
    reason = error.message;
  }
  return reason ? `Could not upload the ${what}: ${reason}` : `Could not upload the ${what}.`;
}
