import { computed, signal } from '@angular/core';
import { provideBoardStore } from '../../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { MapState, Token, TokenState } from '../../core/models';
import { BoardObjects } from './board-objects';
import { BoardTokens } from './board-tokens';
import { BoardMenus, withoutTurns } from './board-menus';
import { TokenCommands } from '../../core/commands/token-commands';
import { TurnCommands } from '../../core/commands/turn-commands';
import { BoardSelection } from './board-selection';
import { CreatureSaving } from '../../board/creature-saving';

const poisoned: TokenState = { stateId: 's1', turnsLeft: 3 } as TokenState;

describe('withoutTurns', () => {
  it('leaves out the turns the states have left', () => {
    expect(withoutTurns([poisoned])).toEqual([{ stateId: 's1', turnsLeft: null }]);
  });
});

describe('BoardMenus', () => {
  function setup(seesAsGm: boolean) {
    const orc = {
      id: 'orc',
      type: 'NPC',
      label: 'Orc',
      revealed: false,
      states: [poisoned],
    } as unknown as Token;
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
      selectToken: vi.fn(),
    };
    const tokenCommands = { setTokenRevealed: vi.fn() };
    const creatureSaving = { saveToken: vi.fn(async () => undefined) };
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
        { provide: TokenCommands, useValue: tokenCommands },
        { provide: CreatureSaving, useValue: creatureSaving },
      ],
    });
    const menus = TestBed.runInInjectionContext(() => new BoardMenus());
    return { menus, map, store, selection, commands, tokenCommands, creatureSaving };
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

  describe("on another's turn in a fight", () => {
    const entry = (id: string, tokenIds: string[]) => ({
      id,
      tokenIds,
      label: null,
      value: 10,
      valueHidden: false,
      card: null,
      extraOf: null,
      acted: false,
      passed: false,
      held: false,
      waited: false,
      keepCard: false,
      surprised: false,
      hidden: false,
      problem: null,
    });
    const fight = (stage: 'RUNNING' | 'ROUND_OVER', current: string | null) => ({
      stage,
      current,
      cardsLeft: null,
      entries: [entry('e-orc', ['orc']), entry('e-rat', ['rat1', 'rat2'])],
    });

    function withFight(combat: ReturnType<typeof fight>) {
      const test = setup(true);
      const rats = [
        { id: 'rat1', label: 'Rat 1', states: [] },
        { id: 'rat2', label: 'Rat 2', states: [] },
      ] as unknown as Token[];
      test.map.update((m) => ({ ...m, tokens: [...m.tokens, ...rats], combat }) as MapState);
      return test;
    }

    it("offers the turns of whose turn it is, by its name, when it is not the PC/NPC's own", () => {
      const { menus } = withFight(fight('RUNNING', 'e-rat'));
      menus.openStates('orc', 1, 2);
      expect(menus.statesMenuTurnOf()).toEqual({ entryId: 'e-rat', name: 'Rat 1, Rat 2' });
    });

    it('offers none on its own turn, between rounds, or while it is nobody the viewer knows', () => {
      const own = withFight(fight('RUNNING', 'e-orc'));
      own.menus.openStates('orc', 1, 2);
      expect(own.menus.statesMenuTurnOf()).toBeNull();
      TestBed.resetTestingModule();
      const over = withFight(fight('ROUND_OVER', null));
      over.menus.openStates('orc', 1, 2);
      expect(over.menus.statesMenuTurnOf()).toBeNull();
      TestBed.resetTestingModule();
      const hidden = withFight(fight('RUNNING', null));
      hidden.menus.openStates('orc', 1, 2);
      expect(hidden.menus.statesMenuTurnOf()).toBeNull();
    });

    it('sets a state on those turns', () => {
      const turnCommands = { setTokenState: vi.fn() };
      TestBed.overrideProvider(TurnCommands, { useValue: turnCommands });
      const { menus } = withFight(fight('RUNNING', 'e-rat'));
      menus.setTokenState('orc', { stateId: 's1', on: true, turns: 2, turnOf: 'e-rat' });
      menus.setTokenState('orc', { stateId: 's1', on: false, turns: null, turnOf: null });
      expect(turnCommands.setTokenState.mock.calls).toEqual([
        ['orc', 's1', true, 2, 'e-rat'],
        ['orc', 's1', false, null, null],
      ]);
    });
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

  describe('the NPC menu', () => {
    const hero = { id: 'hero', type: 'PC', label: 'Hero', revealed: true, states: [] };

    it('opens for the GM on an NPC only, selecting it and closing its states menu', () => {
      const player = setup(false);
      player.menus.openTokenMenu('orc', 1, 2);
      expect(player.menus.tokenMenuToken()).toBeNull();

      TestBed.resetTestingModule();
      const { menus, map, selection } = setup(true);
      map.update((m) => ({ ...m, tokens: [...m.tokens, hero as unknown as Token] }));
      menus.openTokenMenu('hero', 1, 2);
      menus.openTokenMenu('gone', 1, 2);
      expect(menus.tokenMenuToken()).toBeNull();
      expect(selection.selectToken).not.toHaveBeenCalled();

      menus.openStates('orc', 1, 2);
      menus.openTokenMenu('orc', 3, 4);
      expect(selection.selectToken).toHaveBeenCalledWith('orc');
      expect(menus.tokenMenu()).toEqual({ tokenId: 'orc', x: 3, y: 4 });
      expect(menus.tokenMenuToken()?.label).toBe('Orc');
      expect(menus.statesMenu()).toBeNull();
    });

    it('shows a hidden NPC to the players and hides one they see', () => {
      const { menus, map, tokenCommands } = setup(true);
      menus.openTokenMenu('orc', 1, 2);
      menus.tokenMenuChosen('reveal');
      expect(tokenCommands.setTokenRevealed).toHaveBeenLastCalledWith('orc', true);

      map.update((m) => ({ ...m, tokens: [{ ...m.tokens[0], revealed: true }] }));
      menus.tokenMenuChosen('reveal');
      expect(tokenCommands.setTokenRevealed).toHaveBeenLastCalledWith('orc', false);
    });

    it('saves the NPC to the creature library', () => {
      const { menus, map, tokenCommands, creatureSaving } = setup(true);
      menus.openTokenMenu('orc', 1, 2);
      menus.tokenMenuChosen('library');
      expect(creatureSaving.saveToken).toHaveBeenCalledWith(map().tokens[0]);
      expect(tokenCommands.setTokenRevealed).not.toHaveBeenCalled();
    });

    it('closes when the NPC goes, choosing then doing nothing', () => {
      const { menus, map, tokenCommands, creatureSaving } = setup(true);
      menus.openTokenMenu('orc', 1, 2);
      map.update((m) => ({ ...m, tokens: [] }));
      expect(menus.tokenMenuToken()).toBeNull();
      menus.tokenMenuChosen('reveal');
      menus.tokenMenuChosen('library');
      expect(tokenCommands.setTokenRevealed).not.toHaveBeenCalled();
      expect(creatureSaving.saveToken).not.toHaveBeenCalled();
    });

    it('hides the tip of the PC/NPC under the pointer while it is open', () => {
      const { menus } = setup(true);
      menus.tokenHover.set({ tokenId: 'orc', left: 0, top: 0, right: 10, bottom: 10 });
      expect(menus.hoverTip()?.label).toBe('Orc');
      menus.openTokenMenu('orc', 1, 2);
      expect(menus.hoverTip()).toBeNull();
      menus.tokenMenu.set(null);
      expect(menus.hoverTip()?.label).toBe('Orc');
    });
  });

  describe('the light a PC/NPC carries', () => {
    const now = 8 * 3600;
    const torch = { range: 4, color: '#ffcc88', intensity: 1, shadows: true, lit: true };

    function carrying(
      light: object | null,
      { dark = true, time = { kept: true, now } as object | null } = {},
    ) {
      const test = setup(true);
      test.store.board.set({
        states: [],
        participants: [],
        hitPoints: { enabled: false },
        settings: {
          time: time && { roundSeconds: 10, restMinutes: {}, playersSee: true, ...time },
        },
      } as never);
      test.map.update((m) => ({
        ...m,
        dark,
        tokens: [{ ...m.tokens[0], light } as unknown as Token],
      }));
      test.menus.tokenHover.set({ tokenId: 'orc', left: 0, top: 0, right: 40, bottom: 40 });
      return test.menus.hoverTip()?.light;
    }

    it('tells in the tip how long it has left, on a dark map while the time is kept', () => {
      expect(carrying({ ...torch, burnsFor: 3600, outAt: now + 480 })).toBe('8 min left');
      TestBed.resetTestingModule();
      expect(carrying({ ...torch, lit: false, burnsFor: 3600, left: 0 })).toBe('burnt out');
    });

    it('tells nothing of a light that burns for ever, on a lit map, or while the time is not kept', () => {
      const burning = { ...torch, burnsFor: 3600, outAt: now + 480 };
      expect(carrying(torch)).toBe('');
      TestBed.resetTestingModule();
      expect(carrying(burning, { dark: false })).toBe('');
      TestBed.resetTestingModule();
      expect(carrying(burning, { time: null })).toBe('');
      TestBed.resetTestingModule();
      expect(carrying(burning, { time: { kept: false, now } })).toBe('');
      TestBed.resetTestingModule();
      expect(carrying(null)).toBe('');
    });
  });

  describe('the badges on a PC/NPC', () => {
    const poison = { id: 's1', name: 'Poisoned', icon: 'blind', hasDuration: true, mayAct: true };
    const totalHp = { name: 'Total HP', down: false, currentHp: 5, maxHp: 12, level: 'HEAVY' };
    const on = (badge?: string) => ({
      tokenId: 'orc',
      left: 0,
      top: 0,
      right: 40,
      bottom: 40,
      ...(badge ? { badge: { key: badge, left: 1, top: 2, right: 19, bottom: 20 } } : {}),
    });

    function hurtOrc(totalHpUsed = true) {
      const test = setup(true);
      test.store.board.set({
        states: [poison],
        participants: [],
        hitPoints: { enabled: true, totalHpUsed },
      } as never);
      test.map.update((m) => ({
        ...m,
        tokens: [{ ...m.tokens[0], wounds: [totalHp] } as unknown as Token],
      }));
      return test;
    }

    it('show the blood drop while the campaign tracks hit points with Total HP', () => {
      expect(hurtOrc().menus.totalHpShown()).toBe(true);
      TestBed.resetTestingModule();
      expect(hurtOrc(false).menus.totalHpShown()).toBe(false);
      TestBed.resetTestingModule();
      expect(setup(true).menus.totalHpShown()).toBe(false);
    });

    it('tell what a state badge means, beside the badge, with the turns it has left', () => {
      const { menus } = hurtOrc();
      menus.tokenHover.set(on('s1'));
      expect(menus.hoverTip()).toEqual({
        states: [{ id: 's1', name: 'Poisoned', icon: 'state-blind', turnsLeft: 3 }],
        weapons: [],
        wounds: [],
        resources: [],
        label: '',
        owner: '',
        height: '',
        light: '',
        anchor: { key: 's1', left: 1, top: 2, right: 19, bottom: 20 },
      });
    });

    it('tell how high the PC/NPC is in the whole tip, in the map’s unit, nothing on the ground', () => {
      const { menus, map } = hurtOrc();
      menus.tokenHover.set(on());
      expect(menus.hoverTip()?.height).toBe('');

      map.update((m) => ({ ...m, tokens: [{ ...m.tokens[0], elevation: 4 }] }));
      expect(menus.hoverTip()?.height).toBe('6 m above the ground (4 squares)');
      map.update((m) => ({ ...m, scale: { size: 5, unit: 'ft' } }));
      expect(menus.hoverTip()?.height).toBe('20 ft above the ground (4 squares)');
    });

    it('list the resources everyone sees in the whole tip', () => {
      const { menus, map } = hurtOrc();
      const bennies = { id: 'b', name: 'Bennies', current: 2, max: 3 };
      map.update((m) => ({ ...m, tokens: [{ ...m.tokens[0], resources: [bennies] }] }));
      menus.tokenHover.set(on());
      expect(menus.hoverTip()?.resources).toEqual([bennies]);
      menus.tokenHover.set(on('s1'));
      expect(menus.hoverTip()?.resources).toEqual([]);
    });

    it('tell what the blood drop means: how badly Total HP is hurt', () => {
      const { menus } = hurtOrc();
      menus.tokenHover.set(on('wound'));
      expect(menus.hoverTip()).toMatchObject({ states: [], wounds: [totalHp], label: '' });
    });

    it('fall back to the whole tip for the badge counting the rest, or a badge no longer there', () => {
      const { menus, store } = hurtOrc();
      menus.tokenHover.set(on());
      expect(menus.hoverTip()).toMatchObject({ label: 'Orc', wounds: [totalHp] });
      menus.tokenHover.set(on('gone'));
      expect(menus.hoverTip()?.label).toBe('Orc');
      store.board.set({
        states: [poison],
        participants: [],
        hitPoints: { enabled: false },
      } as never);
      menus.tokenHover.set(on('wound'));
      expect(menus.hoverTip()).toMatchObject({ label: 'Orc', wounds: [] });
    });
  });
});
