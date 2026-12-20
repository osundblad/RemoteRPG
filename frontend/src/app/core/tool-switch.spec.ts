import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { NoticeService } from '../ui/notices';
import { BoardTool } from './board-tools';
import { ToolDefaults } from './tool-defaults';
import { ToolSwitch } from './tool-switch';

function setup(tools: BoardTool[] | undefined, isGm = true) {
  const store = {
    board: signal({ settings: { tools } }),
    isGm: signal(isGm),
    setTools: vi.fn(),
  };
  const defaults = { add: vi.fn(() => Promise.resolve()) };
  TestBed.configureTestingModule({
    providers: [...provideBoardStore(store), { provide: ToolDefaults, useValue: defaults }],
  });
  const notices = TestBed.inject(NoticeService);
  return {
    switcher: TestBed.inject(ToolSwitch),
    store,
    defaults,
    notices,
    told: () => notices.notices().map((n) => n.text),
  };
}

describe('ToolSwitch', () => {
  it("has every tool in a campaign the server sends none for, and the campaign's own otherwise", () => {
    expect(setup(undefined).switcher.has('CLOCKS')).toBe(true);
    TestBed.resetTestingModule();
    const { switcher } = setup(['DRAW']);
    expect(switcher.has('DRAW')).toBe(true);
    expect(switcher.has('CLOCKS')).toBe(false);
  });

  it("turns a tool on, also in the GM's new campaigns when asked, and off without touching those", () => {
    const { switcher, store, defaults } = setup(['DRAW']);
    switcher.turnOn('SHEET', true);
    expect(store.setTools).toHaveBeenLastCalledWith({ SHEET: true });
    expect(defaults.add).toHaveBeenCalledExactlyOnceWith('SHEET');

    switcher.turnOn('NOTES', false);
    expect(store.setTools).toHaveBeenLastCalledWith({ NOTES: true });
    expect(defaults.add).toHaveBeenCalledTimes(1);

    switcher.turnOff('DRAW');
    expect(store.setTools).toHaveBeenLastCalledWith({ DRAW: false });
    switcher.turnOff('CLOCKS'); // off already: nothing sent
    switcher.turnOn('DRAW', false); // on already
    expect(store.setTools).toHaveBeenCalledTimes(3);
  });

  it('tells the GM that a tool is off, with Turn on; nothing for a tool that is on, or a player', () => {
    const { switcher, store, notices, told } = setup([]);
    expect(switcher.tellOff('WALLS')).toBe(true);
    expect(told()).toEqual(['Walls is off in this campaign.']);
    expect(notices.notices()[0].action?.label).toBe('Turn on');
    notices.act(notices.notices()[0].id);
    expect(store.setTools).toHaveBeenCalledExactlyOnceWith({ WALLS: true });

    TestBed.resetTestingModule();
    expect(setup(['WALLS']).switcher.tellOff('WALLS')).toBe(false);
    TestBed.resetTestingModule();
    const player = setup([], false);
    expect(player.switcher.tellOff('WALLS')).toBe(false);
    expect(player.told()).toEqual([]);
  });

  it('turns on the tools content needs that are off, at once, saying which and why', () => {
    const { switcher, store, told } = setup(['WALLS']);
    switcher.needed(['WALLS', 'OBJECTS', 'NOTES'], 'the imported map');
    expect(store.setTools).toHaveBeenCalledExactlyOnceWith({ OBJECTS: true, NOTES: true });
    expect(told()).toEqual(['Notes and Objects turned on for the imported map.']);

    switcher.needed(['WALLS'], 'the imported map');
    switcher.needed([], 'nothing');
    expect(store.setTools).toHaveBeenCalledTimes(1);
  });

  it('turns nothing on for a player', () => {
    const { switcher, store, told } = setup([], false);
    switcher.needed(['OBJECTS'], 'the pasted objects');
    expect(store.setTools).not.toHaveBeenCalled();
    expect(told()).toEqual([]);
  });
});
