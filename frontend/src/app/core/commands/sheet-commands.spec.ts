import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardSession } from '../../../testing/board-session';
import { CharacterSheet, SheetInput } from '../models';
import { SheetCommands } from './sheet-commands';

const sheet = { characterId: 'orc' } as CharacterSheet;

describe('SheetCommands', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('loads, uploads and changes a sheet on the server for the campaign', async () => {
    const api = {
      sheet: vi.fn(() => of(sheet)),
      uploadSheet: vi.fn(() => of(sheet)),
      setExperience: vi.fn(() => of(sheet)),
      setCurrentHp: vi.fn(() => of(sheet)),
      grantAllHeldExperience: vi.fn(() => of(4)),
    };
    await boardSession({ api });
    const sheets = TestBed.inject(SheetCommands);
    const input = { stats: {} } as unknown as SheetInput;

    expect(await sheets.loadSheet('orc')).toBe(sheet);
    await sheets.uploadSheet('orc', input);
    await sheets.setExperience('orc', 'Dodge', 3);
    await sheets.setCurrentHp('orc', 'head', 2);
    expect(await sheets.grantAllHeldExperience()).toBe(4);

    expect(api.sheet).toHaveBeenCalledWith('s1', 'orc');
    expect(api.uploadSheet).toHaveBeenCalledWith('s1', 'orc', input);
    expect(api.setExperience).toHaveBeenCalledWith('s1', 'orc', 'Dodge', 3);
    expect(api.setCurrentHp).toHaveBeenCalledWith('s1', 'orc', 'head', 2);
  });

  it('shows the sheet the server answers with as changed, for modifiers, gear, durability and held experience', async () => {
    const changed = (n: number) => ({ characterId: 'orc', n }) as unknown as CharacterSheet;
    const api = {
      setStatModifier: vi.fn(() => of(changed(1))),
      setSheetGear: vi.fn((_s: string, _t: string, _change: object) => of(changed(2))),
      grantHeldExperience: vi.fn(() => of(changed(3))),
    };
    const { store } = await boardSession({ api });
    const sheets = TestBed.inject(SheetCommands);

    await sheets.setStatModifier('orc', 'str', -2);
    expect(store.changedSheet()).toEqual(changed(1));
    await sheets.setSheetGearActive('orc', 'g1', false);
    await sheets.setSheetWeaponDurability('orc', 'sword', 5);
    expect(store.changedSheet()).toEqual(changed(2));
    await sheets.grantHeldExperience('orc');
    expect(store.changedSheet()).toEqual(changed(3));

    expect(api.setStatModifier).toHaveBeenCalledWith('s1', 'orc', 'str', -2);
    expect(api.setSheetGear.mock.calls.map((c) => c[2])).toEqual([
      { gearId: 'g1', active: false },
      { gearId: 'sword', durability: 5 },
    ]);
  });

  it('adds experience in a skill, saying so when it could not', async () => {
    const changed = { characterId: 'orc', n: 1 } as unknown as CharacterSheet;
    const addExperience = vi
      .fn()
      .mockReturnValueOnce(of(changed))
      .mockReturnValueOnce(throwError(() => new Error('no')));
    const { store } = await boardSession({ api: { addExperience } });
    const sheets = TestBed.inject(SheetCommands);

    await sheets.addExperience('orc', 'Dodge', 1);
    expect(store.changedSheet()).toEqual(changed);
    await sheets.addExperience('orc', 'Climb', 1);

    expect(store.lastError()).toBe('Could not change the experience in Climb.');
  });
});
