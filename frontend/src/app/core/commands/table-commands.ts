import { inject, Injectable } from '@angular/core';
import { GmView, PlacedTemplate, SafetyCardKind, SheetRollKind } from '../models';
import { BoardStore } from '../board.store';

/**
 * What anyone does at the table: rolling dice, pinging a spot, following the GM's view, putting back what they
 * deleted, raising a hand, saying they are away, and playing the safety card.
 */
@Injectable({ providedIn: 'root' })
export class TableCommands {
  private readonly store = inject(BoardStore);

  /**
   * Rolls dice written like "2d6+1" on the server; the result arrives in {@link BoardStore.rolls}. A hidden roll is seen only
   * by the GM and the roller. With {@code forPcs} (GM only) the dice are rolled once for each PC on the shown map.
   */
  roll(notation: string, hidden: boolean, forPcs = false): void {
    this.store.send('roll', {
      notation,
      hidden,
      forPcs,
      mapId: forPcs ? this.store.activeMapId() : null,
      // The GM trying the players' dice in the player view: only game masters see the roll.
      preview: this.store.isGm() && this.store.viewAsPlayers(),
    });
  }

  /**
   * Rolls one die for something named by {@code label} (e.g. "Hit location of Orc"), under the id {@code id}, so the
   * caller finds its result in {@link BoardStore.rolls} when it arrives.
   */
  rollLabelled(notation: string, hidden: boolean, id: string, label: string): void {
    this.store.send('roll', {
      notation,
      hidden,
      forPcs: false,
      mapId: null,
      preview: this.store.isGm() && this.store.viewAsPlayers(),
      id,
      label,
    });
  }

  /**
   * Rolls from the sheet of a token's character (see {@link SheetRollKind}): a skill by its name, a stat by its id or a
   * weapon's damage by the id of its gear. The server reads the value from the sheet and judges the test by the
   * campaign's test rules, as hard as the campaign's {@code difficulty} of that name (null: its first) and with the
   * roller's {@code mod}; the result arrives in {@link BoardStore.rolls}.
   */
  sheetRoll(
    tokenId: string,
    kind: SheetRollKind,
    name: string,
    difficulty: string | null = null,
    mod = 0,
  ): void {
    this.store.send('sheet-roll', { tokenId, kind, name, difficulty, mod });
  }

  /** Shows a hidden roll of the dice log to everybody (GM). */
  revealRoll(id: string): void {
    this.store.send('reveal-roll', { id });
  }

  /**
   * Plays the safety card: everybody is asked, without the player's name, for what it says. Nothing shows here before
   * the server sends it back, as it does to everybody, so this screen looks like the others'.
   */
  playSafetyCard(kind: SafetyCardKind): void {
    this.store.send('safety', { kind });
  }

  /** Says the viewer is away for a moment, or back. */
  setAway(away: boolean): void {
    this.store.send('away', { away });
  }

  /** Raises the viewer's hand (last in line), or lowers it. */
  raiseHand(up: boolean): void {
    this.store.send('hand', { up });
  }

  /** Lowers a participant's hand (a GM anybody's, anyone else their own), or (GM, null) every hand. */
  lowerHand(participantId: string | null): void {
    this.store.send('hand/lower', { participantId });
  }

  /** Points at a spot on the shown map for everybody. With {@code pull} the GM also moves everybody's view there. */
  ping(x: number, y: number, pull: boolean): void {
    this.store.sendToMap('ping', { x, y, pull: pull && this.store.seesAsGm() });
  }

  /**
   * Measures with the ruler on a map, from one point to another (board pixels), its ends that many squares above the
   * ground (missing: on it), or with no points takes the measure away. {@code ended} once let go of. A player's measure
   * is shown to everybody; a GM's only with {@code shown}, which the server decides by the real role.
   */
  measure(
    mapId: string,
    line: {
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      fromElevation?: number;
      toElevation?: number;
    } | null,
    ended: boolean,
    shown: boolean,
  ): void {
    const points = line ?? { fromX: null, fromY: null, toX: null, toY: null };
    this.store.sendToMap('measure', { ...points, ended, shown }, mapId);
  }

  /**
   * Places an area template on a map, or (null) takes the viewer's away. {@code ended} once let go of. A player's is
   * shown to everybody; a GM's only with {@code shown}, which the server decides by the real role.
   */
  template(mapId: string, placed: PlacedTemplate | null, ended: boolean, shown: boolean): void {
    const fields = placed ?? {
      shape: null,
      originX: null,
      originY: null,
      originSize: null,
      originTokenId: null,
      towardX: null,
      towardY: null,
      size: null,
    };
    this.store.sendToMap('template', { ...fields, ended, shown }, mapId);
  }

  /** GM: takes away another's area template on a map; the players hear of it when they saw it ({@code shown}). */
  clearTemplate(mapId: string, participantId: string, shown: boolean): void {
    this.store.sendToMap('template/clear', { participantId, shown }, mapId);
  }

  /** A player asks to jump to where the GM is looking. The GM answers with {@link publishGmView}. */
  requestGmView(): void {
    this.store.send('gm-view/request');
  }

  /** The GM shares the map and view a player asked for; the server forwards it only if that map is revealed. */
  publishGmView(view: GmView): void {
    this.store.send('gm-view/publish', view);
  }

  /**
   * Puts back what this user deleted with {@code undoId} (see {@link UndoHistory}): the server adds it again, with its
   * own ids, and says so to everybody as it does for anything added.
   */
  restoreDeleted(undoId: string): void {
    this.store.send('undo/restore', { undoId });
  }
}
