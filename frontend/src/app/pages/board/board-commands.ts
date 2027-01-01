import { straightWalls } from '../../core/walls';
import { inject, Injectable } from '@angular/core';
import { EraserSweep, NoteMove, StrokeDraft } from '../../board/board-canvas';
import { WallPart } from '../../board/pixi/board-api';
import { BoardStore } from '../../core/board.store';
import { DrawingCommands, StrokeStyleChange } from '../../core/commands/drawing-commands';
import { NoteCommands } from '../../core/commands/note-commands';
import { WallCommands, WallStyleChange, wallPlaceOf } from '../../core/commands/wall-commands';
import { offsetTo, pointSegments, turnedAround, turnedPoints } from '../../board/geometry';
import { WALL_SNAP } from '../../board/pixi/segment-points';
import { GridSnap, gridSnap } from '../../board/grid-snap';
import {
  MapState,
  Stroke,
  Wall,
  WallCap,
  WallKind,
  WallSegment,
  WallThickness,
} from '../../core/models';
import { BoardUndo } from './board-undo';

/**
 * What the board page does to the board's drawings, walls and notes: draws and erases strokes, adds and erases walls
 * (whole, a piece, or parts of several) and moves notes, remembering what can be undone. Tokens, objects, where new
 * things go and maps' files have their own (BoardTokens, BoardObjects, BoardPlacing, BoardMapFiles). A command that
 * uploads first decides where its result goes (the map shown, the middle of the view) before the upload, as another
 * map may be shown by the time it is done. Provided by the board page; the panels reach these through BoardActions.
 */
@Injectable()
export class BoardCommands {
  private readonly store = inject(BoardStore);
  private readonly drawingCommands = inject(DrawingCommands);
  private readonly noteCommands = inject(NoteCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly undo = inject(BoardUndo);

  /** How walls and lines keep to the shown map's grid: half squares, or a hex map's corners and steps. */
  private snap(): GridSnap {
    return gridSnap(this.store.activeMap()?.gridShape);
  }

  eraseStroke(strokeId: string): void {
    this.undo.erase((undoId) => this.drawingCommands.eraseStroke(strokeId, undoId));
  }

  eraseAlong(sweep: EraserSweep): void {
    this.undo.erase((undoId) => this.drawingCommands.eraseAlong(sweep.path, sweep.radius, undoId));
  }

  eraseWall(wallId: string): void {
    this.undo.erase((undoId) => this.wallCommands.removeWall(wallId, undoId));
  }

  eraseWallPiece(wallId: string, x: number, y: number): void {
    this.undo.erase((undoId) => this.wallCommands.eraseWallPiece(wallId, x, y, undoId));
  }

  eraseWallParts(parts: readonly WallPart[]): void {
    this.undo.erase((undoId) => this.wallCommands.eraseWallParts(parts, undoId));
  }

  /**
   * A wall drawn in {@code color}, the color new walls, doors and secret doors are drawn in, as thick as
   * {@code thickness} and its ends as {@code cap} says. A door, secret door or window takes the place of the plain walls it lies along (the server cuts
   * them); Ctrl+Z takes it away and puts those walls back whole.
   */
  addWall(
    wall: {
      kind: WallKind;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
    },
    color: string,
    thickness: WallThickness = 'THIN',
    cap: WallCap = 'ROUND',
  ): void {
    const add = (undoId: string | null) => {
      const id = crypto.randomUUID();
      this.wallCommands.addWall(
        wall.kind,
        wall.x1,
        wall.y1,
        wall.x2,
        wall.y2,
        color,
        id,
        undoId,
        thickness,
        cap,
      );
      return id;
    };
    if (wall.kind === 'WALL') {
      this.undo.rememberAdded('remove-walls', [add(null)]);
    } else {
      this.undo.addDoor(() => {
        const undoId = crypto.randomUUID();
        return { ids: [add(undoId)], undoId };
      });
    }
  }

  /**
   * The walls selected with the wall select tool made to look as {@code change} says (what it leaves out stays as it
   * is); Ctrl+Z makes them look as they did.
   */
  styleWalls(walls: readonly Wall[], change: WallStyleChange): void {
    if (!walls.length) {
      return;
    }
    this.undo.wallsStyled(
      walls.map((w) => ({
        id: w.id,
        thickness: w.thickness ?? 'THIN',
        cap: w.cap ?? 'ROUND',
        color: w.color ?? '',
      })),
    );
    this.wallCommands.styleWalls(
      walls.map((w) => w.id),
      change,
    );
  }

  /** The walls selected with the wall select tool moved together, this far (board pixels); Ctrl+Z moves them back. */
  moveWalls(ids: readonly string[], dx: number, dy: number): void {
    if (!ids.length || (!dx && !dy)) {
      return;
    }
    this.undo.wallsMoved(ids, dx, dy);
    this.wallCommands.moveWalls(ids, dx, dy);
  }

  /**
   * The walls selected with the wall select tool turned together {@code degrees} clockwise, around their middle on the
   * half-square grid (see {@link turnedAround}); Ctrl+Z puts them back exactly where they were.
   */
  rotateWalls(walls: readonly Wall[], degrees: number): void {
    if (!walls.length || !degrees) {
      return;
    }
    this.undo.wallsPlaced(walls.map(wallPlaceOf));
    this.wallCommands.placeWalls(turnedAround(walls, degrees, WALL_SNAP, this.snap().pivot));
  }

  /**
   * Copies of {@code walls} (copied with the wall select tool) put with their middle at {@code at}, by whole half
   * squares, each looking as its original (a door closed, a secret door hidden); Ctrl+Z takes them all away again.
   * Sent as one command per kind and look. Returns the new walls' ids, to select them.
   */
  pasteWalls(walls: readonly Wall[], at: { x: number; y: number }): string[] {
    if (!walls.length) {
      return [];
    }
    const { dx, dy } = offsetTo(straightWalls(walls), at, WALL_SNAP, this.snap().shift);
    const groups = new Map<string, { wall: Wall; segments: (WallSegment & { id: string })[] }>();
    for (const wall of walls) {
      const key = `${wall.kind}/${wall.color}/${wall.thickness ?? 'THIN'}/${wall.cap ?? 'ROUND'}`;
      const group = groups.get(key) ?? { wall, segments: [] };
      group.segments.push({
        x1: wall.x1 + dx,
        y1: wall.y1 + dy,
        x2: wall.x2 + dx,
        y2: wall.y2 + dy,
        ...(wall.bends?.length && {
          bends: wall.bends.map((v, i) => v + (i % 2 === 0 ? dx : dy)),
        }),
        id: crypto.randomUUID(),
        copyOf: wall.id,
      });
      groups.set(key, group);
    }
    const pasteId = crypto.randomUUID();
    groups.forEach(({ wall, segments }) =>
      this.wallCommands.addWalls(
        wall.kind,
        segments,
        wall.color,
        wall.thickness ?? 'THIN',
        wall.cap ?? 'ROUND',
        pasteId,
      ),
    );
    const ids = [...groups.values()].flatMap((g) => g.segments.map((s) => s.id));
    this.undo.rememberAdded('remove-walls', ids);
    return ids;
  }

  /** The drawings selected with the line select tool made to look as {@code change} says; Ctrl+Z undoes it. */
  styleStrokes(strokes: readonly Stroke[], change: StrokeStyleChange): void {
    if (!strokes.length) {
      return;
    }
    this.undo.strokesStyled(strokes.map(({ id, color, width }) => ({ id, color, width })));
    this.drawingCommands.styleStrokes(
      strokes.map((s) => s.id),
      change,
    );
  }

  /** The drawings selected with the line select tool moved together this far; Ctrl+Z moves them back. */
  moveStrokes(ids: readonly string[], dx: number, dy: number): void {
    if (!ids.length || (!dx && !dy)) {
      return;
    }
    this.undo.strokesMoved(ids, dx, dy);
    this.drawingCommands.moveStrokes(ids, dx, dy);
  }

  /**
   * The drawings selected with the line select tool turned together {@code degrees} clockwise around their middle on
   * the half-square grid (see {@link turnedPoints}); Ctrl+Z puts them back exactly where they were.
   */
  rotateStrokes(strokes: readonly Stroke[], degrees: number): void {
    if (!strokes.length || !degrees) {
      return;
    }
    this.undo.strokesPlaced(strokes.map(({ id, points }) => ({ id, points: [...points] })));
    const turned = turnedPoints(
      strokes.map((s) => s.points),
      degrees,
      WALL_SNAP,
      this.snap().pivot,
    );
    this.drawingCommands.placeStrokes(strokes.map((s, i) => ({ id: s.id, points: turned[i] })));
  }

  /**
   * Copies of {@code strokes} (copied with the line select tool) put with their middle at {@code at}, by whole half
   * squares, each as its original (a player's drawing stays a player's); Ctrl+Z takes them all away again. Returns the
   * new drawings' ids, to select them.
   */
  pasteStrokes(strokes: readonly Stroke[], at: { x: number; y: number }): string[] {
    if (!strokes.length) {
      return [];
    }
    const { dx, dy } = offsetTo(
      strokes.flatMap((s) => pointSegments(s.points)),
      at,
      WALL_SNAP,
      this.snap().shift,
    );
    const ids = strokes.map((stroke) => {
      const id = crypto.randomUUID();
      const points = stroke.points.map((v, k) => v + (k % 2 === 0 ? dx : dy));
      this.drawingCommands.addStroke(stroke.color, stroke.width, points, id, stroke.playerDrawn);
      return id;
    });
    this.undo.rememberAdded('erase-strokes', ids);
    return ids;
  }

  /** The drawings selected with the line select tool taken away, all with one undo, as the notice offers. */
  deleteStrokes(strokes: readonly Stroke[]): void {
    if (!strokes.length) {
      return;
    }
    const ids = strokes.map((s) => s.id);
    const send = (undoId: string) =>
      ids.forEach((id) => this.drawingCommands.eraseStroke(id, undoId));
    const undoId = crypto.randomUUID();
    send(undoId);
    this.undo.deleted(
      undoId,
      strokes.length === 1 ? 'Drawing deleted' : `${strokes.length} drawings deleted`,
      send,
    );
  }

  /** The walls selected with the wall select tool taken away, all with one undo, as the notice offers. */
  deleteWalls(walls: readonly Wall[]): void {
    if (!walls.length) {
      return;
    }
    const ids = walls.map((w) => w.id);
    const send = (undoId: string) => ids.forEach((id) => this.wallCommands.removeWall(id, undoId));
    const undoId = crypto.randomUUID();
    send(undoId);
    this.undo.deleted(
      undoId,
      walls.length === 1 ? 'Wall deleted' : `${walls.length} walls deleted`,
      send,
    );
  }

  addWalls(
    kind: WallKind,
    segments: readonly WallSegment[],
    color: string,
    thickness: WallThickness = 'THIN',
    cap: WallCap = 'ROUND',
  ): void {
    const withIds = segments.map((s) => ({ ...s, id: crypto.randomUUID() }));
    this.wallCommands.addWalls(kind, withIds, color, thickness, cap);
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
    const map = mapOfMove(this.store, move);
    if (map) {
      this.noteCommands.moveNote(move.noteId, move.x, move.y, move.done, map.id);
    }
  }
}

/**
 * The map a move from the board was made on: the one it names (null when that is gone), else the one shown. A drag
 * that showing another map ended names the map it was on, which is no longer the one shown.
 */
export function mapOfMove(store: BoardStore, move: { mapId?: string }): MapState | null {
  return move.mapId
    ? (store.board()?.maps.find((m) => m.id === move.mapId) ?? null)
    : store.activeMap();
}
