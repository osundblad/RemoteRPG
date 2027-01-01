import { describe, expect, it, vi } from 'vitest';
import { setupBoardCommands as setup } from '../../../testing/board-commands';
import type { Stroke, Wall } from '../../core/models';

describe('BoardCommands', () => {
  it('erases parts of drawings under the undo id of the sweep', () => {
    const { commands, store, undo } = setup();

    commands.eraseAlong({ path: [0, 0, 10, 10], radius: 8 });

    expect(store.eraseAlong).toHaveBeenCalledWith([0, 0, 10, 10], 8, 'u1');
    // Redone, the same erase is sent again under the undo id given.
    undo.erase.mock.calls[0][0]('u2');
    expect(store.eraseAlong).toHaveBeenLastCalledWith([0, 0, 10, 10], 8, 'u2');
  });

  it('erases parts of walls under the undo id of the sweep', () => {
    const { commands, store } = setup();
    const parts = [{ id: 'w1', spans: [[0.2, 0.4] as const] }];

    commands.eraseWallParts(parts);

    expect(store.eraseWallParts).toHaveBeenCalledWith(parts, 'u1');
  });

  it('sends a door with an undo id, which Ctrl+Z puts back the walls it cut with, but a wall without', () => {
    const { commands, store, undo } = setup();

    commands.addWall({ kind: 'DOOR', x1: 0, y1: 0, x2: 70, y2: 0 }, '#654321');
    commands.addWall({ kind: 'WALL', x1: 0, y1: 0, x2: 0, y2: 70 }, '#654321');

    const [door, wall] = store.addWall.mock.calls;
    expect(door[0]).toBe('DOOR');
    expect(door[7]).toEqual(expect.any(String));
    expect(undo.addDoor.mock.results[0].value).toEqual({ ids: [door[6]], undoId: door[7] });
    expect(wall[7]).toBeNull();
    expect(undo.rememberAdded).toHaveBeenCalledExactlyOnceWith('remove-walls', [wall[6]]);

    // Redone, the door is sent again, with new ids.
    const again = undo.addDoor.mock.calls[0][0]();
    const redone = store.addWall.mock.calls[2];
    expect(redone.slice(0, 6)).toEqual(door.slice(0, 6));
    expect(again).toEqual({ ids: [redone[6]], undoId: redone[7] });
    expect(redone[6]).not.toBe(door[6]);
    expect(redone[7]).not.toBe(door[7]);
  });

  describe('drawings selected with the line select tool', () => {
    const line = (id: string, fields: Partial<Stroke> = {}): Stroke => ({
      id,
      color: '#000000',
      width: 4,
      points: [0, 0, 140, 0],
      playerDrawn: false,
      authorParticipantId: null,
      ...fields,
    });

    it('change their look, move and turn, each remembered for Ctrl+Z; nothing sent for nothing', () => {
      const { commands, store, undo } = setup();
      const a = line('a', { color: '#ff0000', width: 6 });
      const b = line('b', { points: [140, 0, 140, 70] });

      commands.styleStrokes([a, b], { width: 10 });
      commands.moveStrokes(['a'], 35, 0);
      commands.rotateStrokes([a, b], 90);
      commands.styleStrokes([], { width: 1 });
      commands.moveStrokes(['a'], 0, 0);
      commands.rotateStrokes([a], 0);

      expect(undo.strokesStyled).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', color: '#ff0000', width: 6 },
        { id: 'b', color: '#000000', width: 4 },
      ]);
      expect(store.styleStrokes).toHaveBeenCalledExactlyOnceWith(['a', 'b'], { width: 10 });
      expect(undo.strokesMoved).toHaveBeenCalledExactlyOnceWith(['a'], 35, 0);
      expect(store.moveStrokes).toHaveBeenCalledExactlyOnceWith(['a'], 35, 0);
      expect(undo.strokesPlaced).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', points: [0, 0, 140, 0] },
        { id: 'b', points: [140, 0, 140, 70] },
      ]);
      // The box 0..140 by 0..70: its middle (70, 35) on the grid.
      expect(store.placeStrokes).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', points: [105, -35, 105, 105] },
        { id: 'b', points: [105, 105, 35, 105] },
      ]);
    });

    it('are pasted as copies at a point by whole half squares, a player’s staying a player’s, taken away by one undo', () => {
      const { commands, store, undo } = setup();
      const copied = [line('a'), line('p', { points: [0, 70, 140, 70], playerDrawn: true })];

      // The middle (70, 35) to (420, 320): 350 and 285, as whole half squares 350 and 280.
      const ids = commands.pasteStrokes(copied, { x: 420, y: 320 });

      expect(store.addStroke.mock.calls).toEqual([
        ['#000000', 4, [350, 280, 490, 280], ids[0], false],
        ['#000000', 4, [350, 350, 490, 350], ids[1], true],
      ]);
      expect(undo.rememberAdded).toHaveBeenCalledExactlyOnceWith('erase-strokes', ids);
      expect(commands.pasteStrokes([], { x: 0, y: 0 })).toEqual([]);
    });

    it('are removed together, all put back by one undo, as the notice offers', () => {
      const { commands, store, undo } = setup();
      commands.deleteStrokes([line('a'), line('b')]);
      const [[, undoId]] = store.eraseStroke.mock.calls;
      expect(store.eraseStroke.mock.calls).toEqual([
        ['a', undoId],
        ['b', undoId],
      ]);
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
        undoId,
        '2 drawings deleted',
        expect.any(Function),
      );
      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(store.eraseStroke.mock.calls.slice(2)).toEqual([
        ['a', 'again'],
        ['b', 'again'],
      ]);
      commands.deleteStrokes([line('c')]);
      expect(undo.deleted).toHaveBeenLastCalledWith(
        expect.any(String),
        'Drawing deleted',
        expect.any(Function),
      );
      commands.deleteStrokes([]);
      expect(undo.deleted).toHaveBeenCalledTimes(2);
    });
  });

  describe('walls selected with the wall select tool', () => {
    const wall = (id: string, fields: Partial<Wall> = {}): Wall => ({
      id,
      x1: 0,
      y1: 0,
      x2: 70,
      y2: 0,
      kind: 'WALL',
      doorOpen: false,
      revealed: false,
      color: '#000000',
      ...fields,
    });

    it('change their look, remembering how they looked for Ctrl+Z (the default look as an empty color)', () => {
      const { commands, store, undo } = setup();
      const walls = [wall('a', { thickness: 'THICK', cap: 'BUTT' }), wall('b', { color: null })];

      commands.styleWalls(walls, { thickness: 'MEDIUM' });

      expect(store.styleWalls).toHaveBeenCalledExactlyOnceWith(['a', 'b'], { thickness: 'MEDIUM' });
      expect(undo.wallsStyled).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', thickness: 'THICK', cap: 'BUTT', color: '#000000' },
        { id: 'b', thickness: 'THIN', cap: 'ROUND', color: '' },
      ]);
      commands.styleWalls([], { cap: 'ROUND' });
      expect(store.styleWalls).toHaveBeenCalledTimes(1);
    });

    it('are moved together, remembered for Ctrl+Z to move back; not moved at all, nothing is sent', () => {
      const { commands, store, undo } = setup();

      commands.moveWalls(['a', 'b'], 35, -70);
      commands.moveWalls(['a'], 0, 0);
      commands.moveWalls([], 35, 0);

      expect(store.moveWalls).toHaveBeenCalledExactlyOnceWith(['a', 'b'], 35, -70);
      expect(undo.wallsMoved).toHaveBeenCalledExactlyOnceWith(['a', 'b'], 35, -70);
    });

    it('are turned around their middle, remembered for Ctrl+Z to put back exactly; no turn, nothing sent', () => {
      const { commands, store, undo } = setup();
      const walls = [
        wall('a', { x1: 0, y1: 0, x2: 140, y2: 0 }),
        wall('b', { x1: 140, y1: 0, x2: 140, y2: 70 }),
      ];

      commands.rotateWalls(walls, 90);
      commands.rotateWalls(walls, 0);
      commands.rotateWalls([], 15);

      expect(undo.wallsPlaced).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', x1: 0, y1: 0, x2: 140, y2: 0 },
        { id: 'b', x1: 140, y1: 0, x2: 140, y2: 70 },
      ]);
      expect(store.placeWalls).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', x1: 105, y1: -35, x2: 105, y2: 105 },
        { id: 'b', x1: 105, y1: 105, x2: 35, y2: 105 },
      ]);
    });

    it('turn and are pasted with their bends', () => {
      const { commands, store, undo } = setup();
      const bent = wall('a', { x1: 0, y1: 0, x2: 140, y2: 70, bends: [140, 0] });

      commands.rotateWalls([bent], 90);
      expect(undo.wallsPlaced).toHaveBeenCalledExactlyOnceWith([
        { id: 'a', x1: 0, y1: 0, x2: 140, y2: 70, bends: [140, 0] },
      ]);
      const [[[placed]]] = store.placeWalls.mock.calls;
      expect(placed).toEqual({ id: 'a', x1: 105, y1: -35, x2: 35, y2: 105, bends: [105, 105] });

      commands.pasteWalls([bent], { x: 420, y: 320 });
      const [[, [pasted]]] = store.addWalls.mock.calls;
      expect(pasted).toMatchObject({ x1: 350, y1: 280, x2: 490, y2: 350, bends: [490, 280] });
    });

    it('are pasted as copies looking as each did, one command per kind and look, all taken away by one undo', () => {
      const { commands, store, undo } = setup();
      const copied = [
        wall('a', { x1: 0, y1: 0, x2: 140, y2: 0, thickness: 'THICK', cap: 'BUTT' }),
        wall('b', { x1: 140, y1: 0, x2: 140, y2: 70, thickness: 'THICK', cap: 'BUTT' }),
        wall('d', { x1: 35, y1: 70, x2: 105, y2: 70, kind: 'DOOR', color: null, doorOpen: true }),
      ];

      // The middle (70, 35) to (420, 320): 350 and 285, as whole half squares 350 and 280.
      const ids = commands.pasteWalls(copied, { x: 420, y: 320 });

      // One id for the whole paste, so the server keeps the copies of one freehand wall together
      const pasteId = store.addWalls.mock.calls[0][5];
      expect(store.addWalls.mock.calls).toEqual([
        [
          'WALL',
          [
            { x1: 350, y1: 280, x2: 490, y2: 280, id: ids[0], copyOf: 'a' },
            { x1: 490, y1: 280, x2: 490, y2: 350, id: ids[1], copyOf: 'b' },
          ],
          '#000000',
          'THICK',
          'BUTT',
          pasteId,
        ],
        [
          'DOOR',
          [{ x1: 385, y1: 350, x2: 455, y2: 350, id: ids[2], copyOf: 'd' }],
          null,
          'THIN',
          'ROUND',
          pasteId,
        ],
      ]);
      expect(pasteId).toBeTruthy();
      expect(new Set(ids).size).toBe(3);
      expect(undo.rememberAdded).toHaveBeenCalledExactlyOnceWith('remove-walls', ids);
      expect(commands.pasteWalls([], { x: 0, y: 0 })).toEqual([]);
    });

    it('are removed together, all put back by one undo, as the notice offers', () => {
      const { commands, store, undo } = setup();

      commands.deleteWalls([wall('a'), wall('b')]);

      const [[, undoId]] = store.removeWall.mock.calls;
      expect(store.removeWall.mock.calls).toEqual([
        ['a', undoId],
        ['b', undoId],
      ]);
      expect(undo.deleted).toHaveBeenCalledExactlyOnceWith(
        undoId,
        '2 walls deleted',
        expect.any(Function),
      );
      undo.deleted.mock.calls[0][2]('again'); // redone
      expect(store.removeWall.mock.calls.slice(2)).toEqual([
        ['a', 'again'],
        ['b', 'again'],
      ]);
      commands.deleteWalls([wall('c')]);
      expect(undo.deleted).toHaveBeenLastCalledWith(
        expect.any(String),
        'Wall deleted',
        expect.any(Function),
      );
      commands.deleteWalls([]);
      expect(undo.deleted).toHaveBeenCalledTimes(2);
    });
  });

  describe('a move the board says the map of', () => {
    function withMoves() {
      const made = setup();
      const moves = { moveToken: vi.fn(), moveNote: vi.fn() };
      Object.assign(made.store, moves);
      return { ...made, ...moves };
    }

    it('settles a token on the map it was dragged on, once another map is shown', () => {
      const { tokens, moveToken, undo, shownMap } = withMoves();
      shownMap.set('m2');

      tokens.moveToken({ tokenId: 'pip', x: 200, y: 300, rotation: 0, done: true, mapId: 'm1' });

      expect(moveToken).toHaveBeenCalledWith('pip', 200, 300, 0, true, 'm1', undefined, {});
      expect(undo.moving).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pip', mapId: 'm1', x: 105 }),
      );
      expect(undo.moved).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'pip', mapId: 'm1', x: 200, y: 300 }),
      );
    });

    it('settles a note on the map it was dragged on', () => {
      const { commands, moveNote, shownMap } = withMoves();
      shownMap.set('m2');

      commands.moveNote({ noteId: 'clue', x: 10, y: 20, done: true, mapId: 'm1' });

      expect(moveNote).toHaveBeenCalledWith('clue', 10, 20, true, 'm1');
    });

    it('sends nothing for a map that is gone, and to the map shown when none is said', () => {
      const { commands, objects, tokens, moveToken, moveNote, undo } = withMoves();

      tokens.moveToken({ tokenId: 'pip', x: 1, y: 2, rotation: 0, done: true, mapId: 'gone' });
      commands.moveNote({ noteId: 'clue', x: 1, y: 2, done: true, mapId: 'gone' });
      objects.moveObjects([
        { objectId: 'chest', x: 1, y: 2, rotation: 0, done: true, mapId: 'gone' },
      ]);
      expect(moveToken).not.toHaveBeenCalled();
      expect(moveNote).not.toHaveBeenCalled();
      expect(undo.moving).not.toHaveBeenCalled();

      tokens.moveToken({ tokenId: 'pip', x: 1, y: 2, rotation: 0, done: true });
      expect(moveToken).toHaveBeenCalledWith('pip', 1, 2, 0, true, 'm1', undefined, {});
    });

    it("says that walls stop the GM's drop, and that it places a PC, when so", () => {
      const { tokens, moveToken } = withMoves();

      tokens.moveToken({
        tokenId: 'pip',
        x: 1,
        y: 2,
        rotation: 0,
        done: true,
        wallsStop: true,
        placed: true,
      });

      expect(moveToken).toHaveBeenCalledWith('pip', 1, 2, 0, true, 'm1', undefined, {
        wallsStop: true,
        placed: true,
      });
    });

    it('sends the waypoints of a drag on with its move', () => {
      const { tokens, moveToken } = withMoves();
      const waypoints = [{ x: 70, y: 140 }];

      tokens.moveToken({ tokenId: 'pip', x: 1, y: 2, rotation: 0, done: true, waypoints });

      expect(moveToken).toHaveBeenCalledWith('pip', 1, 2, 0, true, 'm1', waypoints, {});
    });
  });
});
