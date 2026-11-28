import { signal } from '@angular/core';
import { provideBoardStore } from '../../testing/board-store';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CampaignState } from '../core/models';
import { CampaignStatesEditor } from './campaign-states-editor';

const stunned: CampaignState = {
  id: 's1',
  name: 'Stunned',
  icon: 'stunned',
  hasDuration: true,
  mayAct: false,
};
const dead: CampaignState = {
  id: 's2',
  name: 'Dead',
  icon: 'dead',
  hasDuration: false,
  mayAct: false,
};
/** A state as it is saved: with when its turns count down, at the new round unless chosen. */
const saved = (state: CampaignState): CampaignState => ({ countsAt: 'NEW_ROUND', ...state });

describe('CampaignStatesEditor', () => {
  let board: ReturnType<typeof signal<unknown>>;
  let saveCampaignStates: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveCampaignStates = vi.fn(async () => undefined);
  });

  function create(tokenStates: string[] = []) {
    board = signal({
      states: [stunned, dead],
      maps: [
        { tokens: [{ states: tokenStates.map((stateId) => ({ stateId, turnsLeft: null })) }] },
      ],
    });
    TestBed.configureTestingModule({
      providers: [...provideBoardStore({ board, saveCampaignStates })],
    });
    const fixture = TestBed.createComponent(CampaignStatesEditor);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = (label: string) =>
      [...root.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
      ) as HTMLButtonElement;
    const names = () =>
      [...root.querySelectorAll<HTMLInputElement>('input[type=text]')].map((i) => i.value);
    const click = async (label: string) => {
      button(label).click();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    /** Alt+Up/Down on a row's handle. */
    const nudge = async (label: string, key: 'ArrowUp' | 'ArrowDown') => {
      button(label).dispatchEvent(
        new KeyboardEvent('keydown', { key, altKey: true, bubbles: true }),
      );
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    return { fixture, root, button, names, click, nudge };
  }

  it('lists the campaign states and only saves once something changed', () => {
    const { button, names } = create();
    expect(names()).toEqual(['Stunned', 'Dead']);
    expect(button('Save').disabled).toBe(true);
    expect(button('Move Stunned').draggable).toBe(true);
  });

  it('names the Turns, Counts down and May act columns once, in a header above them', () => {
    const { root } = create();
    expect([...root.querySelectorAll('.header span')].map((h) => h.textContent?.trim())).toEqual([
      'Turns',
      'Counts down',
      'May act',
    ]);
    expect(root.querySelector('ul')?.textContent).not.toContain('Turns');
    const boxes = [...root.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
    expect(boxes.map((b) => [b.getAttribute('aria-label'), b.checked])).toEqual([
      ['Turns: Stunned can be set for a number of turns', true],
      ['May act: a PC/NPC that is Stunned may act', false],
      ['Turns: Dead can be set for a number of turns', false],
      ['May act: a PC/NPC that is Dead may act', false],
    ]);
  });

  it('saves whether a PC/NPC in the state may act', async () => {
    const { fixture, root, click } = create();
    const box = root.querySelector<HTMLInputElement>('input.may-act')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Save');
    expect(saveCampaignStates).toHaveBeenCalledWith([
      saved({ ...stunned, mayAct: true }),
      saved(dead),
    ]);
  });

  it('chooses when the turns of a state that lasts turns count down, and only of such a state', async () => {
    const { fixture, root, click } = create();
    const selects = [...root.querySelectorAll<HTMLSelectElement>('select.counts-at')];
    // Dead lasts until cleared, so it has none
    expect(selects.map((s) => s.getAttribute('aria-label'))).toEqual([
      'Counts down: when the turns of Stunned count down',
    ]);
    expect([...selects[0].options].map((o) => [o.value, o.textContent?.trim()])).toEqual([
      ['NEW_ROUND', 'At each new round'],
      ['TURN_START', 'At the start of its turn'],
      ['TURN_END', 'At the end of its turn'],
    ]);
    expect(selects[0].value).toBe('NEW_ROUND');
    expect(selects[0].title).toContain('in a fight');
    selects[0].value = 'TURN_END';
    selects[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await click('Save');
    expect(saveCampaignStates).toHaveBeenCalledWith([
      { ...stunned, countsAt: 'TURN_END' },
      saved(dead),
    ]);
  });

  it('saves a state that no longer lasts turns as counting at the new round', async () => {
    const { fixture, root, click } = create();
    board.set({ states: [{ ...stunned, countsAt: 'TURN_START' }, dead], maps: [] });
    fixture.detectChanges();
    expect(root.querySelector<HTMLSelectElement>('select.counts-at')!.value).toBe('TURN_START');
    const turns = root.querySelector<HTMLInputElement>('input.turns')!;
    turns.checked = false;
    turns.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(root.querySelector('select.counts-at')).toBeNull();
    await click('Save');
    expect(saveCampaignStates).toHaveBeenCalledWith([
      { ...stunned, hasDuration: false, countsAt: 'NEW_ROUND' },
      saved(dead),
    ]);
  });

  it('saves a reordered list with a new state', async () => {
    const { fixture, root, names, click, nudge } = create();
    await nudge('Move Dead', 'ArrowUp');
    expect(document.activeElement).toBe(root.querySelectorAll('[data-reorder-handle]')[0]);
    await click('Add state');
    const input = [...root.querySelectorAll<HTMLInputElement>('input[type=text]')].at(-1)!;
    input.value = ' Hidden ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...root.querySelectorAll<HTMLButtonElement>('.state-icon')].at(-1)!.click();
    fixture.detectChanges();
    await click('hidden');
    expect(names()).toEqual(['Dead', 'Stunned', ' Hidden ']);

    await click('Save');

    expect(saveCampaignStates).toHaveBeenCalledWith([
      saved(dead),
      saved(stunned),
      {
        id: null,
        name: 'Hidden',
        icon: 'hidden',
        hasDuration: true,
        mayAct: true,
        countsAt: 'NEW_ROUND',
      },
    ]);
  });

  it('refuses names that are missing or taken twice', async () => {
    const { fixture, root, button, click } = create();
    await click('Add state');
    expect(root.querySelector('.problem')?.textContent).toContain('Every state needs a name');
    expect(button('Save').disabled).toBe(true);
    const input = [...root.querySelectorAll<HTMLInputElement>('input[type=text]')].at(-1)!;
    input.value = 'dead';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(root.querySelector('.problem')?.textContent).toContain('two states called dead');
  });

  it('asks before removing a state that PCs or NPCs are in', async () => {
    const { root, button, click } = create(['s2']);
    await click('Remove Dead');
    await click('Save');
    expect(saveCampaignStates).not.toHaveBeenCalled();
    expect(root.textContent).toContain('Dead is set on PCs or NPCs');

    await click('Save and remove');
    expect(saveCampaignStates).toHaveBeenCalledWith([saved(stunned)]);
    expect(button('Add state')).toBeDefined();
  });

  it('removes an unused state without asking, and reverts', async () => {
    const { button, names, click } = create();
    expect(button('Remove Stunned').classList).toContain('trash');
    expect(button('Remove Stunned').title).toBe('Remove from the list');
    await click('Remove Stunned');
    expect(names()).toEqual(['Dead']);
    await click('Revert');
    expect(names()).toEqual(['Stunned', 'Dead']);
  });

  it('shows why the server refused the list', async () => {
    saveCampaignStates.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { message: 'Unknown icon' } }),
    );
    const { root, click, nudge } = create();
    await nudge('Move Dead', 'ArrowUp');
    await click('Save');
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Unknown icon');
  });
});
