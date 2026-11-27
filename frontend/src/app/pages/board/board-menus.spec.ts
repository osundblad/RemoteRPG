import { computed, signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapState, Token, TokenState } from '../../core/models';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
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
      objects: [
        { id: 'chest', name: 'Chest', locked: false, revealed: true },
        { id: 'rug', name: 'Rug', locked: false, revealed: false },
        { id: 'lamp', name: 'Lamp', locked: true, revealed: true },
      ],
    } as unknown as MapState);
    const store = {
      seesAsGm: signal(seesAsGm),
      activeMap: map,
      board: signal({ states: [], participants: [], hitPoints: { enabled: false } }),
    };
    const selectedObjectIds = signal<ReadonlySet<string>>(new Set());
    const selection = {
      selectedObjectIds,
      selectedObjects: computed(() => map().objects.filter((o) => selectedObjectIds().has(o.id))),
      selectObject: vi.fn((id: string) => selectedObjectIds.set(new Set([id]))),
    };
    const commands = {
      mayMark: vi.fn(() => true),
      restackObjects: vi.fn(),
      duplicateObjects: vi.fn(),
      revealObjects: vi.fn(),
      lockObjects: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideBoardStore(store),
        { provide: BoardSelection, useValue: selection },
        { provide: BoardObjects, useValue: commands },
        { provide: BoardTokens, useValue: commands },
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
    const { menus, selection, commands } = setup(true);
    menus.openObjectMenu('chest', 1, 2);
    expect(selection.selectObject).toHaveBeenCalledWith('chest');
    expect(menus.objectMenuTarget()).toMatchObject({
      atBack: true,
      atFront: false,
      label: 'Chest',
    });

    menus.objectMenuChosen('front');
    expect(commands.restackObjects).toHaveBeenCalledWith(
      [expect.objectContaining({ id: 'chest' })],
      'front',
    );
  });

  it('acts on the objects selected with the one right-clicked, showing and locking them as it is not', () => {
    const { menus, selection, commands, map } = setup(true);
    selection.selectedObjectIds.set(new Set(['rug', 'lamp']));
    menus.openObjectMenu('rug', 1, 2);
    expect(selection.selectObject).not.toHaveBeenCalled();
    const target = menus.objectMenuTarget()!;
    expect(target.group.map((o) => o.id)).toEqual(['rug', 'lamp']);
    expect(target).toMatchObject({ label: '2 objects', atFront: true, atBack: false });

    menus.objectMenuChosen('reveal');
    menus.objectMenuChosen('lock');
    menus.objectMenuChosen('duplicate');
    menus.objectMenuChosen('back');
    const group = map().objects.slice(1);
    expect(commands.revealObjects).toHaveBeenCalledWith(group, true);
    expect(commands.lockObjects).toHaveBeenCalledWith(group, true);
    expect(commands.duplicateObjects).toHaveBeenCalledWith(group);
    expect(commands.restackObjects).toHaveBeenCalledWith(group, 'back');
  });

  it('hides an object the players see', () => {
    const { menus, commands, map } = setup(true);
    menus.openObjectMenu('chest', 1, 2);
    menus.objectMenuChosen('reveal');
    expect(commands.revealObjects).toHaveBeenCalledWith([map().objects[0]], false);
  });

  it('selects just an object right-clicked outside the selection', () => {
    const { menus, selection } = setup(true);
    selection.selectedObjectIds.set(new Set(['rug', 'lamp']));
    menus.openObjectMenu('chest', 1, 2);
    expect(selection.selectObject).toHaveBeenCalledWith('chest');
    expect(menus.objectMenuTarget()!.group.map((o) => o.id)).toEqual(['chest']);
  });
});
