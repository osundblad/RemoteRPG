import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { BoardActionsDouble, provideBoardActions } from '../../testing/board-actions';
import { Campaign } from '../core/board-state';
import { CharacterSheet, Token } from '../core/models';
import { SheetWindow } from './sheet-window';

const token = { id: 't1', type: 'PC', label: 'Alva', characterId: 'c1' } as Token;

const campaign = {
  stats: [{ id: 's1', name: 'Strength', abbreviation: 'STR' }],
  skills: [],
  hitPoints: { enabled: false, totalHpUsed: true, hitLocationsUsed: false, tables: [] },
  sheetLayout: {
    id: 'sheet',
    kind: 'box',
    orientation: 'column',
    children: [
      {
        id: 'r',
        kind: 'box',
        orientation: 'row',
        children: [{ id: 's', kind: 'part', part: 'stats', columns: 2 }],
      },
    ],
  },
} as unknown as Campaign;

const sheet: CharacterSheet = {
  characterId: 'c1',
  tokenIds: ['t1'],
  stats: [{ statId: 's1', value: 14 }],
  skills: [],
  total: null,
  locations: [],
};

describe('SheetWindow', () => {
  let actions: BoardActionsDouble;

  beforeEach(() => {
    actions = provideBoardActions();
    actions.loadSheet.mockResolvedValue(sheet);
  });

  async function setup() {
    const fixture = TestBed.createComponent(SheetWindow);
    fixture.componentRef.setInput('token', token);
    fixture.componentRef.setInput('campaign', campaign);
    fixture.componentRef.setInput('startX', 100);
    fixture.componentRef.setInput('startY', 60);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    let closed = 0;
    let focused = 0;
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.componentInstance.focused.subscribe(() => focused++);
    return { fixture, el, closed: () => closed, focused: () => focused };
  }

  it("shows the sheet in the campaign's layout, without a button to open another window", async () => {
    const { el } = await setup();

    expect(el.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Sheet of Alva');
    expect(el.querySelector('.titlebar .name')?.textContent?.trim()).toBe('Alva (PC)');
    // The title bar has the name and the pencil: the sheet inside has neither, nor a frame.
    expect(el.querySelector('app-character-sheet-panel legend')).toBeNull();
    expect(el.querySelector('app-character-sheet-panel button.corner')).toBeNull();
    expect(el.querySelector('app-character-sheet-panel fieldset')?.classList).toContain('bare');
    expect(el.querySelector('[data-node-id="s"]')?.getAttribute('style')).toContain(
      '--block-columns: repeat(2, minmax(0, 1fr))',
    );
    expect(el.querySelector('button[aria-label="Open the sheet in a window"]')).toBeNull();
  });

  it('opens the form from the pencil in its title bar, a double-click on the name or F2', async () => {
    const opened = async (open: (el: HTMLElement) => void) => {
      const { fixture, el } = await setup();
      open(el);
      fixture.detectChanges();
      return el;
    };
    const edit = await opened((el) =>
      el.querySelector<HTMLButtonElement>('.titlebar button[aria-label="Edit sheet"]')!.click(),
    );
    expect(edit.querySelector('app-character-sheet-form')).not.toBeNull();
    expect(edit.querySelector('.titlebar .name')?.textContent?.trim()).toBe('Edit Alva (PC)');
    expect(edit.querySelector('.titlebar button[aria-label="Edit sheet"]')).toBeNull();

    const named = await opened((el) =>
      el
        .querySelector('.titlebar .name')!
        .dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
    );
    expect(named.querySelector('app-character-sheet-form')).not.toBeNull();
    const keyed = await opened((el) =>
      el
        .querySelector('.window')!
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true })),
    );
    expect(keyed.querySelector('app-character-sheet-form')).not.toBeNull();
  });

  it('opens with its form when asked to edit, also when it is open already, and closes it with Cancel', async () => {
    let asked = true;
    actions.takeEditRequest.mockImplementation(() => {
      const was = asked;
      asked = false;
      return was;
    });
    const { fixture, el } = await setup();
    expect(actions.takeEditRequest).toHaveBeenCalledWith('t1');
    expect(el.querySelector('app-character-sheet-form')).not.toBeNull();

    const cancel = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Cancel',
    )!;
    cancel.click();
    fixture.detectChanges();
    expect(el.querySelector('app-character-sheet-form')).toBeNull();

    asked = true;
    actions.sheetEditRequests.set(new Set(['t1']));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('app-character-sheet-form')).not.toBeNull();
  });

  it("shows the full sheet: the panel's own layout is not the window's", async () => {
    const { fixture, el } = await setup();
    fixture.componentRef.setInput('campaign', {
      ...campaign,
      sheetPanelLayout: { id: 'p', kind: 'box', orientation: 'column', children: [] },
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[data-node-id="s"]')).not.toBeNull();
    expect(el.querySelector('.more')).toBeNull();
  });

  it('follows a drag of its title bar, comes to the front when used, and closes with its X', async () => {
    const { fixture, el, closed, focused } = await setup();
    const window = el.querySelector('.window') as HTMLElement;
    expect([window.style.left, window.style.top]).toEqual(['100px', '60px']);

    el.querySelector('.titlebar')!.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 70 }),
    );
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 250, clientY: 170 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 250, clientY: 170 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 400, clientY: 400 }));
    fixture.detectChanges();

    expect([window.style.left, window.style.top]).toEqual(['200px', '160px']);
    expect(focused()).toBe(1);
    el.querySelector<HTMLButtonElement>('button[aria-label="Close sheet window"]')!.click();
    expect(closed()).toBe(1);
  });
});
