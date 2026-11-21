import { computed, signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MapState } from '../../core/models';
import { BoardSelection } from './board-selection';

describe('BoardSelection', () => {
  function setup() {
    const maps: Record<string, MapState> = {
      m1: {
        id: 'm1',
        tokens: [{ id: 'pip' }],
        objects: [{ id: 'chest' }, { id: 'rug' }, { id: 'lamp' }],
      } as unknown as MapState,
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
      providers: [BoardSelection, ...provideBoardStore(store)],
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

  it('selects several objects, the one picked last the primary one, but never with a token', () => {
    const { selection } = setup();

    selection.selectObject('chest');
    selection.toggleObject('rug');
    selection.toggleObject('lamp');
    expect([...selection.selectedObjectIds()]).toEqual(['chest', 'rug', 'lamp']);
    expect(selection.selectedObjectId()).toBe('lamp');

    selection.toggleObject('lamp'); // the primary one taken away: the one before it is primary
    expect(selection.selectedObjectId()).toBe('rug');
    selection.toggleObject('chest');
    expect(selection.selectedObjectId()).toBe('rug');
    expect([...selection.selectedObjectIds()]).toEqual(['rug']);

    selection.selectObjects(['lamp', 'chest'], true);
    expect([...selection.selectedObjectIds()]).toEqual(['rug', 'lamp', 'chest']);
    expect(selection.selectedObjectId()).toBe('chest');
    selection.selectObjects([], true);
    expect(selection.selectedObjectId()).toBe('chest');
    selection.selectObjects(['lamp']);
    expect([...selection.selectedObjectIds()]).toEqual(['lamp']);
    selection.selectObjects([]);
    expect(selection.selectedObjectId()).toBeNull();

    selection.selectObjects(['chest', 'rug']);
    selection.selectToken('pip');
    expect(selection.selectedObjectIds().size).toBe(0);
    selection.toggleObject('chest');
    expect(selection.selectedId()).toBeNull();
  });

  it('gives the selected objects that are on the map shown, bottom first', () => {
    const { selection } = setup();
    selection.selectObjects(['lamp', 'gone', 'chest']);
    expect(selection.selectedObjects().map((o) => o.id)).toEqual(['chest', 'lamp']);
  });

  it('clears the selection when another map is shown, or the GM switches the view', () => {
    const { selection, shownMap, viewAsPlayers } = setup();

    selection.selectToken('pip');
    shownMap.set('m2');
    expect(selection.selectedId()).toBeNull();

    selection.selectObjects(['chest', 'rug']);
    shownMap.set('m1');
    expect(selection.selectedObjectId()).toBeNull();
    expect(selection.selectedObjectIds().size).toBe(0);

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
