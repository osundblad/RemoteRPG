import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../../testing/board-store';
import { BoardTool } from '../../core/board-tools';
import { ToolDefaults } from '../../core/tool-defaults';
import { ALSO_NEW_KEY, ToolsMenu } from './tools-menu';

function setup(tools: BoardTool[], seesAsGm = true) {
  const store = {
    board: signal({ settings: { tools } }),
    isGm: signal(seesAsGm),
    seesAsGm: signal(seesAsGm),
    setTools: vi.fn((change: Partial<Record<BoardTool, boolean>>) =>
      store.board.update((b) => ({
        settings: {
          tools: [
            ...b.settings.tools.filter((t) => change[t] !== false),
            ...(Object.keys(change) as BoardTool[]).filter(
              (t) => change[t] && !b.settings.tools.includes(t),
            ),
          ],
        },
      })),
    ),
  };
  const defaults = { add: vi.fn(() => Promise.resolve()) };
  TestBed.configureTestingModule({
    providers: [...provideBoardStore(store), { provide: ToolDefaults, useValue: defaults }],
  });
  return { ...mount('left'), store, defaults };
}

function mount(side: 'left' | 'right') {
  const fixture = TestBed.createComponent(ToolsMenu);
  fixture.componentRef.setInput('side', side);
  fixture.detectChanges();
  document.body.appendChild(fixture.nativeElement);
  const root = fixture.nativeElement as HTMLElement;
  const plus = () => root.querySelector<HTMLButtonElement>('button.plus');
  const open = () => {
    plus()!.click();
    fixture.detectChanges();
  };
  const offered = () =>
    [...root.querySelectorAll('button.tool .name')].map((n) => n.textContent?.trim());
  const offer = (label: string) =>
    [...root.querySelectorAll<HTMLButtonElement>('button.tool')].find(
      (b) => b.querySelector('.name')?.textContent?.trim() === label,
    )!;
  const also = () =>
    [...root.querySelectorAll('label')]
      .find((l) => l.textContent?.includes('Also in my new campaigns'))
      ?.querySelector('input') as HTMLInputElement;
  const click = (element: HTMLElement) => {
    element.click();
    fixture.detectChanges();
  };
  return { fixture, root, plus, open, offered, offer, also, click };
}

describe('ToolsMenu', () => {
  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  it('is only for the GM, not in Player view, and only while a tool of its side is off', () => {
    expect(setup([], false).plus()).toBeNull();
    TestBed.resetTestingModule();
    const gm = setup(['DRAW', 'WALLS', 'FLOORS', 'NOTES', 'HANDOUTS', 'CLOCKS', 'SHEET', 'TRAVEL']);
    expect(gm.plus()).toBeNull(); // every tool of the left side is on
    expect(mount('right').plus()?.getAttribute('aria-label')).toBe('Turn on a tool'); // Objects is off
  });

  it("offers the side's tools the campaign has off, with what each is for", () => {
    const { open, offered, root, plus } = setup(['DRAW', 'SHEET']);
    open();
    expect(plus()!.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('[role=dialog]')?.getAttribute('aria-label')).toBe('Turn on a tool');
    expect(offered()).toEqual([
      'Walls',
      'Floors',
      'Notes',
      'Handouts',
      'Clocks',
      'Travel maps (beta)',
    ]);
    expect(root.textContent).toContain('Clocks that fill as time runs out');
    expect(root.textContent).toContain('Turn tools off on the Campaign page.');
  });

  it("turns a tool on for the campaign and in the GM's new campaigns, unless they untick that, which is remembered", () => {
    const { open, offer, offered, also, click, store, defaults } = setup(['DRAW']);
    open();
    expect(also().checked).toBe(true);
    click(offer('Walls'));
    expect(store.setTools).toHaveBeenLastCalledWith({ WALLS: true });
    expect(defaults.add).toHaveBeenCalledExactlyOnceWith('WALLS');
    expect(offered()).not.toContain('Walls');

    click(also());
    expect(localStorage.getItem(ALSO_NEW_KEY)).toBe('false');
    click(offer('Notes'));
    expect(store.setTools).toHaveBeenLastCalledWith({ NOTES: true });
    expect(defaults.add).toHaveBeenCalledTimes(1);

    const again = mount('left');
    again.open();
    expect(again.also().checked).toBe(false);
  });

  it('closes once the last tool of its side is turned on, and goes away', () => {
    const { open, offer, click, root, plus } = setup([
      'DRAW',
      'WALLS',
      'FLOORS',
      'NOTES',
      'HANDOUTS',
      'CLOCKS',
      'TRAVEL',
    ]);
    open();
    click(offer('Sheet'));
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(plus()).toBeNull();
  });

  it('closes on Escape, giving the focus back to the +, and on a press outside', () => {
    const { open, root, plus, fixture } = setup([]);
    open();
    root
      .querySelector('[role=dialog]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    expect(document.activeElement).toBe(plus());

    open();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
    open();
    plus()!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role=dialog]')).toBeNull();
  });
});
