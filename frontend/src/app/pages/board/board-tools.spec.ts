import { computed, signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { BoardTools, mayHold } from './board-tools';
import { BoardUndo } from './board-undo';
import { TokenSnap } from '../../core/models';

describe('mayHold', () => {
  it('lets only those who may draw hold a drawing tool, and only the GM view a wall or note tool', () => {
    expect(mayHold('pen', true, false)).toBe(true);
    expect(mayHold('line', false, true)).toBe(false);
    expect(mayHold('wall', true, true)).toBe(true);
    expect(mayHold('note', true, false)).toBe(false);
    expect(mayHold('wall-part-eraser', true, false)).toBe(false);
    expect(mayHold('select', false, false)).toBe(true);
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
      activeMap: signal(null),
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

  it('tells the top bar where tokens snap while Move is in hand, and only then', () => {
    const { tools, tokenSnap } = setup(false);
    expect(tools.toolSnap()).toBeNull();

    tokenSnap.set('GRID');
    expect(tools.toolSnap()).toBe('GRID');
    tokenSnap.set('HALF');
    expect(tools.toolSnap()).toBe('HALF');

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
    expect(undo.deleted).toHaveBeenCalledWith(undoId, 'Your drawings cleared');
    expect(store.clearStrokes).not.toHaveBeenCalled();
    expect(tools.confirmClear()).toBeNull();
  });
});
