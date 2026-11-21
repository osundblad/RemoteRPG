import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { provideBoardActions } from '../../testing/board-actions';
import { Campaign } from '../core/board-state';
import { Token } from '../core/models';
import { BoardSheetWindows } from './board-sheet-windows';

const tokens = [
  { id: 't1', type: 'PC', label: 'Alva', characterId: 'c1' },
  { id: 't2', type: 'NPC', label: 'Orc', characterId: 'c2' },
] as Token[];

const campaign = {
  stats: [],
  skills: [],
  hitPoints: { enabled: false, totalHpUsed: true, hitLocationsUsed: false, tables: [] },
} as unknown as Campaign;

describe('BoardSheetWindows', () => {
  function setup(open: string[]) {
    const actions = provideBoardActions();
    actions.sheetWindows = signal(open);
    actions.loadSheet.mockRejectedValue(new Error('not needed'));
    const fixture = TestBed.createComponent(BoardSheetWindows);
    fixture.componentRef.setInput('tokens', tokens);
    fixture.componentRef.setInput('campaign', campaign);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const titles = () =>
      [...el.querySelectorAll('.titlebar .name')].map((n) => n.textContent?.trim());
    return { fixture, el, actions, titles };
  }

  it('draws the open windows of the PCs and NPCs on the map shown, back to front', () => {
    const { el, titles } = setup(['t2', 'gone', 't1']);

    expect(titles()).toEqual(['Orc (NPC)', 'Alva (PC)']);
    const windows = [...el.querySelectorAll<HTMLElement>('.window')];
    expect(windows.map((w) => w.style.zIndex)).toEqual(['60', '61']);
  });

  it('brings a window to the front when it is used, and closes it with its X', () => {
    const { el, actions } = setup(['t1']);
    el.querySelector('.window')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    el.querySelector<HTMLButtonElement>('button[aria-label="Close sheet window"]')!.click();

    expect(actions.openSheetWindow).toHaveBeenCalledWith('t1');
    expect(actions.closeSheetWindow).toHaveBeenCalledWith('t1');
  });

  it('draws nothing without a board', () => {
    const { fixture, titles } = setup(['t1']);
    fixture.componentRef.setInput('campaign', null);
    fixture.detectChanges();
    expect(titles()).toEqual([]);
  });
});
