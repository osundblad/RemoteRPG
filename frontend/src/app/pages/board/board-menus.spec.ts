import { signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapState, Token, TokenState } from '../../core/models';
import { BoardCommands } from './board-commands';
import { BoardMenus, withoutTurns } from './board-menus';
import { BoardSelection } from './board-selection';

const poisoned: TokenState = { stateId: 's1', turnsLeft: 3 } as TokenState;

describe('withoutTurns', () => {
  it('leaves out the turns the states have left', () => {
    expect(withoutTurns([poisoned])).toEqual([{ stateId: 's1', turnsLeft: null }]);
  });
});

describe('BoardMenus', () => {
  function setup(seesAsGm: boolean) {
    const orc = { id: 'orc', label: 'Orc', states: [poisoned] } as unknown as Token;
    const map = signal({
      id: 'm1',
      statesEnabled: true,
      stateTurnsGmOnly: true,
      tokens: [orc],
      objects: [{ id: 'chest' }, { id: 'rug' }],
    } as unknown as MapState);
    const store = {
      seesAsGm: signal(seesAsGm),
      activeMap: map,
      board: signal({ states: [], participants: [], hitPoints: { enabled: false } }),
      duplicateObject: vi.fn(),
      reorderObjects: vi.fn(),
      updateObject: vi.fn(),
    };
    const selection = { selectObject: vi.fn() };
    const commands = { mayMark: vi.fn(() => true) };
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore(store),
        { provide: BoardSelection, useValue: selection },
        { provide: BoardCommands, useValue: commands },
      ],
    });
    const menus = TestBed.runInInjectionContext(() => new BoardMenus());
    return { menus, map, store, selection, commands };
  }

  it('shows the turns left on states only to those told them, keeping the same list while nothing changes', () => {
    const gm = setup(true);
    gm.menus.openStates('orc', 1, 2);
    expect(gm.menus.statesMenuStates()).toEqual([poisoned]);

    TestBed.resetTestingModule();
    const player = setup(false);
    player.menus.openStates('orc', 1, 2);
    const shown = player.menus.statesMenuStates();
    expect(shown).toEqual([{ stateId: 's1', turnsLeft: null }]);
    expect(player.menus.statesMenuStates()).toBe(shown);
  });

  it('opens the states menu only for a PC/NPC the viewer may mark, and closes it when the PC/NPC goes', () => {
    const { menus, map, commands } = setup(true);
    commands.mayMark.mockReturnValueOnce(false);
    menus.openStates('orc', 1, 2);
    expect(menus.statesMenuToken()).toBeNull();

    menus.openStates('orc', 1, 2);
    expect(menus.statesMenuToken()?.label).toBe('Orc');
    map.update((m) => ({ ...m, tokens: [] }));
    expect(menus.statesMenuToken()).toBeNull();
  });

  it('opens the object menu for the GM only, selecting the object, and restacks from it', () => {
    const player = setup(false);
    player.menus.openObjectMenu('chest', 1, 2);
    expect(player.menus.objectMenuTarget()).toBeNull();

    TestBed.resetTestingModule();
    const { menus, selection, store } = setup(true);
    menus.openObjectMenu('chest', 1, 2);
    expect(selection.selectObject).toHaveBeenCalledWith('chest');
    expect(menus.objectMenuTarget()).toMatchObject({ atBack: true, atFront: false });

    menus.objectMenuChosen('chest', 'front');
    expect(store.reorderObjects).toHaveBeenCalledWith(['chest', 'rug']); // top first
  });

  it('locks the object in place from its menu', () => {
    const { menus, store } = setup(true);
    menus.objectMenuChosen('rug', 'lock');
    expect(store.updateObject).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 'rug', locked: true }),
    );
    expect(store.reorderObjects).not.toHaveBeenCalled();
  });
});
