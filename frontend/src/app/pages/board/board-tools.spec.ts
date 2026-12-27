import { computed, signal, WritableSignal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardTools, mayHold } from './board-tools';
import { BoardUndo } from './board-undo';
import { TokenSnap } from '../../core/models';
import { SettingsService } from '../../core/settings.service';

describe('mayHold', () => {
  it('lets only those who may draw hold a drawing tool, and only the GM view a wall or note tool', () => {
    expect(mayHold('pen', true, false)).toBe(true);
    expect(mayHold('line', false, true)).toBe(false);
    expect(mayHold('wall', true, true)).toBe(true);
    expect(mayHold('note', true, false)).toBe(false);
    expect(mayHold('wall-part-eraser', true, false)).toBe(false);
    expect(mayHold('select', false, false)).toBe(true);
    expect(mayHold('line-select', true, false)).toBe(true);
    expect(mayHold('line-select', false, true)).toBe(false);
  });
});

describe('mayHold on a travel map', () => {
  it('leaves Move, the ruler and the GM’s tools for the hexes, which other maps do not have', () => {
    expect(mayHold('select', true, true, true)).toBe(true);
    expect(mayHold('ruler', true, false, true)).toBe(true);
    expect(mayHold('land', true, true, true)).toBe(true);
    expect(mayHold('land', true, false, true)).toBe(false);
    expect(mayHold('pen', true, true, true)).toBe(false);
    expect(mayHold('cone-area', true, true, true)).toBe(false);
    expect(mayHold('land', true, true)).toBe(false);
    expect(mayHold('explore', true, true, true)).toBe(true);
    expect(mayHold('unexplore', true, false, true)).toBe(false);
    expect(mayHold('explore', true, true)).toBe(false);
  });
});

describe('BoardTools', () => {
  function setup(isGm: boolean) {
    const playersDraw = signal(true);
    const tokenSnap = signal<TokenSnap>('FREE');
    const viewAsPlayers = signal(false);
    const store = {
      isGm: signal(isGm),
      seesAsGm: computed(() => isGm && !viewAsPlayers()),
      board: computed(() => ({ settings: { playersDraw: playersDraw(), tokenSnap: tokenSnap() } })),
      activeMap: signal<{ tokenSnap?: TokenSnap | null; walls?: object[] } | null>(null),
      me: signal(null),
      clearStrokes: vi.fn(),
      clearMyStrokes: vi.fn(),
      clearPlayerStrokes: vi.fn(),
    };
    const undo = { deleted: vi.fn() };
    TestBed.configureTestingModule({
      providers: [...provideBoardStore(store), { provide: BoardUndo, useValue: undo }],
    });
    const tools = TestBed.runInInjectionContext(() => new BoardTools());
    return { tools, store, undo, playersDraw, tokenSnap, viewAsPlayers };
  }

  it("shows which of the GM's two Moves is in hand, on a map with walls", () => {
    const { tools, store, viewAsPlayers } = setup(true);
    const settings = TestBed.inject(SettingsService);
    store.activeMap.set({ walls: [{}] });
    expect(tools.toolShown().label).toBe('Move');

    settings.setWallsStopMyDrags(true);
    expect(tools.toolShown()).toEqual({
      label: 'Move, walls stop',
      icon: 'pointer-wall',
      color: null,
    });
    tools.tool.set('ruler');
    expect(tools.toolShown().label).toBe('Ruler');
    tools.tool.set('select');
    viewAsPlayers.set(true);
    expect(tools.toolShown().label).toBe('Move');
    viewAsPlayers.set(false);
    store.activeMap.set({ walls: [] });
    expect(tools.toolShown().label).toBe('Move');
    settings.setWallsStopMyDrags(false);
  });

  describe('the wall end', () => {
    it("is flat, half the wall's width past the end, until one is picked in this browser", () => {
      const { tools } = setup(true);
      TestBed.tick();

      expect(tools.wallCap()).toBe('SQUARE');
      expect(localStorage.getItem('rrpg.wallCap')).toBeNull(); // the default is not kept as a pick
    });

    it('is kept in this browser once picked, for the next board', () => {
      const { tools } = setup(true);
      tools.wallCap.set('ROUND');
      TestBed.tick();

      expect(localStorage.getItem('rrpg.wallCap')).toBe('"ROUND"');
      expect(TestBed.runInInjectionContext(() => new BoardTools()).wallCap()).toBe('ROUND');
    });

    it('is the default again when what is kept is no wall end', () => {
      localStorage.setItem('rrpg.wallCap', '"ZIGZAG"');
      expect(setup(true).tools.wallCap()).toBe('SQUARE');
    });
  });

  describe('the walls selected with the wall select tool', () => {
    function withWalls() {
      const made = setup(true);
      const walls = ['a', 'b', 'c'].map((id) => ({ id, kind: 'WALL' }));
      (made.store.activeMap as unknown as WritableSignal<unknown>).set({ walls });
      made.tools.tool.set('wall-select');
      const ids = () => made.tools.selectedWalls().map((w) => w.id);
      return { ...made, walls, ids };
    }

    it('are the one clicked, with Shift more or fewer, and none for a click beside them', () => {
      const { tools, ids } = withWalls();
      tools.selectWall('a', false);
      expect(ids()).toEqual(['a']);
      tools.selectWall('b', true);
      tools.selectWall('c', true);
      expect(ids()).toEqual(['a', 'b', 'c']);
      tools.selectWall('b', true);
      expect(ids()).toEqual(['a', 'c']);
      expect(tools.selectedWallIdsShown()).toEqual(['a', 'c']);
      tools.selectWall('b', false);
      expect(ids()).toEqual(['b']);
      // Beside them all: with Shift kept, else let go of.
      tools.selectWall(null, true);
      expect(ids()).toEqual(['b']);
      tools.selectWall(null, false);
      expect(ids()).toEqual([]);
    });

    it('are those a box touches, or with Shift those and the ones selected already', () => {
      const { tools, ids } = withWalls();
      tools.selectWall('a', false);
      tools.selectWalls(['b', 'c'], false);
      expect(ids()).toEqual(['b', 'c']);
      tools.selectWall('a', false);
      tools.selectWalls(['a', 'c'], true);
      expect(ids()).toEqual(['a', 'c']);
      tools.selectWalls([], false);
      expect(ids()).toEqual([]);
    });

    it('are copied as they are now, to paste; with none selected, what was copied stays', () => {
      const { tools, walls } = withWalls();
      tools.selectWall('a', false);
      tools.selectWall('c', true);
      expect(tools.copyWalls()).toBe(true);
      expect(tools.copiedWalls()).toEqual([walls[0], walls[2]]);
      tools.selectWall(null, false);
      expect(tools.copyWalls()).toBe(false);
      expect(tools.copiedWalls()).toEqual([walls[0], walls[2]]);
    });

    it('lets the drawings be selected, boxed and copied with the line select tool, as walls are', () => {
      const made = setup(true);
      const strokes = ['l1', 'l2', 'l3'].map((id) => ({ id, points: [0, 0, 1, 1] }));
      (made.store.activeMap as unknown as WritableSignal<unknown>).set({ walls: [], strokes });
      made.tools.tool.set('line-select');
      const ids = () => made.tools.selectedStrokes().map((s) => s.id);
      made.tools.selectStroke('l1', false);
      made.tools.selectStroke('l2', true);
      expect(ids()).toEqual(['l1', 'l2']);
      expect(made.tools.selectedStrokeIdsShown()).toEqual(['l1', 'l2']);
      made.tools.selectStroke('l1', true);
      expect(ids()).toEqual(['l2']);
      made.tools.selectStrokes(['l3'], true);
      expect(ids()).toEqual(['l2', 'l3']);
      expect(made.tools.copyStrokes()).toBe(true);
      expect(made.tools.copiedStrokes()).toEqual([strokes[1], strokes[2]]);
      made.tools.selectStroke(null, true);
      expect(ids()).toEqual(['l2', 'l3']);
      made.tools.selectStroke(null, false);
      expect(ids()).toEqual([]);
      expect(made.tools.copyStrokes()).toBe(false);
      made.tools.selectStrokes(['l1'], false);
      made.tools.tool.set('pen');
      expect(ids()).toEqual([]);
    });

    it('are let go of when another tool is taken, and only those still on the map count', () => {
      const { tools, store, ids, walls } = withWalls();
      tools.selectWall('a', false);
      tools.selectWall('b', true);
      (store.activeMap as unknown as WritableSignal<unknown>).set({ walls: walls.slice(1) });
      expect(ids()).toEqual(['b']);

      tools.tool.set('wall');
      expect(ids()).toEqual([]);
      tools.tool.set('wall-select');
      expect(ids()).toEqual([]);
    });
  });

  it('tells the top bar where tokens snap on the shown map while Move is in hand, and only then', () => {
    const { tools, store, tokenSnap } = setup(false);
    expect(tools.toolSnap()).toBeNull();

    // A map without a placement of its own: the campaign's from before.
    tokenSnap.set('GRID');
    expect(tools.toolSnap()).toBe('GRID');
    store.activeMap.set({ tokenSnap: null });
    expect(tools.toolSnap()).toBe('GRID');
    store.activeMap.set({ tokenSnap: 'HALF' });
    expect(tools.tokenSnap()).toBe('HALF');
    expect(tools.toolSnap()).toBe('HALF');
    store.activeMap.set({ tokenSnap: 'FREE' });
    expect(tools.tokenSnap()).toBe('FREE');
    expect(tools.toolSnap()).toBeNull();
    store.activeMap.set({ tokenSnap: 'HALF' });

    tools.tool.set('pen');
    expect(tools.toolSnap()).toBeNull();
  });

  it('shows the eraser in effect in the top bar, as Shift swaps it', () => {
    const { tools } = setup(true);
    tools.tool.set('eraser');
    expect(tools.toolShown().label).toBe('Erase drawings'); // the board has not told of it yet

    tools.eraserInEffect.set('part-eraser');
    expect(tools.toolShown()).toEqual({ label: 'Erase parts', icon: 'part-eraser', color: null });
    tools.eraserInEffect.set('eraser');
    expect(tools.toolShown().icon).toBe('eraser');

    tools.tool.set('wall-part-eraser'); // the board still tells of the one before
    expect(tools.toolShown().label).toBe('Erase wall parts');
    tools.eraserInEffect.set('wall-eraser');
    expect(tools.toolShown().label).toBe('Erase walls');

    tools.tool.set('pen');
    expect(tools.toolShown().label).toBe('Draw');
  });

  it("puts a player's pen down when the GM stops players drawing", () => {
    const { tools, playersDraw } = setup(false);
    tools.tool.set('pen');
    expect(tools.tool()).toBe('pen');

    playersDraw.set(false);
    expect(tools.tool()).toBe('select');
  });

  it("puts the GM's wall tool down in the player view, where the GM still draws", () => {
    const { tools, viewAsPlayers, playersDraw } = setup(true);
    tools.tool.set('wall');
    viewAsPlayers.set(true);
    expect(tools.tool()).toBe('select');

    tools.tool.set('pen');
    playersDraw.set(false);
    expect(tools.tool()).toBe('pen');
  });

  it('clears the drawings asked for once confirmed, and offers to undo it', () => {
    const { tools, store, undo } = setup(false);
    tools.confirmClear.set('mine');
    expect(tools.clearTexts().confirm).toBe('Clear my drawings');

    tools.clearDrawings();

    const undoId = store.clearMyStrokes.mock.calls[0][0];
    expect(undo.deleted).toHaveBeenCalledWith(
      undoId,
      'Your drawings cleared',
      expect.any(Function),
    );
    undo.deleted.mock.calls[0][2]('again'); // redone
    expect(store.clearMyStrokes).toHaveBeenLastCalledWith('again');
    expect(store.clearStrokes).not.toHaveBeenCalled();
    expect(tools.confirmClear()).toBeNull();
  });
});
