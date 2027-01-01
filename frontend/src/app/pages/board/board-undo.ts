import { DestroyRef, inject, Injectable } from '@angular/core';
import {
  Added,
  AddedKind,
  addedLabel,
  JoinedPc,
  Placement,
  Replay,
  UndoHistory,
  UndoStep,
  WallStyleBefore,
} from '../../board/undo-history';
import { namesText } from '../../board/pc-arrival';
import { BoardStore } from '../../core/board.store';
import { DrawingCommands, StrokePlace } from '../../core/commands/drawing-commands';
import { FloorCommands } from '../../core/commands/floor-commands';
import { ObjectCommands } from '../../core/commands/object-commands';
import { TableCommands } from '../../core/commands/table-commands';
import { TokenCommands } from '../../core/commands/token-commands';
import {
  WallCommands,
  WallPlace,
  WallStyleChange,
  wallPlaceOf,
} from '../../core/commands/wall-commands';
import { errorText } from '../../core/api-error';
import { JourneyCommands } from '../../core/commands/journey-commands';
import { TravelCommands, TravelStep } from '../../core/commands/travel-commands';
import { Floor, MapState, TravelHexes } from '../../core/models';
import { unpainted } from '../../travel/land';
import { siteName } from '../../travel/site-kinds';
import { NoteCommands } from '../../core/commands/note-commands';
import { NoticeService } from '../../ui/notices';

/** Erasing that goes on within this many milliseconds is one undo step, as one sweep of the eraser. */
const ERASE_GROUP_MS = 1_000;

/** How near where it was put a PC counts as still there, in board pixels. */
const SAME_PLACE = 1;

/**
 * What was done here that can be undone (moves and turns, deletions, drawings and walls), for Ctrl+Z (Cmd+Z on a
 * Mac) to undo and Ctrl+Shift+Z (Cmd+Shift+Z) to redo, and the notice that offers to undo a deletion (one at a time).
 * Provided by the board page.
 */
@Injectable()
export class BoardUndo {
  private readonly store = inject(BoardStore);
  private readonly drawingCommands = inject(DrawingCommands);
  private readonly floorCommands = inject(FloorCommands);
  private readonly noteCommands = inject(NoteCommands);
  private readonly objectCommands = inject(ObjectCommands);
  private readonly tableCommands = inject(TableCommands);
  private readonly tokenCommands = inject(TokenCommands);
  private readonly wallCommands = inject(WallCommands);
  private readonly journeyCommands = inject(JourneyCommands);
  private readonly travelCommands = inject(TravelCommands);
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
    return this.step('undo');
  }

  /** Redoes what was undone last on the shown map, if it can still be done again; true when there was one. */
  redoLast(): boolean {
    return this.step('redo');
  }

  /**
   * Undoes or redoes the newest step on the shown map that can still be done, skipping those with nothing left to
   * do, and keeps the step that goes back again (redoes what it undid, or undoes what it redid).
   */
  private step(way: 'undo' | 'redo'): boolean {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return false;
    }
    const take = () => (way === 'undo' ? this.history.undo(mapId) : this.history.redo(mapId));
    for (let step = take(); step; step = take()) {
      const done = this.apply(step);
      if (done) {
        if (done.back && way === 'undo') {
          this.history.undone(done.back);
        } else if (done.back) {
          this.history.redone(done.back);
        }
        if (done.back && done.notice) {
          // What a notice told of, done or undone: say so, with the way back.
          this.showNotice({ step: done.back, ...done.notice });
        }
        return true;
      }
    }
    return false;
  }

  /**
   * Does one step: puts a moved thing back, asks the server to put back what was deleted, erases drawings and walls
   * made here, or deletes again what was put back. Gives the step that goes back again, read off the map before it is
   * changed (null when it cannot be done again), or null when there is nothing left of it to do (a moved token
   * deleted since, say). With {@code notice}, what to tell of it, offering the step back: taking away what was added,
   * putting back what a notice said was deleted, and doing either again.
   */
  private apply(step: UndoStep): Applied | null {
    if (this.undoNotice?.step === step) {
      this.dropNotice();
    }
    const map = this.store.board()?.maps.find((m) => m.id === step.mapId);
    switch (step.kind) {
      case 'restore':
        this.tableCommands.restoreDeleted(step.undoId);
        if (!step.again?.length) {
          return { back: null };
        }
        return {
          back: {
            kind: 'delete-again',
            mapId: step.mapId,
            label: step.label,
            again: step.again,
            told: step.told,
          },
          ...(step.told ? { notice: { text: `Undone: ${step.label}`, action: 'Redo' } } : {}),
        };
      case 'delete-again': {
        const undoId = crypto.randomUUID();
        step.again.forEach((send) => send(undoId));
        return {
          back: {
            kind: 'restore',
            mapId: step.mapId,
            undoId,
            label: step.label,
            again: step.again,
            told: step.told,
          },
          ...(step.told ? { notice: { text: step.label, action: 'Undo' } } : {}),
        };
      }
      case 'move': {
        if (!map || map.id !== this.store.activeMap()?.id) {
          return null;
        }
        const back: Placement[] = [];
        let locked = 0;
        for (const p of step.placements) {
          const token = p.kind === 'token' ? map.tokens.find((t) => t.id === p.id) : undefined;
          if (token) {
            back.push({ ...p, x: token.x, y: token.y, rotation: token.rotation });
            // Undo and redo pass walls, and explore nothing on the way.
            this.tokenCommands.moveToken(p.id, p.x, p.y, p.rotation, true, map.id, [], {
              placed: true,
            });
            continue;
          }
          const object = p.kind === 'object' ? map.objects.find((o) => o.id === p.id) : undefined;
          if (object?.locked) {
            locked++; // the server would refuse it
          } else if (object) {
            back.push({ ...p, x: object.x, y: object.y, rotation: object.rotation });
            this.objectCommands.moveObject(p.id, p.x, p.y, p.rotation, true);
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
        if (!back.length && !locked) {
          return null;
        }
        return { back: back.length ? { kind: 'move', mapId: step.mapId, placements: back } : null };
      }
      case 'erase-strokes': {
        const left = step.ids.filter((id) => map?.strokes.some((s) => s.id === id));
        return this.takeAway(step.mapId, left, (id, undoId) =>
          this.drawingCommands.eraseStroke(id, undoId),
        );
      }
      case 'remove-walls': {
        const left = step.ids.filter((id) => map?.walls.some((w) => w.id === id));
        if (!step.undoId) {
          return this.takeAway(step.mapId, left, (id, undoId) =>
            this.wallCommands.removeWall(id, undoId),
          );
        }
        // A door: taken away, and the walls it cut whole again; redone, it is added again and cuts them again.
        left.forEach((id) => this.wallCommands.removeWall(id));
        this.tableCommands.restoreDeleted(step.undoId);
        return {
          back: step.addAgain
            ? { kind: 'add-again', mapId: step.mapId, addAgain: step.addAgain }
            : null,
        };
      }
      case 'add-again': {
        const back = step.addAgain();
        return back ? { back } : null;
      }
      case 'take-added':
        return map && map.id === this.store.activeMap()?.id ? this.takeAdded(map, step) : null;
      case 'restore-added':
        this.tableCommands.restoreDeleted(step.undoId);
        return {
          back: {
            kind: 'take-added',
            mapId: step.mapId,
            things: step.things,
            ...(step.fresh ? { fresh: true } : {}),
          },
          notice: { text: `Undone: ${step.label} removed`, action: 'Undo' },
        };
      case 'remove-objects': {
        const left = step.ids.filter((id) => map?.objects.some((o) => o.id === id));
        return this.takeAway(step.mapId, left, (id, undoId) =>
          this.objectCommands.removeObject(id, undoId),
        );
      }
      case 'remove-floors': {
        const left = step.ids.filter((id) => map?.floors?.some((f) => f.id === id));
        return this.takeAway(step.mapId, left, (id, undoId) =>
          this.floorCommands.removeFloor(id, undoId),
        );
      }
      case 'wall-style': {
        // Those still there, each group that looked alike as it did.
        const groups = new Map<string, { ids: string[]; change: WallStyleChange }>();
        const back: WallStyleBefore[] = [];
        for (const wall of step.walls) {
          const now = map?.walls.find((w) => w.id === wall.id);
          if (!now) {
            continue;
          }
          back.push({
            id: now.id,
            thickness: now.thickness ?? 'THIN',
            cap: now.cap ?? 'ROUND',
            color: now.color ?? '',
          });
          const key = `${wall.thickness}/${wall.cap}/${wall.color}`;
          const group = groups.get(key) ?? {
            ids: [],
            change: { thickness: wall.thickness, cap: wall.cap, color: wall.color },
          };
          group.ids.push(wall.id);
          groups.set(key, group);
        }
        groups.forEach(({ ids, change }) => this.wallCommands.styleWalls(ids, change));
        return back.length
          ? { back: { kind: 'wall-style', mapId: step.mapId, walls: back } }
          : null;
      }
      case 'stroke-style': {
        // Those still there, each in one go: a drawing's look is its color and width.
        const back: { id: string; color: string; width: number }[] = [];
        for (const { id, color, width } of step.strokes) {
          const now = map?.strokes.find((s) => s.id === id);
          if (now) {
            back.push({ id, color: now.color, width: now.width });
            this.drawingCommands.styleStrokes([id], { color, width });
          }
        }
        return back.length
          ? { back: { kind: 'stroke-style', mapId: step.mapId, strokes: back } }
          : null;
      }
      case 'stroke-move': {
        const left = step.ids.filter((id) => map?.strokes.some((s) => s.id === id));
        if (!left.length) {
          return null;
        }
        this.drawingCommands.moveStrokes(left, -step.dx, -step.dy);
        return { back: { ...step, ids: left, dx: -step.dx, dy: -step.dy } };
      }
      case 'stroke-place': {
        const back: StrokePlace[] = [];
        const left = step.strokes.filter((place) => {
          const now = map?.strokes.find((s) => s.id === place.id);
          if (now) {
            back.push({ id: now.id, points: [...now.points] });
          }
          return !!now;
        });
        if (!left.length) {
          return null;
        }
        this.drawingCommands.placeStrokes(left);
        return { back: { kind: 'stroke-place', mapId: step.mapId, strokes: back } };
      }
      case 'wall-place': {
        const back: WallPlace[] = [];
        const left = step.walls.filter((place) => {
          const now = map?.walls.find((w) => w.id === place.id);
          if (now) {
            back.push(wallPlaceOf(now));
          }
          return !!now;
        });
        if (!left.length) {
          return null;
        }
        this.wallCommands.placeWalls(left);
        return { back: { kind: 'wall-place', mapId: step.mapId, walls: back } };
      }
      case 'wall-move': {
        const left = step.ids.filter((id) => map?.walls.some((w) => w.id === id));
        if (!left.length) {
          return null;
        }
        this.wallCommands.moveWalls(left, -step.dx, -step.dy);
        return { back: { ...step, ids: left, dx: -step.dx, dy: -step.dy } };
      }
      case 'elevation': {
        const token = map?.tokens.find((t) => t.id === step.tokenId);
        if (!token) {
          return null;
        }
        this.tokenCommands.setTokenElevation(step.tokenId, step.before, step.mapId);
        return { back: { ...step, before: token.elevation ?? 0 } };
      }
      case 'land': {
        if (!map?.travel) {
          return null;
        }
        const now = unpainted(map.travel, step.before);
        this.travelCommands.paint(step.mapId, step.before);
        return { back: { kind: 'land', mapId: step.mapId, before: now } };
      }
      case 'travel': {
        const back = this.travelCommands.do(step.mapId, step.step);
        if (!back) {
          return null;
        }
        const undone = !step.undone;
        const { told } = step;
        const again = { back: { ...step, step: back, undone } };
        if (told) {
          return {
            ...again,
            notice: undone
              ? { text: `Undone: ${told}`, action: 'Redo' }
              : { text: told, action: 'Undo' },
          };
        }
        // Undoing a site's adding takes what was typed in it since too: say so, with the way back.
        return back.does === 'site' && back.site && step.step.does === 'site' && !step.step.site
          ? { ...again, notice: { text: `${siteName(back.site)} removed`, action: 'Redo' } }
          : again;
      }
      case 'journey':
        // Not to be redone: the party can be sent the same way again.
        this.journeyCommands
          .undo(step.mapId, step.journeyId)
          .catch((e) => this.store.showError(errorText(e, 'Could not take the journey back.')));
        return { back: null };
      case 'join':
        return map && map.id === this.store.activeMap()?.id ? this.bring(map, step) : null;
      case 'floor-edit': {
        const now = map?.floors?.find((f) => f.id === step.floor.id);
        if (!now) {
          return null;
        }
        // Its place in the stack is as it is now: restacking is not undone.
        this.floorCommands.updateFloor({ ...step.floor, stackOrder: now.stackOrder });
        return { back: { kind: 'floor-edit', mapId: step.mapId, floor: now } };
      }
    }
  }

  /** Paints hexes of a travel map: one step, undone by painting what they were before. */
  paintLand(mapId: string, hexes: TravelHexes): void {
    const travel = this.store.board()?.maps.find((m) => m.id === mapId)?.travel;
    if (travel) {
      this.history.push({ kind: 'land', mapId, before: unpainted(travel, hexes) });
      this.travelCommands.paint(mapId, hexes);
    }
  }

  /** Does something on a travel map, as one step; {@code told} in a notice with Undo, unless it is left out. */
  travel(mapId: string, step: TravelStep, told?: string): void {
    const back = this.travelCommands.do(mapId, step);
    if (!back) {
      return;
    }
    const undo: UndoStep = { kind: 'travel', mapId, step: back, ...(told ? { told } : {}) };
    this.history.push(undo);
    if (told) {
      this.showNotice({ step: undo, text: told });
    }
  }

  /** The party's journey is over: one step, taken back whole by the server; {@code told} in a notice with Undo. */
  traveled(mapId: string, journeyId: string, told: string): void {
    const undo: UndoStep = { kind: 'journey', mapId, journeyId };
    this.history.push(undo);
    this.showNotice({ step: undo, text: told });
  }

  /** Brings PCs from the corner to the party and turns their vision on, telling so with Undo. */
  joinParty(step: Extract<UndoStep, { kind: 'join' }>): void {
    const map = this.store.activeMap();
    const done = map?.id === step.mapId ? this.bring(map, { ...step, undone: true }) : null;
    if (done?.back && done.notice) {
      this.history.push(done.back);
      this.showNotice({ step: done.back, ...done.notice });
    }
  }

  /**
   * Puts PCs that joined the party back in the corner, or (once {@code undone}) brings them to the party again. A PC
   * never sees from the corner on the way: its vision goes off before it goes back, and on once it is with the party.
   * One moved since is left where it is, saying so, as its player may have played on.
   */
  private bring(map: MapState, step: Extract<UndoStep, { kind: 'join' }>): Applied | null {
    const toParty = !!step.undone;
    const there = step.joined.filter((pc) => map.tokens.some((t) => t.id === pc.id));
    if (!there.length) {
      return null;
    }
    const stands = (pc: JoinedPc) => {
      const now = map.tokens.find((t) => t.id === pc.id)!;
      const at = toParty ? pc.corner : pc.party;
      return Math.hypot(now.x - at.x, now.y - at.y) < SAME_PLACE;
    };
    const left = there.filter(stands);
    if (left.length < there.length) {
      const moved = namesText(there.filter((pc) => !stands(pc)).map((pc) => pc.name));
      this.store.showError(`${moved} moved since, and stays there.`);
    }
    if (!left.length) {
      return { back: null };
    }
    for (const pc of left) {
      const rotation = map.tokens.find((t) => t.id === pc.id)!.rotation ?? 0;
      const to = toParty ? pc.party : pc.corner;
      if (!toParty) {
        this.tokenCommands.setVision(pc.id, 0);
      }
      // Put there rather than walked: nothing is explored on the way.
      this.tokenCommands.moveToken(pc.id, to.x, to.y, rotation, true, map.id, [], { placed: true });
      if (toParty) {
        this.tokenCommands.setVision(pc.id, pc.visionRadius);
      }
    }
    const label = `${namesText(left.map((pc) => pc.name))} joined the party`;
    return {
      back: { ...step, joined: left, undone: !toParty },
      notice: toParty
        ? { text: `${label}.`, action: 'Undo' }
        : { text: `Undone: ${label}`, action: 'Redo' },
    };
  }

  /**
   * Takes away the PCs/NPCs, objects or notes added (those still there) under a new undo id, so that redoing it has
   * the server put them back as they were. Those used since are left, saying why: a PC/NPC in the fight (taking it
   * away would take it out of the turn order, which putting it back does not mend) and a PC/NPC or object not where it
   * landed (moved by someone else: one's own moves are newer steps, undone first). A note is moved by the GM alone,
   * and its moves are no steps of their own, so it goes wherever it is.
   */
  private takeAdded(
    map: MapState,
    step: Extract<UndoStep, { kind: 'take-added' }>,
  ): Applied | null {
    const there: Record<AddedKind, readonly { id: string; x: number; y: number; name: string }[]> =
      {
        token: map.tokens.map((t) => ({ ...t, name: t.label })),
        object: map.objects.map((o) => ({ ...o, name: o.name || 'Object' })),
        note: map.notes.map((n) => ({ ...n, name: n.title.trim() || 'Note' })),
      };
    const fighting = new Set(map.combat?.entries.flatMap((e) => e.tokenIds) ?? []);
    const left: { thing: Added; name: string; used: boolean }[] = [];
    for (const thing of step.things) {
      const now = there[thing.of].find((t) => t.id === thing.id);
      if (now) {
        const moved = thing.of !== 'note' && (now.x !== thing.x || now.y !== thing.y);
        const used =
          moved || fighting.has(thing.id) || (!!step.fresh && this.isOnOtherMap(map, thing.id));
        left.push({ thing, name: now.name, used });
      }
    }
    if (!left.length) {
      return null;
    }
    const used = left.filter((l) => l.used);
    if (used.length) {
      this.store.showError(
        usedSince(
          used.some((u) => u.thing.of === 'token'),
          used.map((u) => u.name),
        ),
      );
    }
    const free = left.filter((l) => !l.used);
    if (!free.length) {
      return { back: null };
    }
    const label = addedLabel(free.map((f) => f.name));
    const things = free.map((f) => f.thing);
    const undoId = crypto.randomUUID();
    things.forEach(({ of, id }) =>
      of === 'token'
        ? this.tokenCommands.removeToken(id, undoId)
        : of === 'object'
          ? this.objectCommands.removeObject(id, undoId)
          : this.noteCommands.removeNote(id, undoId),
    );
    return {
      back: {
        kind: 'restore-added',
        mapId: step.mapId,
        label,
        undoId,
        things,
        ...(step.fresh ? { fresh: true } : {}),
      },
      notice: { text: `${label} removed`, action: 'Redo' },
    };
  }

  /** Whether the character of a token of the map has one on another map too. */
  private isOnOtherMap(map: MapState, tokenId: string): boolean {
    const who = map.tokens.find((t) => t.id === tokenId)?.characterId;
    const others = (this.store.board()?.maps ?? []).filter((m) => m.id !== map.id);
    return !!who && others.some((m) => m.tokens.some((t) => t.characterId === who));
  }

  /**
   * Takes away what was made here ({@code ids}, those still there) with {@code remove}, under a new undo id, so that
   * redoing it has the server put it back as it was; null when none is left.
   */
  private takeAway(
    mapId: string,
    ids: string[],
    remove: (id: string, undoId: string) => void,
  ): { back: UndoStep } | null {
    if (!ids.length) {
      return null;
    }
    const send: Replay = (undoId) => ids.forEach((id) => remove(id, undoId));
    const undoId = crypto.randomUUID();
    send(undoId);
    return { back: { kind: 'restore', mapId, undoId, label: '', again: [send] } };
  }

  /**
   * Something was deleted with {@code undoId} on the shown map: Ctrl+Z, or the notice's Undo, asks the server to put
   * it back, and Ctrl+Shift+Z then sends the deletion again ({@code again}, under a new undo id). Or on
   * {@code mapId}, where it can be undone once that is shown.
   */
  deleted(
    undoId: string,
    text: string,
    again: Replay | null,
    mapId = this.store.activeMap()?.id,
  ): void {
    if (!mapId) {
      return;
    }
    this.showNotice({ step: this.restorable(undoId, text, again, mapId), text });
  }

  /**
   * Something was done on {@code mapId} that the server keeps under {@code undoId}, and that the page tells of itself,
   * with a button for something else than Undo: Ctrl+Z undoes it as {@link deleted} does.
   */
  done(undoId: string, text: string, again: Replay, mapId: string): void {
    this.restorable(undoId, text, again, mapId);
  }

  private restorable(undoId: string, label: string, again: Replay | null, mapId: string): UndoStep {
    const step: UndoStep = {
      kind: 'restore',
      mapId,
      undoId,
      label,
      told: true,
      ...(again ? { again: [again] } : {}),
    };
    this.history.push(step);
    return step;
  }

  /**
   * Something of the campaign's on no map (a handout, a clock) was deleted, kept by the server under {@code undoId}:
   * the notice offers to put it back, and then to delete it again ({@code again}, under a new undo id), and so on;
   * Ctrl+Z (which undoes what was done on the map shown) does not.
   */
  deletedOffMap(undoId: string, text: string, again: Replay | null = null): void {
    this.showNotice({
      step: {
        kind: 'restore',
        mapId: '',
        undoId,
        label: text,
        told: true,
        ...(again ? { again: [again] } : {}),
      },
      text,
      noticeOnly: true,
    });
  }

  /** Offers to do the step (Undo, or Redo) in a notice, in place of the one offered before. */
  private showNotice({
    step,
    text,
    noticeOnly,
    action = 'Undo',
  }: {
    step: UndoStep;
    text: string;
    noticeOnly?: boolean;
    action?: 'Undo' | 'Redo';
  }): void {
    this.dropNotice();
    const id = this.notices.info(text, {
      label: action,
      run: () => {
        this.undoNotice = null;
        if (step.kind === 'take-added' && !this.showMapOf(step)) {
          return; // Ctrl+Z has it still
        }
        const way = noticeOnly ? null : this.history.take(step);
        if (noticeOnly || way) {
          const done = this.apply(step);
          const back = done?.back;
          if (back && way === 'undo') {
            this.history.undone(back);
          } else if (back && way === 'redo') {
            this.history.redone(back);
          }
          if (back && done.notice) {
            // The same card offers the way back again.
            this.showNotice({ step: back, ...done.notice, noticeOnly });
          }
        }
      },
    });
    this.undoNotice = { id, step };
  }

  /**
   * Shows the map of what was added, which is undone there; whether it can be. In the player view it cannot, as the
   * GM does not see all of it: that is said.
   */
  private showMapOf({ mapId }: UndoStep): boolean {
    if (this.store.viewAsPlayers()) {
      this.store.showError('Leave the player view to undo that.');
      return false;
    }
    const maps = this.store.board()?.maps ?? [];
    if (this.store.activeMap()?.id !== mapId && maps.some(({ id }) => id === mapId)) {
      this.store.selectMap(mapId);
    }
    return true;
  }

  private dropNotice(): void {
    if (this.undoNotice) {
      this.notices.dismiss(this.undoNotice.id);
      this.undoNotice = null;
    }
  }

  /**
   * Erases with {@code send}, under the undo id of the erase just before it while the eraser keeps going (within a
   * second, on the same map), so a whole sweep of the eraser is undone at once, and redone at once by sending each of
   * its erases again.
   */
  erase(send: Replay): void {
    const mapId = this.store.activeMap()?.id ?? '';
    const now = Date.now();
    const last = this.lastErase;
    if (!last || last.mapId !== mapId || now - last.at > ERASE_GROUP_MS) {
      this.lastErase = { undoId: crypto.randomUUID(), mapId, at: now };
    } else {
      last.at = now;
    }
    const undoId = this.lastErase!.undoId;
    this.history.push({ kind: 'restore', mapId, undoId, label: 'Erased', again: [send] });
    send(undoId);
  }

  /**
   * Drawings, walls, floors or objects made here, with the ids made for them, so Ctrl+Z can erase them again (the
   * server keeping them, for Ctrl+Shift+Z to put back).
   */
  rememberAdded(
    kind: 'erase-strokes' | 'remove-walls' | 'remove-floors' | 'remove-objects',
    ids: string[],
    mapId = this.store.activeMap()?.id,
  ): void {
    if (mapId) {
      this.history.push({ kind, mapId, ids });
    }
  }

  /**
   * PCs/NPCs or objects are about to be added on {@code mapId} (the shown map by default): gives the request id to send
   * with each command that adds them, so that Ctrl+Z takes away what they added, as one step, and Ctrl+Shift+Z puts it
   * back (a {@link RecordAdding}). {@code fresh}: they are new to a party of a travel map. {@code told}: what a notice
   * with Undo says of how many were added, once the server has added them.
   */
  adding(
    mapId = this.store.activeMap()?.id,
    fresh = false,
    told?: (count: number) => string,
  ): (of: 'token' | 'object') => string | undefined {
    if (!mapId) {
      return () => undefined;
    }
    const step: Extract<UndoStep, { kind: 'take-added' }> = {
      kind: 'take-added',
      mapId,
      things: [],
      ...(fresh ? { fresh } : {}),
    };
    // Kept now, in the order things were done; it is filled in as the server says what was added.
    this.history.push(step);
    return (of) =>
      this.store.whenAdded((things) => {
        step.things.push(...things.map((t) => ({ ...t, of })));
        if (told && things.length) {
          this.showNotice({ step, text: told(step.things.length) });
        }
      });
  }

  /**
   * PCs/NPCs, objects or notes were added on {@code mapId} (the shown map by default) with these ids and places, as
   * one step that Ctrl+Z takes away (see {@link adding}).
   */
  added(things: Added[], mapId = this.store.activeMap()?.id): void {
    if (mapId && things.length) {
      this.history.push({ kind: 'take-added', mapId, things: [...things] });
    }
  }

  /**
   * Adds a door, secret door or window on the shown map with {@code add}, which sends it with new ids and gives them,
   * and the undo id under which the server puts aside the walls it cuts: Ctrl+Z takes it away and puts those walls
   * back whole, Ctrl+Shift+Z adds it again the same way.
   */
  addDoor(add: () => { ids: string[]; undoId: string }): void {
    const mapId = this.store.activeMap()?.id;
    if (!mapId) {
      return;
    }
    const added = (): UndoStep => ({ kind: 'remove-walls', mapId, ...add(), addAgain: added });
    this.history.push(added());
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
  floorEdited(before: Floor, mapId = this.store.activeMap()?.id): void {
    if (mapId) {
      this.history.push({ kind: 'floor-edit', mapId, floor: before });
    }
  }
}

/** Why added things were not taken away: used since they were added (see {@code BoardUndo.takeAdded}). */
function usedSince(tokens: boolean, names: string[]): string {
  const how = tokens ? 'used' : 'moved';
  const instead = tokens ? ' Delete it from its row instead.' : '';
  return names.length === 1
    ? `${names[0]} has been ${how} since it was added, so it was not removed.${instead}`
    : `${names.length} of them have been ${how} since they were added, so they were not removed.${instead.replace('it from its row', 'them from their rows')}`;
}

/** What doing a step did: the step that goes back again, and what to tell of it, if anything (see {@code apply}). */
interface Applied {
  back: UndoStep | null;
  notice?: { text: string; action: 'Undo' | 'Redo' };
}
