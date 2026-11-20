import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BoardStore } from '../../core/board.store';
import { MapState } from '../../core/models';
import { BoardSelection } from './board-selection';

describe('BoardSelection', () => {
  function setup() {
    const maps: Record<string, MapState> = {
      m1: { id: 'm1', tokens: [{ id: 'pip' }], objects: [{ id: 'chest' }] } as unknown as MapState,
      m2: { id: 'm2', tokens: [{ id: 'orc' }], objects: [] } as unknown as MapState,
    };
    const shownMap = signal('m1');
    const viewAsPlayers = signal(false);
    const store = {
      activeMap: computed(() => maps[shownMap()]),
      activeMapId: computed(() => shownMap()),
      viewAsPlayers,
    };
    TestBed.configureTestingModule({
      providers: [BoardSelection, { provide: BoardStore, useValue: store }],
    });
    return { selection: TestBed.inject(BoardSelection), shownMap, viewAsPlayers };
  }

  it('selects one thing at a time, as it is on the map shown', () => {
    const { selection } = setup();

    selection.selectToken('pip');
    expect(selection.selectedToken()?.id).toBe('pip');
    selection.selectObject('chest');
    expect(selection.selectedObject()?.id).toBe('chest');
    expect(selection.selectedId()).toBeNull();
    selection.selectToken('nobody');
    expect(selection.selectedToken()).toBeNull();
    expect(selection.selectedObjectId()).toBeNull();
  });

  it('clears the selection when another map is shown, or the GM switches the view', () => {
    const { selection, shownMap, viewAsPlayers } = setup();

    selection.selectToken('pip');
    shownMap.set('m2');
    expect(selection.selectedId()).toBeNull();

    selection.selectObject('chest');
    shownMap.set('m1');
    expect(selection.selectedObjectId()).toBeNull();

    selection.selectToken('pip');
    viewAsPlayers.set(true);
    expect(selection.selectedId()).toBeNull();
  });

  it('keeps what is selected right after another map is shown', () => {
    const { selection, shownMap } = setup();

    shownMap.set('m2');
    selection.selectToken('orc');

    expect(selection.selectedToken()?.id).toBe('orc');
  });
});
