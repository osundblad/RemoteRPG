import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provideBoardStore } from '../../testing/board-store';
import { CharacterSheet, SheetLayout, SheetLayoutNode } from '../core/models';
import { placedParts } from '../core/sheet-layout';
import { SheetDesignerPage } from './sheet-designer-page';

describe('SheetDesignerPage', () => {
  let saveSheetLayout: ReturnType<typeof vi.fn>;
  let ensureSheets: ReturnType<typeof vi.fn>;
  let otherSheetLayouts: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    saveSheetLayout = vi.fn(async () => undefined);
    ensureSheets = vi.fn(async () => undefined);
    otherSheetLayouts = vi.fn(async () => []);
  });

  const orcSheet: CharacterSheet = {
    characterId: 'c1',
    tokenIds: ['t1'],
    stats: [{ statId: 's1', value: 17 }],
    skills: [],
    total: null,
    locations: [],
  };

  async function create(sheetLayout: SheetLayout | null = null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        ...provideBoardStore({
          board: signal({
            sessionName: 'Sasserine',
            stats: [
              { id: 's1', name: 'Strength', abbreviation: 'STR' },
              { id: 's2', name: 'Power', abbreviation: 'POW' },
            ],
            skills: [
              { id: 'g', name: 'Combat', group: true },
              { id: 'k', name: 'Sword', group: false },
            ],
            hitPoints: {
              enabled: true,
              totalHpUsed: true,
              hitLocationsUsed: false,
              locationsReduceTotal: false,
              tables: [],
            },
            derivedValues: [],
            gear: [],
            maps: [{ tokens: [{ id: 't1', label: 'Orc', type: 'NPC', characterId: 'c1' }] }],
            sheetLayout,
          }),
          sheets: signal([orcSheet]),
          ensureSheets,
          saveSheetLayout,
          otherSheetLayouts,
        }),
      ],
    });
    const fixture = TestBed.createComponent(SheetDesignerPage);
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((resolve) => setTimeout(resolve));
      fixture.detectChanges();
    };
    await settle();
    const page = fixture.componentInstance as unknown as {
      draft: () => SheetLayout;
      hasUnsavedChanges(): boolean;
    };
    const canvas = root.querySelector<HTMLElement>('.canvas')!;
    const node = (id: string) => canvas.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    const button = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === label,
      )!;
    const paletteItem = (label: string) =>
      [...root.querySelectorAll<HTMLButtonElement>('app-designer-palette button.item')].find((b) =>
        b.textContent?.trim().startsWith(label),
      )!;
    const press = async (key: string, more: KeyboardEventInit = {}) => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...more }));
      await settle();
    };
    const ids = () => page.draft().children.map((n: SheetLayoutNode) => n.id);
    return { fixture, root, settle, page, canvas, node, button, paletteItem, press, ids };
  }

  it("draws the real sheet of a sample character in the campaign's layout, at the sheet window's width", async () => {
    const { root, node } = await create();

    expect(root.querySelector('app-character-sheet-panel legend')?.textContent).toContain(
      'Sample character',
    );
    expect(node('stats').querySelector('.stats .abbreviation')?.textContent?.trim()).toBe('STR');
    expect(root.querySelector<HTMLElement>('.sheet')!.style.width).toBe('960px');
    expect(root.querySelectorAll('app-designer-outline [role=treeitem]')).toHaveLength(7);
    expect(ensureSheets).toHaveBeenCalledWith(['t1']);
  });

  it('chooses a component by a click, shows its attributes, and changes them', async () => {
    const { node, root, settle, button, page } = await create();
    node('stats').click();
    await settle();
    expect(root.querySelector('.chosen')?.textContent).toBe('Stats');
    expect(node('stats').classList).toContain('selected');

    const columns = [...root.querySelectorAll('app-designer-inspector label')]
      .find((l) => l.textContent?.trim().startsWith('Columns'))!
      .querySelector('select')!;
    columns.value = '2';
    columns.dispatchEvent(new Event('change'));
    await settle();

    expect(node('stats').style.getPropertyValue('--block-columns')).toBe(
      'repeat(2, minmax(0, 1fr))',
    );
    expect(page.hasUnsavedChanges()).toBe(true);
    button('Save').click();
    await settle();
    expect(saveSheetLayout.mock.calls[0][0].children[1]).toMatchObject({
      part: 'stats',
      columns: 2,
    });
  });

  it('adds a component from the palette after the chosen one, or at the end of the sheet', async () => {
    const { node, settle, paletteItem, page, ids } = await create();
    paletteItem('Heading').dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ kind: 'text', text: 'Heading' });

    node('stats').click();
    await settle();
    paletteItem('Divider').dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    expect(page.draft().children[2]).toMatchObject({ kind: 'divider' });
    expect(ids()[1]).toBe('stats');
    // A part placed is dimmed in the palette; a click on it chooses it on the sheet.
    paletteItem('Combat').dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    expect(paletteItem('Combat').classList).toContain('placed');
  });

  it('drops a component dragged from the palette or the sheet beside the one under the pointer', async () => {
    const { node, settle, paletteItem, page, canvas } = await create();
    const over = async (id: string, x: number, y: number) => {
      node(id).getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
      node(id).dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientX: x, clientY: y }));
      await settle();
      node(id).dispatchEvent(new MouseEvent('drop', { bubbles: true, clientX: x, clientY: y }));
      await settle();
    };

    paletteItem('STR').dispatchEvent(new Event('dragstart', { bubbles: true }));
    node('weapons').getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    node('weapons').dispatchEvent(
      new MouseEvent('dragover', { bubbles: true, clientX: 98, clientY: 25 }),
    );
    await settle();
    expect(node('weapons').dataset['drop']).toBe('right');
    await over('weapons', 98, 25);
    const row = page.draft().children.at(-1) as SheetLayout;
    expect(row).toMatchObject({ kind: 'box', orientation: 'row' });
    expect(placedParts(row)).toEqual(['weapons', 'stat:STR']);

    // A component of the sheet dragged onto another's top.
    node('gear').dispatchEvent(new Event('dragstart', { bubbles: true }));
    await over('description', 50, 2);
    expect(page.draft().children[0].id).toBe('gear');
    expect(canvas.querySelector('[data-drop]')).toBeNull();
  });

  it('groups, ungroups, duplicates and deletes with the keys, undoes and redoes; a section deleted goes to the end', async () => {
    const { node, settle, press, ids, page } = await create();
    node('stats').click();
    node('skills').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    await settle();

    await press('g', { ctrlKey: true });
    const box = page.draft().children[1] as SheetLayout;
    expect(box.kind).toBe('box');
    expect(box.children.map((n) => n.id)).toEqual(['stats', 'skills']);

    await press('G', { ctrlKey: true, shiftKey: true });
    expect(ids()).toEqual(['description', 'stats', 'skills', 'hp', 'gear', 'weapons']);

    await press('z', { ctrlKey: true });
    expect(page.draft().children[1].kind).toBe('box');
    await press('z', { ctrlKey: true, shiftKey: true });
    expect(ids()).toEqual(['description', 'stats', 'skills', 'hp', 'gear', 'weapons']);

    node('description').click();
    await settle();
    await press('Delete');
    expect(ids()).toEqual(['stats', 'skills', 'hp', 'gear', 'weapons', 'description']);

    node('hp').click();
    await settle();
    await press('ArrowUp', { altKey: true });
    expect(ids()).toEqual(['stats', 'hp', 'skills', 'gear', 'weapons', 'description']);

    await press('Escape');
    expect(node('hp').classList).not.toContain('selected');
  });

  it('copies a text with Ctrl+D but not a part of the sheet', async () => {
    const { node, settle, press, page, paletteItem } = await create();
    paletteItem('Note').dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    await press('d', { ctrlKey: true });
    expect(
      page
        .draft()
        .children.slice(-2)
        .map((n) => n.kind),
    ).toEqual(['text', 'text']);

    node('stats').click();
    await settle();
    const before = page.draft();
    await press('d', { ctrlKey: true });
    expect(page.draft()).toBe(before);
  });

  it('resizes the chosen component with its handles, undone in one step, and back with a double-click', async () => {
    const { node, settle, root, page, press } = await create();
    node('weapons').click();
    await settle();
    const handle = root.querySelector<HTMLElement>('.frame .handle.right')!;
    expect(root.querySelector('.frame-name')?.textContent).toBe('Weapons');

    handle.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, pointerId: 1 }),
    );
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 120, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointermove', { clientX: 254, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointerup', { clientX: 254, pointerId: 1 }));
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ width: { mode: 'fixed', value: 250 } });

    await press('z', { ctrlKey: true });
    expect(page.draft().children.at(-1)).not.toHaveProperty('width');

    root
      .querySelector<HTMLElement>('.frame .handle.bottom')!
      .dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: 0, pointerId: 2 }),
      );
    document.dispatchEvent(new PointerEvent('pointermove', { clientY: 5, pointerId: 2 }));
    document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    await settle();
    expect(page.draft().children.at(-1)).toMatchObject({ height: { mode: 'fixed', value: 20 } });
    root
      .querySelector<HTMLElement>('.frame .handle.bottom')!
      .dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    expect(page.draft().children.at(-1)).not.toHaveProperty('height');
  });

  it('shows the layout with a PC/NPC of the campaign, and goes back to the default layout, saved as none', async () => {
    const stored: SheetLayout = {
      id: 'sheet',
      kind: 'box',
      orientation: 'column',
      children: [{ id: 'w', kind: 'part', part: 'weapons' }],
    };
    const { root, settle, button, page } = await create(stored);
    const show = root.querySelector<HTMLSelectElement>('.toolbar select')!;
    show.value = 't1';
    show.dispatchEvent(new Event('change'));
    await settle();
    expect(root.querySelector('app-character-sheet-panel legend')?.textContent).toContain('Orc');

    button('Default layout').click();
    await settle();
    expect(page.draft().children[0].id).toBe('description');
    button('Save').click();
    await settle();
    expect(saveSheetLayout).toHaveBeenCalledWith(null);

    button('Revert').click();
    await settle();
    expect(page.draft().children[0].id).toBe('w');
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it('moves the parts a preset shows into it, and copies the layout of another campaign of the GM', async () => {
    otherSheetLayouts.mockResolvedValue([
      {
        sessionId: 'other',
        name: 'Tomb',
        layout: {
          id: 'x',
          kind: 'box',
          orientation: 'column',
          children: [
            {
              id: 'xr',
              kind: 'box',
              orientation: 'row',
              children: [
                { id: 'xw', kind: 'part', part: 'weapons' },
                { id: 'xl', kind: 'part', part: 'skills:Lore' },
                { id: 'xs', kind: 'part', part: 'stat:STR' },
              ],
            },
          ],
        },
      },
    ]);
    const { root, settle, paletteItem, page, button } = await create();
    paletteItem('Stats beside weapons').dispatchEvent(new MouseEvent('dblclick'));
    await settle();
    const preset = page.draft().children.at(-1) as SheetLayout;
    expect(placedParts(preset)).toEqual(['stats', 'weapons']);
    expect(placedParts(page.draft()).filter((p) => p === 'stats')).toHaveLength(1);

    const copy = [...root.querySelectorAll<HTMLSelectElement>('.toolbar select')].find((s) =>
      s.textContent?.includes('the layout of'),
    )!;
    copy.value = 'other';
    copy.dispatchEvent(new Event('change'));
    await settle();

    expect(placedParts(page.draft()).slice(0, 2)).toEqual(['weapons', 'stat:STR']);
    expect(root.querySelector('[role=status]')?.textContent).toContain(
      'Copied the layout of Tomb. Left out, as this campaign does not have them: Lore.',
    );
    expect(copy.value).toBe('');
    button('Undo').click();
    await settle();
    expect(placedParts(page.draft()).at(-2)).toBe('stats');
  });

  it('moves a component dragged in the outline', async () => {
    const { root, settle, ids } = await create();
    const rowOf = (id: string) =>
      root.querySelector<HTMLElement>(`app-designer-outline [data-outline-id="${id}"]`)!;
    rowOf('weapons').getBoundingClientRect = () => new DOMRect(0, 0, 100, 30);
    rowOf('description').getBoundingClientRect = () => new DOMRect(0, 0, 100, 30);
    rowOf('weapons').dispatchEvent(new Event('dragstart', { bubbles: true }));
    rowOf('description').dispatchEvent(new MouseEvent('dragover', { bubbles: true, clientY: 2 }));
    rowOf('description').dispatchEvent(new MouseEvent('drop', { bubbles: true, clientY: 2 }));
    await settle();

    expect(ids()).toEqual(['weapons', 'description', 'stats', 'skills', 'hp', 'gear']);
  });
});
