import { inject, Injectable } from '@angular/core';
import { withTokenElevation, withTokenPosition } from '../board-state';
import { AddTokenCommand, Light, StairsGoing, UpdateTokenCommand } from '../models';
import { BoardStore } from '../board.store';

/** What a move of a token says besides where it goes. */
export interface MoveChoices {
  /** A GM's: walls stop the token, as they stop the players'. */
  wallsStop?: true;
  /**
   * The token is put where it lands rather than walked there, so nothing is explored on its way: a move undone or
   * redone, or a PC the GM takes out of the area new PCs are put in.
   */
  placed?: true;
}

/**
 * Tokens on the shown map: adding and copying them, moving, editing, owning, revealing and removing them, and
 * what they see.
 */
@Injectable({ providedIn: 'root' })
export class TokenCommands {
  private readonly store = inject(BoardStore);

  /**
   * Adds a token to the shown map, or to the map given (e.g. the one shown when its picture began to upload). With a
   * {@code requestId} ({@link BoardStore.whenAdded}), the server says what it added.
   */
  addToken(command: AddTokenCommand, mapId = this.store.activeMap()?.id, requestId?: string): void {
    this.store.sendToMap('token/add', command, mapId, requestId);
  }

  /**
   * GM only: copies tokens from other maps onto the shown one, as the same characters: each to its place in
   * {@code positions} (in the order of the ids), or side by side from (x, y) without them. With a {@code requestId}
   * ({@link BoardStore.whenAdded}), the server says what it added.
   */
  copyTokens(
    tokenIds: readonly string[],
    x: number,
    y: number,
    positions: { x: number; y: number }[] | null = null,
    requestId?: string,
  ): void {
    this.store.sendToMap('token/copy', { tokenIds, x, y, positions }, undefined, requestId);
  }

  /**
   * Takes a PC or NPC up or down the stairs it stands on; the server finds where it arrives. It keeps where it stood
   * under {@code undoId} for {@link TableCommands.restoreDeleted}.
   */
  takeStairs(tokenId: string, objectId: string, way: StairsGoing, undoId: string): void {
    this.store.sendToMap('stairs/take', { tokenId, objectId, way, undoId });
  }

  /** GM only: who controls a PC, on whichever map its token is. */
  assignOwner(tokenId: string, ownerParticipantId: string | null): void {
    const map = this.store.board()?.maps.find((m) => m.tokens?.some((t) => t.id === tokenId));
    this.store.sendToMap(
      'token/assign',
      { tokenId, ownerParticipantId },
      map?.id ?? this.store.activeMap()?.id,
    );
  }

  /** Renames the token and sets its description, color and picture; the GM, or a player for a token they own. */
  updateToken(command: UpdateTokenCommand, mapId = this.store.activeMap()?.id): void {
    this.store.sendToMap('token/update', command, mapId);
  }

  /** With an {@code undoId} the server keeps the token (and the sheet that goes with it) for {@link TableCommands.restoreDeleted}. */
  removeToken(tokenId: string, undoId: string | null = null): void {
    this.store.sendToMap('token/remove', { tokenId, undoId });
  }

  /** GM only: how far a token sees, and how far of that in the dark (left out, it stays as it is). */
  setVision(tokenId: string, visionRadius: number, darkSight?: number): void {
    this.store.sendToMap('token/vision', { tokenId, visionRadius, darkSight });
  }

  /** The light a token carries; null for none. */
  setTokenLight(tokenId: string, light: Light | null): void {
    this.store.sendToMap('token/light', { tokenId, light });
  }

  /**
   * Shows a token this high above the ground (in squares) here only, before it is sent: keys held change it many times
   * a second, and each change builds on the one before.
   */
  showTokenElevation(tokenId: string, elevation: number, mapId: string): void {
    this.store.updateBoard((board) => withTokenElevation(board, mapId, tokenId, elevation));
  }

  /** How high a token is above the ground, in squares (below it when negative): shown here at once, and sent. */
  setTokenElevation(tokenId: string, elevation: number, mapId: string): void {
    this.showTokenElevation(tokenId, elevation, mapId);
    this.store.sendToMap('token/elevation', { tokenId, elevation }, mapId);
  }

  /** GM only: shows an NPC to the players or hides it from them again. */
  setTokenRevealed(tokenId: string, revealed: boolean): void {
    this.store.sendToMap('token/reveal', { tokenId, revealed });
  }

  /**
   * Moves and turns a token and relays it; rotation is in degrees, clockwise. {@code done} persists it on the server.
   * Only where it ends up goes into the {@link BoardStore.board}: the board canvas shows a token being dragged or turned under
   * the pointer by itself, and putting each step into the board (as often as every 40 ms) had the page and the whole
   * board drawn again for every one of them. It goes to {@code mapId}, the shown map unless given: a drag ended by
   * showing another map is settled on the map it was on. {@code waypoints} are the spots a drag goes by on its way, in
   * order: where walls stop the players' tokens, the server stops each leg as it would a straight drag. {@code how} is
   * what else the move says.
   */
  moveToken(
    tokenId: string,
    x: number,
    y: number,
    rotation: number,
    done: boolean,
    mapId = this.store.activeMap()?.id,
    waypoints: readonly { x: number; y: number }[] = [],
    how: MoveChoices = {},
  ): void {
    if (!mapId) {
      return;
    }
    if (done) {
      this.store.updateBoard((board) => withTokenPosition(board, mapId, tokenId, x, y, rotation));
    }
    this.store.markLocalDrag(tokenId, done, { x, y, wallsStop: how.wallsStop });
    const way = waypoints.length ? { waypoints: waypoints.map((w) => ({ x: w.x, y: w.y })) } : {};
    this.store.sendToMap('token/move', { tokenId, x, y, rotation, done, ...way, ...how }, mapId);
  }
}
