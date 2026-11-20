import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { MapState } from '../../core/models';
import { BoardUndo } from './board-undo';

describe('BoardUndo', () => {
  function setup() {
    const map = signal({
      id: 'm1',
      tokens: [{ id: 'pip', x: 0, y: 0 }],
      objects: [],
      strokes: [{ id: 's1' }],
      walls: [],
    } as unknown as MapState);
    const store = {
      activeMap: map,
      board: computed(() => ({ maps: [map()] })),
      restoreDeleted: vi.fn(),
      moveToken: vi.fn(),
      moveObject: vi.fn(),
      eraseStroke: vi.fn(),
      removeWall: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [BoardUndo, { provide: BoardStore, useValue: store }],
    });
    return { undo: TestBed.inject(BoardUndo), store, map };
  }

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('asks the server to put back what was deleted, from Ctrl+Z or once from the notice', () => {
    const { undo, store } = setup();

    undo.deleted('u1', 'Orc deleted');
    expect(undo.undoNotice()?.text).toBe('Orc deleted');
    undo.undoFromNotice();
    expect(store.restoreDeleted).toHaveBeenCalledWith('u1');
    expect(undo.undoNotice()).toBeNull();
    expect(undo.undoLast()).toBe(false); // already undone

    undo.deleted('u2', 'Rat deleted');
    expect(undo.undoLast()).toBe(true);
    expect(store.restoreDeleted).toHaveBeenLastCalledWith('u2');
    expect(undo.undoNotice()).toBeNull();
  });

  it('puts the notice away after a while, leaving Ctrl+Z', () => {
    const { undo } = setup();
    undo.deleted('u1', 'Orc deleted');

    vi.advanceTimersByTime(10_000);

    expect(undo.undoNotice()).toBeNull();
    expect(undo.undoLast()).toBe(true);
  });

  it('puts a moved token back where its drag began, skipping what is no longer there', () => {
    const { undo, store, map } = setup();
    const at = (x: number) => ({
      kind: 'token' as const,
      id: 'pip',
      mapId: 'm1',
      x,
      y: 0,
      rotation: 0,
    });
    undo.moving(at(0));
    undo.moving(at(5));
    undo.moved(at(9));
    undo.rememberAdded('erase-strokes', ['gone']); // a drawing erased since

    expect(undo.undoLast()).toBe(true);
    expect(store.eraseStroke).not.toHaveBeenCalled();
    expect(store.moveToken).toHaveBeenCalledWith('pip', 0, 0, 0, true);

    undo.moving(at(0));
    undo.moved(at(3));
    map.update((m) => ({ ...m, tokens: [] }));
    expect(undo.undoLast()).toBe(false);
  });

  it('makes one step of a sweep of the eraser', () => {
    const { undo, store } = setup();

    const first = undo.eraseUndoId();
    vi.advanceTimersByTime(500);
    expect(undo.eraseUndoId()).toBe(first);
    vi.advanceTimersByTime(1500);
    const second = undo.eraseUndoId();
    expect(second).not.toBe(first);

    undo.undoLast();
    undo.undoLast();
    expect(store.restoreDeleted.mock.calls).toEqual([[second], [first]]);
    expect(undo.undoLast()).toBe(false);
  });
});
