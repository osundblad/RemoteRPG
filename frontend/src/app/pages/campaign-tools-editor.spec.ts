import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { BoardTool } from '../core/board-tools';
import { ToolDefaults } from '../core/tool-defaults';
import { CampaignToolsEditor } from './campaign-tools-editor';

describe('CampaignToolsEditor', () => {
  function setup(tools: BoardTool[]) {
    const store = { board: signal({ settings: { tools } }), isGm: signal(true), setTools: vi.fn() };
    const defaults = { add: vi.fn() };
    TestBed.configureTestingModule({
      providers: [...provideBoardStore(store), { provide: ToolDefaults, useValue: defaults }],
    });
    const fixture = TestBed.createComponent(CampaignToolsEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const box = (label: string) =>
      [...root.querySelectorAll('label')]
        .find((l) => l.querySelector('.name')?.textContent?.trim() === label)
        ?.querySelector('input') as HTMLInputElement;
    return { root, box, store, defaults };
  }

  it("ticks the campaign's tools, every one listed with what it is for", () => {
    const { root, box } = setup(['NOTES', 'OBJECTS']);
    expect([...root.querySelectorAll('.name')].map((n) => n.textContent?.trim())).toEqual([
      'Draw',
      'Walls',
      'Floors',
      'Notes',
      'Handouts',
      'Clocks',
      'Sheet',
      'Objects',
      'Travel maps (beta)',
    ]);
    expect(box('Notes').checked).toBe(true);
    expect(box('Objects').checked).toBe(true);
    expect(box('Draw').checked).toBe(false);
  });

  it("turns tools on and off for the campaign, leaving the GM's own defaults alone", () => {
    const { box, store, defaults } = setup(['NOTES']);
    box('Clocks').click();
    expect(store.setTools).toHaveBeenLastCalledWith({ CLOCKS: true });
    box('Notes').click();
    expect(store.setTools).toHaveBeenLastCalledWith({ NOTES: false });
    expect(defaults.add).not.toHaveBeenCalled();
  });
});
