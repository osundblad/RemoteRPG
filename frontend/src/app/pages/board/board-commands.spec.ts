import { describe, expect, it, vi } from 'vitest';
import { setupBoardCommands as setup } from '../../../testing/board-commands';

describe('BoardCommands', () => {
  it('erases parts of drawings under the undo id of the sweep', () => {
    const { commands, store } = setup();

    commands.eraseAlong({ path: [0, 0, 10, 10], radius: 8 });

    expect(store.eraseAlong).toHaveBeenCalledWith([0, 0, 10, 10], 8, 'u1');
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
    expect(undo.rememberAdded).toHaveBeenNthCalledWith(
      1,
      'remove-walls',
      [door[6]],
      undefined,
      door[7],
    );
    expect(wall[7]).toBeNull();
    expect(undo.rememberAdded).toHaveBeenNthCalledWith(
      2,
      'remove-walls',
      [wall[6]],
      undefined,
      null,
    );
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

      expect(moveToken).toHaveBeenCalledWith('pip', 200, 300, 0, true, 'm1');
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
      expect(moveToken).toHaveBeenCalledWith('pip', 1, 2, 0, true, 'm1');
    });
  });
});
